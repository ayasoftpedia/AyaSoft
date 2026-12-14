// Proses anak untuk menjalankan script kustom. JANGAN di-require dari server.
// Dijalankan oleh customscript.js dengan: node --permission --allow-fs-read=<berkas ini> ... scriptrunner.js
// Proses ini tanpa akses berkas (tulis/baca), tanpa child_process, tanpa worker, dan tanpa environment variable.
// Kode user berjalan di konteks vm kosong, tanpa require/process, dan tanpa objek dari luar konteks
// (data masuk sebagai teks JSON lalu di-parse di dalam konteks) sehingga tidak ada rantai constructor menuju proses ini.
// Operasi yang butuh host (http, store.set, group.kick, download media) TIDAK dijalankan di sini:
// script berhenti dan mengembalikan daftar permintaan { need: [...] }. Host menjalankannya lalu
// script dijalankan ulang dengan hasil yang sudah ada (results). Hanya teks JSON yang melintas.
"use strict";
const vm = require("vm");

process.on("unhandledRejection", () => {}); // promise yang tidak di-await tidak boleh mematikan proses

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; });
process.stdin.on("end", () => { main().catch((e) => finish({ error: String(e && e.message || e) })); });

function finish(obj) {
  process.stdout.write(JSON.stringify(obj), () => process.exit(0));
}

// Dijalankan DI DALAM konteks vm: menyiapkan API dasar untuk kode user.
const BOOT = `
(function () {
  var actions = [];
  var MAXA = 5;
  function push(a) { if (actions.length < MAXA) actions.push(a); }
  var str = function (t) { return String(t === undefined || t === null ? "" : t).slice(0, 4000); };
  var g = this;
  // Objek media: { url | base64, caption, asDocument, fileName, mime }. Teks biasa tetap seperti sebelumnya.
  var act = function (type, t) {
    if (t && typeof t === "object" && (t.url !== undefined || t.base64 !== undefined)) {
      var m = {
        url: t.url !== undefined ? String(t.url).slice(0, 2000) : undefined,
        base64: t.base64 !== undefined ? String(t.base64).slice(0, 11500000) : undefined,
        caption: str(t.caption).slice(0, 1000),
        asDocument: !!t.asDocument,
        fileName: t.fileName !== undefined ? String(t.fileName).slice(0, 200) : undefined,
        mime: t.mime !== undefined ? String(t.mime).slice(0, 100) : undefined
      };
      push({ type: type, media: m });
      return;
    }
    push({ type: type, text: str(t) });
  };
  g.reply = function (t) { act("reply", t); };
  g.send = function (t) { act("send", t); };
  g.react = function (e) { push({ type: "react", text: String(e || "").slice(0, 8) }); };
  g.random = function (a, b) { a = Number(a) || 0; b = b === undefined ? a : Number(b) || 0; if (b < a) { var t = a; a = b; b = t; } return Math.floor(Math.random() * (b - a + 1)) + a; };
  g.pick = function (arr) { return Array.isArray(arr) && arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined; };
  g.__actions = function () { return JSON.stringify(actions); };
})()
`;

// API "bot.*" sesuai Referensi API. Dijalankan setelah ctx, store, dan results tersedia.
// Operasi host dicatat sebagai permintaan. Kalau hasilnya sudah ada di results, langsung dikembalikan.
const BOT_API = `
(function () {
  var cache = JSON.parse(this.__resultsJson || "{}");
  var storeData = JSON.parse(this.__storeJson || "{}");
  delete this.__resultsJson; delete this.__storeJson;
  var session = JSON.parse(this.__sessionJson || "null");
  delete this.__sessionJson;
  var secrets = JSON.parse(this.__secretsJson || "{}");
  delete this.__secretsJson;
  var requests = [], occ = {}, logs = [], handledFlag = false;
  var fmt = function (a) { return typeof a === "object" && a !== null ? JSON.stringify(a) : String(a); };
  var logFn = function (lvl) { return function () { if (logs.length < 20) logs.push({ lvl: lvl, text: Array.prototype.map.call(arguments, fmt).join(" ").slice(0, 500) }); }; };

  function call(op, args) {
    var base = op + "|" + JSON.stringify(args);
    occ[base] = (occ[base] || 0) + 1;
    var key = base + "#" + occ[base];
    if (Object.prototype.hasOwnProperty.call(cache, key)) {
      var r = cache[key];
      return r.ok ? Promise.resolve(r.value) : Promise.reject(new Error(r.error || "Gagal."));
    }
    requests.push({ key: key, op: op, args: args });
    return new Promise(function () {}); // menunggu hasil host (script dijalankan ulang nanti)
  }

  var textOf = function (x) {
    if (x && typeof x === "object" && (x.url !== undefined || x.base64 !== undefined)) return x;
    if (x && typeof x === "object") return x.text !== undefined ? x.text : (x.caption !== undefined ? x.caption : "");
    return x;
  };
  var msg = {
    text: ctx.text, command: ctx.command, args: ctx.args, isCommand: !!ctx.command,
    isGroup: !!ctx.isGroup, isOwner: !!ctx.isOwner, isPremium: !!ctx.isPremium,
    sender: ctx.sender, pushName: ctx.pushName, prefix: ctx.prefix,
    hasMedia: !!ctx.mediaType, mediaType: ctx.mediaType || null,
    quotedMediaType: ctx.quotedMediaType || null,
    arg: function (i) { return ctx.args[i]; },
    download: function () { return call("download", { quoted: false }); },
    quotedDownload: function () { return call("download", { quoted: true }); },
    upload: function () { return call("upload", { quoted: false }); },
    quotedUpload: function () { return call("upload", { quoted: true }); },
    delete: function () { return call("msg.delete", { quoted: false }); },
    deleteQuoted: function () { return call("msg.delete", { quoted: true }); }
  };
  var store = {
    get: function (k) {
      k = String(k);
      var has = Object.prototype.hasOwnProperty.call(storeData, k);
      return { value: has ? storeData[k] : null, exists: has };
    },
    set: function (k, v) {
      k = String(k);
      var s = typeof v === "string" ? v : JSON.stringify(v);
      storeData[k] = s;
      var p = call("store.set", { key: k, value: s });
      p.catch(function () {});
      return p;
    }
  };
  function httpCall(method, url, opts) {
    opts = opts || {};
    var body = opts.body === undefined || opts.body === null ? null : (typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body));
    return call("http", { method: method, url: String(url), headers: opts.headers || {}, body: body }).then(function (r) {
      return { ok: r.ok, status: r.status, body: r.body, text: function () { return r.body; }, json: function () { return JSON.parse(r.body); } };
    });
  }
  var bot = {
    msg: msg,
    reply: function (x) { reply(textOf(x)); },
    send: function (x) { send(textOf(x)); },
    react: function (e) { react(e); },
    sleep: function () { return Promise.resolve(); },
    config: { prefix: ctx.prefix, name: ctx.botName },
    group: ctx.isGroup ? { id: ctx.groupId, isSewa: function () { return !!ctx.groupSewa; }, kick: function (jid) { return call("kick", { jid: String(jid) }); } } : null,
    groups: {
      join: function (link) { return call("groups.join", { link: String(link || "") }); },
      fromLink: function (link) { return call("groups.fromLink", { link: String(link || "") }); }
    },
    users: {
      get: function (phone) { return call("users.get", { phone: String(phone || "") }); },
      update: function (phone, patch) { return call("users.update", { phone: String(phone || ""), patch: patch || {} }); }
    },
    user: { isPremium: !!ctx.isPremium },
    store: store,
    http: { get: function (u, o) { return httpCall("GET", u, o); }, post: function (u, o) { return httpCall("POST", u, o); } }
  };
  var frozenMess = Object.freeze(Object.assign({}, ctx.mess || {}));
  var frozenConfig = Object.freeze(Object.assign({}, ctx.config || {}));
  bot.mess = frozenMess;
  bot.config = frozenConfig;
  bot.sleep = function (ms) { return call("sleep", { ms: Number(ms) || 0 }); };
  bot.deleteMsg = function (id, sender) {
    var p = call("msg.deleteId", { id: String(id || ""), sender: sender ? String(sender) : "" });
    p.catch(function () {});
    return p;
  };
  bot.secret = {
    get: function (k) {
      k = String(k);
      return Object.prototype.hasOwnProperty.call(secrets, k) && secrets[k] !== null ? secrets[k] : null;
    }
  };
  bot.owner = {
    isPremium: function (jid) { return call("owner.isPremium", { jid: String(jid) }); },
    isSewa: function (jid) { return call("owner.isSewa", { jid: String(jid) }); },
    addPremium: function (jid, ms) {
      if (!ctx.isOwner) throw new Error("Hanya owner bot.");
      var p = call("owner.addPremium", { jid: String(jid), ms: Number(ms) || 0 });
      p.catch(function () {});
      return p;
    }
  };
  bot.console = { log: logFn("log"), warn: logFn("warn"), error: logFn("error") };
  // bot.event hanya ada saat script jalan sebagai event handler (pesan teks).
  bot.event = ctx.isEvent ? { type: "message" } : null;
  // handled(): hentikan command/script lain untuk pesan ini.
  bot.handled = function () { handledFlag = true; };
  var sessionView = function () { return session ? { data: session.data, expiresAt: session.expiresAt } : null; };
  bot.session = {
    get: function () { return sessionView(); },
    start: function (data, opts) {
      var ttl = Math.min(3600, Math.max(1, Number(opts && opts.ttl) || 300));
      session = { data: data === undefined ? {} : data, expiresAt: Date.now() + ttl * 1000 };
      var p = call("session.set", { data: session.data, ttl: ttl });
      p.catch(function () {});
      return p;
    },
    set: function (data) {
      if (!session) throw new Error("Session belum dimulai. Pakai bot.session.start dulu.");
      session = { data: data, expiresAt: session.expiresAt };
      var p = call("session.set", { data: data, ttl: 0 });
      p.catch(function () {});
      return p;
    },
    end: function () {
      session = null;
      var p = call("session.end", {});
      p.catch(function () {});
      return p;
    }
  };
  this.bot = bot;
  this.console = bot.console;
  this.fetch = function (u, o) {
    var method = o && o.method ? String(o.method).toUpperCase() : "GET";
    return httpCall(method, u, o);
  };

  return { take: function () { return JSON.stringify({ requests: requests, logs: logs, handled: handledFlag }); } };
}).call(this)
`;

async function main() {
  const { code, ctx, timeout, store, results, session, secrets } = JSON.parse(input);
  const context = vm.createContext(Object.create(null), {
    name: "script-user",
    codeGeneration: { strings: false, wasm: false },
  });
  vm.runInContext(BOOT, context, { timeout: 500 });
  // ctx dibuat di dalam konteks dari teks JSON.
  context.__ctxJson = JSON.stringify(ctx);
  vm.runInContext('var ctx = Object.freeze(JSON.parse(__ctxJson)); delete this.__ctxJson;', context, { timeout: 500 });
  context.__storeJson = JSON.stringify(store || {});
  context.__resultsJson = JSON.stringify(results || {});
  context.__sessionJson = JSON.stringify(session || null);
  context.__secretsJson = JSON.stringify(secrets || {});
  const hooks = vm.runInContext(BOT_API, context, { timeout: 500 });

  // Kode user dibungkus fungsi async. Mode non-strict dimatikan: pakai "use strict" agar 'this' tidak bocor.
  const wrapped = '(async function () { "use strict";\n' + String(code) + '\n})()';
  let script;
  try {
    script = new vm.Script(wrapped, { filename: "script-user.js" });
  } catch (e) {
    return finish({ error: "Sintaks error: " + String(e.message).slice(0, 200) });
  }
  let p;
  try {
    p = script.runInContext(context, { timeout: Math.max(100, timeout || 2500) });
  } catch (e) {
    return finish({ actions: [], error: String((e && e.message) || e).slice(0, 200) });
  }
  // Beri kesempatan microtask selesai. Kalau masih menunggu hasil host, tidak akan settle.
  const st = await Promise.race([
    p.then((v) => ({ s: 1, v }), (e) => ({ s: 2, e })),
    new Promise((r) => setTimeout(() => r({ s: 0 }), 0)),
  ]);

  const taken = JSON.parse(hooks.take());
  const requests = taken.requests;
  if (requests.length) return finish({ need: requests.slice(0, 20) });
  if (st.s === 0) return finish({ actions: [], error: "Script tidak menyelesaikan eksekusi." });

  let error = null;
  if (st.s === 2) error = String((st.e && st.e.message) || st.e).slice(0, 200);
  let actions = [];
  try { actions = JSON.parse(vm.runInContext("__actions()", context, { timeout: 200 })); } catch (_) {}
  const ret = st.s === 1 ? st.v : undefined;
  if (!error && (typeof ret === "string" || typeof ret === "number") && String(ret).trim()) {
    actions.push({ type: "reply", text: String(ret).slice(0, 4000) });
  }
  finish({ actions: actions.slice(0, 5), error, logs: taken.logs.slice(0, 20), handled: !!taken.handled });
}
