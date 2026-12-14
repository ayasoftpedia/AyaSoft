// Script kustom per user: penyimpanan, API, persetujuan admin, dan eksekusi di sandbox (scriptrunner.js).
// Alur: user menulis script -> status "menunggu" -> admin menyetujui -> user mengaktifkan -> bot menjalankannya
// di proses terpisah yang terkunci (tanpa akses berkas, jaringan proses lain, env, dan child_process).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const { spawn, spawnSync } = require("child_process");
const express = require("express");

const { DATA_DIR } = require("./config");
const auth = require("./auth");
const U = require("./userdata");

const ROOT = path.join(DATA_DIR, "users");
const RUNNER = path.join(__dirname, "scriptrunner.js");
const MAX_BYTES = 102400, MAX_ALIASES = 25, MAX_SCRIPTS = 30, MAX_EVENT_ACTIVE = 3;
const TRIG_RE = /^[a-z0-9_-]{1,40}$/i;
const AXES = ["group", "private", "adminGroup", "owner", "premium", "sewa", "botAdmin"];
const RUN_TIMEOUT = 3000;     // batas waktu satu eksekusi (ms)
const EVENT_GAP = 5000;       // jeda minimal event handler per script per pengirim (ms)
const MAX_PARALLEL = 4, MAX_QUEUE = 20, MAX_PER_USER = 2;

// ---------- Penyimpanan ----------
const cache = new Map(); // uid -> daftar script
const fileOf = (uid) => path.join(ROOT, uid, "scripts.json");
const safeUid = (uid) => /^[A-Za-z0-9_-]+$/.test(String(uid || ""));

function load(uid) {
  if (!safeUid(uid)) return [];
  if (cache.has(uid)) return cache.get(uid);
  let list = [];
  try { const j = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); if (Array.isArray(j)) list = j; } catch (_) {}
  cache.set(uid, list);
  return list;
}
function save(uid, list) {
  fs.mkdirSync(path.dirname(fileOf(uid)), { recursive: true });
  const tmp = fileOf(uid) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, fileOf(uid));
  cache.set(uid, list);
}
function allUids() {
  try { return fs.readdirSync(ROOT).filter((d) => fs.existsSync(fileOf(d))); } catch { return []; }
}

// Hash isi yang disetujui admin. Eksekusi hanya jalan kalau hash saat ini sama dengan yang disetujui.
const hashOf = (s) => crypto.createHash("sha256")
  .update(JSON.stringify([s.code, s.event, s.trigger, s.aliases, s.axes])).digest("hex");

const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// Default: script langsung disetujui tanpa menunggu admin. Admin tetap bisa menolak script.
// Untuk kembali ke persetujuan manual, set SCRIPT_AUTO_APPROVE=0.
const autoApprove = () => process.env.SCRIPT_AUTO_APPROVE !== "0";
const s_pending = (s, data) => ({ ...s, ...data });
const approvalFor = (s) => autoApprove()
  ? { status: "disetujui", approvedHash: hashOf(s), reason: "", rejectedBy: "", verifiedAt: today() }
  : { status: "menunggu", approvedHash: "", reason: "", rejectedBy: "", verifiedAt: "" };
const newId = () => "s" + crypto.randomBytes(6).toString("hex");

// ---------- Validasi ketat sesuai Referensi API (/referensi-api) ----------
// Didukung: lihat BOT_API di scriptrunner.js. Semua pemakaian di luar Referensi API otomatis ditolak.
const BOT_SUPPORTED = {
  reply: true, send: true, react: true, sleep: true, handled: true,
  event: new Set(["type"]),
  deleteMsg: true,
  msg: new Set(["text", "command", "args", "arg", "isCommand", "isGroup", "isOwner", "isPremium", "sender", "pushName", "prefix",
    "hasMedia", "mediaType", "quotedMediaType", "download", "quotedDownload", "upload", "quotedUpload", "delete", "deleteQuoted"]),
  config: new Set(["prefix", "prefixMode", "name", "packname", "authorname", "footerText", "game", "autoread", "antidelete", "anticall",
    "onlyGroup", "onlyIndo", "onlyPrem", "levelling", "self", "buttonMode", "limit", "balancePerLimit", "joinToUse"]),
  mess: "any",
  console: new Set(["log", "warn", "error"]),
  group: new Set(["id", "kick", "isSewa"]),
  groups: new Set(["join", "fromLink"]),
  users: new Set(["get", "update"]),
  user: new Set(["isPremium"]),
  owner: new Set(["addPremium", "isPremium", "isSewa"]),
  secret: new Set(["get"]),
  store: new Set(["get", "set"]),
  http: new Set(["get", "post"]),
  session: new Set(["get", "set", "start", "end"]),
};

// Hapus komentar (// dan /* */) serta isi string literal agar pengecekan identifier tidak salah deteksi.
function stripComments(src) {
  let out = "", i = 0, n = src.length;
  while (i < n) {
    const ch = src[i], nx = src[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch; out += q; i++;
      while (i < n) {
        if (src[i] === "\\" && i + 1 < n) { out += src[i] + src[i + 1]; i += 2; continue; }
        out += src[i];
        if (src[i] === q) { i++; break; }
        i++;
      }
    } else if (ch === "/" && nx === "/") {
      i += 2; while (i < n && src[i] !== "\n") i++;
    } else if (ch === "/" && nx === "*") {
      i += 2; while (i + 1 < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2; out += " ";
    } else {
      out += ch; i++;
    }
  }
  return out;
}

function stripStringsAndComments(src) {
  const noCmt = stripComments(src);
  let out = "", i = 0, n = noCmt.length;
  while (i < n) {
    const ch = noCmt[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch; out += q + q; i++;
      while (i < n) {
        if (noCmt[i] === "\\" && i + 1 < n) { i += 2; continue; }
        if (noCmt[i] === q) { i++; break; }
        i++;
      }
    } else {
      out += ch; i++;
    }
  }
  return out;
}

const FORBIDDEN_RULES = [
  { re: /(^|[^\w$.])require\s*\(/, label: "require() (tidak tersedia di sandbox, pakai API bot.*)" },
  { re: /(^|[^\w$.])import\s*(?:\(|[\w*{])/, label: "import (tidak tersedia di sandbox, pakai API bot.*)" },
  { re: /(^|[^\w$.])module\s*\.\s*exports\b/, label: "module.exports (format plugin lama tidak berlaku)" },
  { re: /(^|[^\w$.])exports\s*\./, label: "exports.* (format plugin lama tidak berlaku)" },
  { re: /(^|[^\w$.])process\s*\./, label: "process.* (diblokir demi keamanan)" },
  { re: /(^|[^\w$.])(global|globalThis)\s*\./, label: "global/globalThis (diblokir demi keamanan)" },
  { re: /(^|[^\w$.])(fs|child_process|worker_threads)\s*\./, label: "akses sistem/file (fs/child_process diblokir)" },
  { re: /(^|[^\w$.])eval\s*\(/, label: "eval() (diblokir demi keamanan)" },
  { re: /(^|[^\w$.])(new\s+)?Function\s*\(/, label: "Function() (diblokir demi keamanan)" },
  { re: /\b__proto__\b|\bconstructor\s*\.\s*constructor\b/, label: "akses prototype/constructor (diblokir)" },
  { re: /(^|[^\w$.])(setTimeout|setInterval|setImmediate|clearTimeout|clearInterval)\s*\(/, label: "setTimeout/setInterval (tidak tersedia, pakai await bot.sleep(ms))" },
  { re: /(^|[^\w$.])conn\s*\./, label: "conn.* (format plugin lama, ganti ke bot.reply/bot.send)" },
  { re: /(^|[^\w$.])handler\s*\./, label: "handler.* (atur trigger/alias di form dashboard, bukan di kode)" },
];

const PRIVATE_URL_RE = /https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])(?::\d+)?/i;

const TG_SUPPORTED = {
  msg: new Set(["chatId", "messageId", "from", "text", "args", "argText", "chatType", "isGroup", "isOwner", "replyTo"]),
  reply: true, sendMessage: true, sendPhoto: true, sendVideo: true, sendAudio: true, sendVoice: true,
  sendDocument: true, sendSticker: true, editMessageText: true, deleteMessage: true, sendChatAction: true,
  answerCallback: true, callback: "any",
  group: new Set(["getChat", "getMemberCount", "getAdmins", "ban", "unban", "pin", "unpin"]),
  http: new Set(["get", "post", "put", "delete", "request"]),
  storage: new Set(["get", "set", "del", "delete", "list"]),
  secret: new Set(["get"]),
  session: new Set(["get", "set", "del", "delete", "clear"]),
};

const DC_SUPPORTED = {
  msg: new Set(["guildId", "channelId", "messageId", "author", "content", "args", "argText", "memberRoles", "isAdmin", "isOwner"]),
  reply: true, send: true, edit: true, delete: true, react: true, embed: true,
  guild: new Set(["info"]),
  member: new Set(["addRole", "removeRole", "timeout", "kick"]),
  http: new Set(["get", "post", "put", "delete", "request"]),
  storage: new Set(["get", "set", "del", "delete", "list"]),
  secret: new Set(["get"]),
  session: new Set(["get", "set", "del", "delete", "clear"]),
};

function checkNs(cleanCode, ns, map, found) {
  const re = new RegExp(`(^|[^\\w$.])${ns}\\.([A-Za-z_$][\\w$]*)(?:\\s*\\.\\s*([A-Za-z_$][\\w$]*))?`, "g");
  let m;
  while ((m = re.exec(cleanCode))) {
    const top = m[2], sub = m[3];
    if (!Object.prototype.hasOwnProperty.call(map, top)) { found.add(`${ns}.${top}`); continue; }
    const rule = map[top];
    if (rule === "any") continue;
    if (rule instanceof Set && sub && !rule.has(sub)) found.add(`${ns}.${top}.${sub}`);
    if (rule === true && sub) found.add(`${ns}.${top}.${sub}`);
  }
}

function unsupportedApi(code, platform = "whatsapp") {
  const found = new Set();
  const pf = ["whatsapp", "telegram", "discord"].includes(platform) ? platform : "whatsapp";
  const raw = String(code || "");
  const cleanCode = stripStringsAndComments(raw);
  const noComments = stripComments(raw);

  // 1. Cek API sesuai platform + tolak penggunaan API platform lain
  if (pf === "whatsapp") {
    checkNs(cleanCode, "bot", BOT_SUPPORTED, found);
    if (/(^|[^\w$.])tg\./.test(cleanCode)) found.add("tg.* (API Telegram tidak berlaku di script WhatsApp)");
    if (/(^|[^\w$.])dc\./.test(cleanCode)) found.add("dc.* (API Discord tidak berlaku di script WhatsApp)");
  } else if (pf === "telegram") {
    checkNs(cleanCode, "tg", TG_SUPPORTED, found);
    if (/(^|[^\w$.])bot\./.test(cleanCode)) found.add("bot.* (API WhatsApp tidak berlaku di script Telegram, gunakan tg.*)");
    if (/(^|[^\w$.])dc\./.test(cleanCode)) found.add("dc.* (API Discord tidak berlaku di script Telegram, gunakan tg.*)");
  } else if (pf === "discord") {
    checkNs(cleanCode, "dc", DC_SUPPORTED, found);
    if (/(^|[^\w$.])bot\./.test(cleanCode)) found.add("bot.* (API WhatsApp tidak berlaku di script Discord, gunakan dc.*)");
    if (/(^|[^\w$.])tg\./.test(cleanCode)) found.add("tg.* (API Telegram tidak berlaku di script Discord, gunakan dc.*)");
  }

  // 2. Cek API / pola terlarang di luar Referensi API
  for (const r of FORBIDDEN_RULES) {
    if (r.re.test(cleanCode)) found.add(r.label);
  }

  // 3. Cek URL jaringan internal/privat
  if (PRIVATE_URL_RE.test(noComments)) {
    found.add("URL internal/privat (localhost/IP lokal diblokir)");
  }

  return [...found];
}
function unsupportedMsg(code, platform = "whatsapp") {
  const pf = ["whatsapp", "telegram", "discord"].includes(platform) ? platform : "whatsapp";
  const refUrl = pf === "telegram" ? "/referensi-api-telegram" : (pf === "discord" ? "/referensi-api-discord" : "/referensi-api");
  const list = unsupportedApi(code, pf);
  return list.length
    ? `Script ditolak karena memakai fitur di luar Referensi API ${pf.toUpperCase()}: ${list.join("; ")}. Cek ${refUrl} untuk daftar API yang diizinkan.`
    : "";
}

// ---------- Validasi ----------
const bytes = (s) => Buffer.byteLength(String(s || ""), "utf8");

function syntaxError(code) {
  try { new vm.Script('(async function () { "use strict";\n' + code + "\n})"); return null; }
  catch (e) { return String(e.message).slice(0, 160); }
}

function clean(body, uid, selfId) {
  const b = body || {};
  const d = {
    title: String(b.title || "").trim().slice(0, 60),
    trigger: String(b.trigger || "").trim().toLowerCase(),
    cat: String(b.cat || "").trim().slice(0, 30),
    vis: b.vis === "publik" ? "publik" : "privat",
    aliases: [...new Set((Array.isArray(b.aliases) ? b.aliases : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))],
    code: String(b.code || ""),
    event: String(b.event || ""),
    axes: {},
    cooldown: Math.min(3600, Math.max(0, Math.floor(Number(b.cooldown) || 0))),
    limit: Math.min(1000, Math.max(0, Math.floor(Number(b.limit) || 0))),
    level: Math.min(999, Math.max(0, Math.floor(Number(b.level) || 0))),
    desc: String(b.desc || "").trim().slice(0, 300),
    helper: String(b.helper || "").slice(0, 2000),
  };
  for (const k of AXES) if (b.axes && b.axes[k] === true) d.axes[k] = true;
  if (!d.title) return { error: "Judul wajib diisi." };
  if (!TRIG_RE.test(d.trigger)) return { error: "Perintah hanya boleh huruf, angka, minus, atau garis bawah (maks 40)." };
  if (!d.code.trim()) return { error: "Kode wajib diisi." };
  if (bytes(d.code) > MAX_BYTES) return { error: "Kode melebihi 100 KB." };
  if (bytes(d.event) > MAX_BYTES) return { error: "Event handler melebihi 100 KB." };
  if (d.aliases.length > MAX_ALIASES) return { error: `Aliases maksimal ${MAX_ALIASES}.` };
  if (d.aliases.some((a) => !TRIG_RE.test(a))) return { error: "Alias hanya boleh huruf, angka, minus, atau garis bawah." };
  if (d.axes.group && d.axes.private) return { error: "Batasan 'Hanya grup' dan 'Hanya chat pribadi' tidak bisa dipakai bersamaan." };
  const se = syntaxError(d.code); if (se) return { error: "Kode error: " + se };
  if (d.event.trim()) { const ee = syntaxError(d.event); if (ee) return { error: "Event handler error: " + ee }; }
  const pf = ["whatsapp", "telegram", "discord"].includes(body?.platform) ? body.platform : "whatsapp";
  const ua = unsupportedMsg(d.code + "\n" + d.event, pf); if (ua) return { error: ua };

  const names = [d.trigger, ...d.aliases];
  if (new Set(names).size !== names.length) return { error: "Trigger dan alias tidak boleh kembar." };
  const builtin = new Set();
  for (const c of U.getCommands(uid)) { builtin.add(String(c.name).toLowerCase()); (c.aliases || []).forEach((a) => builtin.add(String(a).toLowerCase())); }
  const hitB = names.find((n) => builtin.has(n));
  if (hitB) return { error: `"${hitB}" sudah dipakai command bawaan bot.` };
  for (const o of load(uid)) {
    if (o.id === selfId) continue;
    const used = [o.trigger, ...(o.aliases || [])];
    const hit = names.find((n) => used.includes(n));
    if (hit) return { error: `"${hit}" sudah dipakai script lain.` };
  }
  return { data: d };
}

// Tanda tangan kode (code + event) untuk membandingkan hasil fork dengan aslinya.
const codeSig = (d) => crypto.createHash("sha256").update(JSON.stringify([d.code || "", d.event || ""])).digest("hex");
// Bandingkan dengan script asli (jika masih ada di galeri) atau salinan saat di-fork.
function forkState(s, data) {
  if (!s.forkSrc) return null;
  const srcList = safeUid(s.forkSrc.uid) ? load(s.forkSrc.uid) : [];
  const src = srcList.find((x) => x.id === s.forkSrc.id);
  const sig = codeSig(data || s);
  const same = sig === s.forkSrc.sig || (!!src && sig === codeSig(src));
  return { state: same ? "same" : "changed", missing: !src, trigger: s.forkSrc.trigger };
}

const publicView = (s) => ({
  forkOf: s.forkSrc ? { uid: s.forkSrc.uid, id: s.forkSrc.id, trigger: s.forkSrc.trigger } : null,
  id: s.id, title: s.title, trigger: s.trigger, cat: s.cat, vis: s.vis, aliases: s.aliases || [],
  active: !!s.active, status: s.status, date: s.date, code: s.code, event: s.event || "",
  axes: s.axes || {}, cooldown: s.cooldown || 0, limit: s.limit || 0, level: s.level || 0,
  desc: s.desc || "", helper: s.helper || "", reason: s.reason || "",
  verifiedAt: s.verifiedAt || "", rejectedBy: s.rejectedBy || "",
});

// Status aktif yang diminta user saat simpan dipertahankan selama script boleh jalan
// (disetujui dan batas event handler aktif belum penuh). Selain itu jatuh ke nonaktif.
function resolveActive(uid, s, want) {
  if (!want) return { active: false };
  if (s.status !== "disetujui" || s.approvedHash !== hashOf(s)) return { active: false, note: "Menunggu persetujuan admin, belum bisa aktif." };
  if (s.event && s.event.trim() && load(uid).filter((x) => x.active && x.id !== s.id && (x.event || "").trim()).length >= MAX_EVENT_ACTIVE)
    return { active: false, note: `Maksimal ${MAX_EVENT_ACTIVE} script dengan event handler aktif, script ini disimpan nonaktif.` };
  return { active: true };
}

// ---------- Akses Nitro (khusus member Nitro aktif di WhatsApp, Telegram, atau Discord) ----------
function isNitroUser(uid, platform) {
  const u = auth.findUserById(uid);
  if (!u) return false;
  if (u.role === "admin") return true;
  if (platform) return auth.getAccess(u, platform).status === "paid";
  return auth.PLATFORMS.some((p) => auth.getAccess(u, p).status === "paid");
}
const NITRO_ERR = "Fitur Script khusus member Nitro aktif (WhatsApp, Telegram, atau Discord). Upgrade ke Nitro di halaman Pricing.";
function requireNitro(req, res, next) {
  if (!isNitroUser(req.userId)) return res.status(403).json({ error: NITRO_ERR, needNitro: true });
  next();
}

// ---------- API user: /api/bot/scripts ----------
function userRouter() {
  const r = express.Router();
  r.use(auth.requireAuth);
  const find = (req) => load(req.userId).find((x) => x.id === req.params.id);

  r.get("/", (req, res) => {
    const pf = String(req.query.platform || "").toLowerCase();
    const list = load(req.userId).filter((x) => !pf || (x.platform || "whatsapp") === pf);
    res.json({ scripts: list.map(publicView), sandbox: sandboxReady(), nitro: isNitroUser(req.userId, pf || undefined) });
  });

  // Secret: hanya nama yang dikembalikan. Nilai tidak pernah keluar dari server.
  r.get("/secrets", (req, res) => {
    const d = readSecrets(req.userId);
    res.json({ account: Object.keys(d.account), scripts: Object.fromEntries(Object.entries(d.scripts).map(([k, v]) => [k, Object.keys(v)])) });
  });
  const putSecret = (req, res, scope, sid) => {
    const key = String(req.params.key || "");
    if (!SECRET_KEY_RE.test(key)) return res.status(400).json({ error: "Nama secret hanya huruf besar, angka, dan garis bawah (maks 40)." });
    const value = req.body && typeof req.body.value === "string" ? req.body.value : "";
    if (!value || value.length > 4096) return res.status(400).json({ error: "Nilai secret wajib diisi (maks 4096 karakter)." });
    const d = readSecrets(req.userId);
    if (scope === "account") d.account[key] = encSecret(value);
    else { d.scripts[sid] = d.scripts[sid] || {}; d.scripts[sid][key] = encSecret(value); }
    writeSecrets(req.userId, d);
    res.json({ ok: true });
  };
  const delSecret = (req, res, scope, sid) => {
    const key = String(req.params.key || "");
    const d = readSecrets(req.userId);
    if (scope === "account") delete d.account[key];
    else if (d.scripts[sid]) delete d.scripts[sid][key];
    writeSecrets(req.userId, d);
    res.json({ ok: true });
  };
  r.put("/secrets/account/:key", requireNitro, (req, res) => putSecret(req, res, "account"));
  r.delete("/secrets/account/:key", requireNitro, (req, res) => delSecret(req, res, "account"));
  r.put("/secrets/script/:id/:key", requireNitro, (req, res) => {
    if (!load(req.userId).find((x) => x.id === req.params.id)) return res.status(404).json({ error: "Script tidak ditemukan." });
    putSecret(req, res, "script", req.params.id);
  });
  r.delete("/secrets/script/:id/:key", requireNitro, (req, res) => delSecret(req, res, "script", req.params.id));

  // Verifikasi ulang: cek kompilasi kode + event handler. Lolos -> disetujui, gagal -> ditolak (alasan: error).
  // Script yang ditolak admin tidak bisa disetujui lewat verifikasi otomatis.
  r.post("/:id/verify", requireNitro, (req, res) => {
    const s = find(req);
    if (!s) return res.status(404).json({ error: "Script tidak ditemukan." });
    if (s.status === "ditolak" && s.rejectedBy === "admin") return res.status(400).json({ error: "Script ditolak admin. Ubah kodenya lalu simpan untuk diajukan ulang." });
    let err = syntaxError(s.code) ? "Kode error: " + syntaxError(s.code) : "";
    if (!err && (s.event || "").trim()) { const ee = syntaxError(s.event); if (ee) err = "Event handler error: " + ee; }
    if (!err) err = unsupportedMsg((s.code || "") + "\n" + (s.event || ""), s.platform || "whatsapp");
    if (err) {
      s.status = "ditolak"; s.active = false; s.approvedHash = ""; s.reason = err.slice(0, 200); s.rejectedBy = "auto"; s.verifiedAt = "";
    } else if (autoApprove()) {
      s.status = "disetujui"; s.approvedHash = hashOf(s); s.reason = ""; s.rejectedBy = ""; s.verifiedAt = today();
    }
    save(req.userId, load(req.userId).map((x) => (x.id === s.id ? s : x)));
    res.json({ script: publicView(s), ok: !err });
  });

  r.get("/:id/fork-check", (req, res) => {
    const s = find(req);
    if (!s) return res.status(404).json({ error: "Script tidak ditemukan." });
    const st = forkState(s);
    if (!st) return res.status(400).json({ error: "Script ini bukan hasil fork." });
    res.json(st);
  });

  r.post("/", requireNitro, (req, res) => {
    const list = load(req.userId);
    if (list.length >= MAX_SCRIPTS) return res.status(400).json({ error: `Maksimal ${MAX_SCRIPTS} script.` });
    const v = clean(req.body, req.userId, null);
    if (v.error) return res.status(400).json({ error: v.error });
    const pf = ["whatsapp", "telegram", "discord"].includes(req.body?.platform) ? req.body.platform : "whatsapp";
    const s = { id: newId(), platform: pf, ...v.data, active: false, date: today(), created: today(), ...approvalFor(v.data) };
    // Default aktif; user bisa mematikannya sebelum simpan.
    const act = resolveActive(req.userId, s, req.body?.active !== false);
    s.active = act.active;
    save(req.userId, [s, ...list]);
    res.json({ script: publicView(s), note: act.note || "" });
  });

  r.put("/:id", requireNitro, (req, res) => {
    const s = find(req);
    if (!s) return res.status(404).json({ error: "Script tidak ditemukan." });
    const v = clean(req.body, req.userId, s.id);
    if (v.error) return res.status(400).json({ error: v.error });
    // Setiap perubahan harus disetujui ulang; aktif hanya bila disetujui (mode otomatis: langsung).
    // Script yang pernah ditolak admin tidak ikut disetujui otomatis saat diubah; harus ditinjau ulang admin.
    const wasRejected = s.status === "ditolak" && s.rejectedBy !== "auto"; // gagal verifikasi otomatis bisa diperbaiki sendiri
    const wasActive = !!s.active;
    if (v.data.vis === "publik" && s.forkSrc && forkState(s, v.data).state === "same")
      return res.status(400).json({ error: "Script hasil fork masih sama persis dengan aslinya. Ubah kodenya dulu sebelum dipublikasikan." });
    const appr = wasRejected ? { status: "menunggu", approvedHash: "", reason: "", rejectedBy: "", verifiedAt: "" } : approvalFor(s_pending(s, v.data));
    Object.assign(s, v.data, { active: false, date: today() }, appr);
    // Pertahankan pilihan aktif/nonaktif dari form (tanpa kiriman, ikut status sebelumnya).
    const act = resolveActive(req.userId, s, typeof req.body?.active === "boolean" ? req.body.active : wasActive);
    s.active = act.active;
    save(req.userId, load(req.userId));
    res.json({ script: publicView(s), note: act.note || "" });
  });

  r.patch("/:id", requireNitro, (req, res) => {
    const s = find(req);
    if (!s) return res.status(404).json({ error: "Script tidak ditemukan." });
    const want = !!req.body?.active;
    if (want) {
      if (s.status !== "disetujui" || s.approvedHash !== hashOf(s)) {
        return res.status(400).json({ error: s.status === "ditolak" ? "Script ditolak admin, tidak bisa diaktifkan." : "Menunggu persetujuan admin sebelum bisa diaktifkan." });
      }
      if (s.event && s.event.trim() && load(req.userId).filter((x) => x.active && x.id !== s.id && (x.event || "").trim()).length >= MAX_EVENT_ACTIVE) {
        return res.status(400).json({ error: `Maksimal ${MAX_EVENT_ACTIVE} script dengan event handler aktif.` });
      }
    }
    s.active = want;
    save(req.userId, load(req.userId));
    res.json({ script: publicView(s) });
  });

  r.delete("/:id", (req, res) => {
    const list = load(req.userId);
    if (!list.some((x) => x.id === req.params.id)) return res.status(404).json({ error: "Script tidak ditemukan." });
    save(req.userId, list.filter((x) => x.id !== req.params.id));
    res.json({ ok: true });
  });
  return r;
}

// ---------- API admin: persetujuan ----------
function adminRoutes(admin, { audit }) {
  admin.get("/scripts", (req, res) => {
    const status = String(req.query.status || "");
    const out = [];
    for (const uid of allUids()) {
      const u = auth.findUserById(uid);
      for (const s of load(uid)) {
        if (status && s.status !== status) continue;
        out.push({ ...publicView(s), uid, email: u?.email || uid, changed: s.approvedHash !== "" && s.approvedHash !== hashOf(s) });
      }
    }
    out.sort((a, b) => (a.status === "menunggu" ? 0 : 1) - (b.status === "menunggu" ? 0 : 1) || String(b.date).localeCompare(a.date));
    res.json({ scripts: out });
  });

  admin.post("/scripts/:uid/:id/decision", (req, res) => {
    const { uid, id } = req.params;
    if (!safeUid(uid)) return res.status(400).json({ error: "User tidak valid." });
    const list = load(uid);
    const s = list.find((x) => x.id === id);
    if (!s) return res.status(404).json({ error: "Script tidak ditemukan." });
    const d = req.body?.decision;
    if (d === "approve") {
      s.status = "disetujui"; s.approvedHash = hashOf(s); s.reason = ""; s.rejectedBy = ""; s.verifiedAt = today();
      audit(req, "script-setuju", `${uid}/${s.trigger}`);
    } else if (d === "reject") {
      s.status = "ditolak"; s.active = false; s.approvedHash = ""; s.rejectedBy = "admin";
      s.reason = String(req.body?.reason || "").replace(/\s+/g, " ").trim().slice(0, 200);
      audit(req, "script-tolak", `${uid}/${s.trigger}${s.reason ? " · " + s.reason : ""}`);
    } else return res.status(400).json({ error: "Keputusan harus approve atau reject." });
    save(uid, list);
    res.json({ script: publicView(s) });
  });
}

// ---------- Sandbox ----------
let permFlag; // undefined = belum dicek, null = tidak tersedia
function sandboxReady() {
  if (permFlag !== undefined) return !!permFlag;
  permFlag = null;
  for (const flag of ["--permission", "--experimental-permission"]) {
    const r = spawnSync(process.execPath, [flag, "--allow-fs-read=" + RUNNER, RUNNER], { input: "{}", env: {}, timeout: 5000 });
    // Runner membalas JSON walau input kosong; status 0 berarti flag dikenali dan berjalan.
    if (r.status === 0 && String(r.stdout).includes("{")) { permFlag = flag; break; }
  }
  if (!permFlag) console.error("[script] Node ini tidak mendukung permission model. Eksekusi script kustom dimatikan. Pakai Node 20.x terbaru atau 22+.");
  return !!permFlag;
}

let running = 0;
const queue = [];
const perUser = new Map();

function execOnce(uid, code, payload) {
  return new Promise((resolve) => {
    if (!sandboxReady()) return resolve({ error: "Sandbox tidak tersedia di server ini." });
    if ((perUser.get(uid) || 0) >= MAX_PER_USER) return resolve({ error: "Terlalu banyak script berjalan bersamaan. Coba lagi sebentar." });
    if (queue.length >= MAX_QUEUE) return resolve({ error: "Server sedang sibuk. Coba lagi sebentar." });
    perUser.set(uid, (perUser.get(uid) || 0) + 1);
    const job = () => {
      running++;
      const done = (v) => { running--; perUser.set(uid, Math.max(0, (perUser.get(uid) || 1) - 1)); resolve(v); const n = queue.shift(); if (n) n(); };
      const c = spawn(process.execPath, [permFlag, "--allow-fs-read=" + RUNNER, "--max-old-space-size=64", RUNNER], { env: {}, stdio: ["pipe", "pipe", "ignore"] });
      let out = "", over = false, finished = false;
      const end = (v) => { if (finished) return; finished = true; clearTimeout(timer); done(v); };
      const timer = setTimeout(() => { try { c.kill("SIGKILL"); } catch (_) {} end({ error: `Script melebihi batas waktu ${RUN_TIMEOUT / 1000} detik.` }); }, RUN_TIMEOUT);
      c.stdout.on("data", (d) => { out += d; if (out.length > 16 * 1024 * 1024 && !over) { over = true; try { c.kill("SIGKILL"); } catch (_) {} end({ error: "Keluaran script terlalu besar." }); } });
      c.on("error", () => end({ error: "Gagal menjalankan sandbox." }));
      c.on("close", () => {
        if (finished) return;
        try { end(JSON.parse(out)); } catch { end({ error: "Script berhenti tanpa hasil (mungkin kehabisan memori)." }); }
      });
      c.stdin.on("error", () => {});
      c.stdin.end(JSON.stringify({ code, ctx: payload.ctx, store: payload.store, results: payload.results, session: payload.session, secrets: payload.secrets, timeout: RUN_TIMEOUT - 500 }));
    };
    if (running < MAX_PARALLEL) job(); else queue.push(job);
  });
}


// ---------- Operasi host untuk script (http, store, kick, download) ----------
const MAX_ROUNDS = 6;               // batas putaran eksekusi ulang per pemicu
const HTTP_TIMEOUT = 8000, HTTP_MAX_BODY = 262144;
const STORE_MAX_KEYS = 100, STORE_MAX_VALUE = 16384;
const MEDIA_MAX = 8 * 1024 * 1024;
const MEDIA_KEYS = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"];
const SILENT = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return SILENT; } };

const unwrapMsg = (msg) => (msg && (msg.ephemeralMessage?.message || msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message)) || msg || null;
const mediaKeyOf = (msg) => { const m = unwrapMsg(msg); return m ? MEDIA_KEYS.find((k) => m[k]) || null : null; };
const mediaTypeOf = (msg) => { const k = mediaKeyOf(msg); return k ? k.replace("Message", "") : null; };
function quotedSource(c) {
  const root = unwrapMsg(c.m && c.m.message) || {};
  const ci = Object.values(root).find((v) => v && typeof v === "object" && v.contextInfo)?.contextInfo;
  if (!ci || !ci.quotedMessage) return null;
  return { key: { remoteJid: c.jid, id: ci.stanzaId, participant: ci.participant, fromMe: false }, message: unwrapMsg(ci.quotedMessage) };
}

// ---------- Secret (bot.secret): terenkripsi AES-256-GCM, per akun dan per script ----------
const SECRET_KEY_FILE = path.join(DATA_DIR, "secret.key");
let _secretKey = null;
function secretKey() {
  if (_secretKey) return _secretKey;
  if (process.env.SECRET_KEY) { _secretKey = crypto.createHash("sha256").update(String(process.env.SECRET_KEY)).digest(); return _secretKey; }
  try { _secretKey = Buffer.from(fs.readFileSync(SECRET_KEY_FILE, "utf8").trim(), "hex"); }
  catch (_) {
    _secretKey = crypto.randomBytes(32);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SECRET_KEY_FILE, _secretKey.toString("hex"), { mode: 0o600 });
  }
  return _secretKey;
}
function encSecret(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", secretKey(), iv);
  const ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
function decSecret(b64) {
  try {
    const b = Buffer.from(String(b64), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", secretKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch (_) { return null; }
}
const secretsFile = (uid) => path.join(ROOT, uid, "secrets.json");
function readSecrets(uid) {
  if (!safeUid(uid)) return { account: {}, scripts: {} };
  try { const j = JSON.parse(fs.readFileSync(secretsFile(uid), "utf8")); return { account: j.account || {}, scripts: j.scripts || {} }; }
  catch (_) { return { account: {}, scripts: {} }; }
}
function writeSecrets(uid, obj) {
  const f = secretsFile(uid);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(tmp, f);
}
const SECRET_KEY_RE = /^[A-Z][A-Z0-9_]{0,39}$/;
// Ambil nama secret yang dipanggil dengan literal: bot.secret.get("NAMA")
function scanSecretKeys(code) {
  const keys = new Set();
  const re = /bot\.secret\.get\(\s*["']([A-Z][A-Z0-9_]{0,39})["']\s*\)/g;
  let m; const src = String(code || "");
  while ((m = re.exec(src))) keys.add(m[1]);
  return [...keys];
}
// Script-level menimpa akun-level untuk key yang sama.
function resolveSecrets(uid, sid, keys) {
  const d = readSecrets(uid);
  const out = {};
  for (const k of keys) {
    const enc = (d.scripts[sid] && d.scripts[sid][k]) || d.account[k];
    out[k] = enc ? decSecret(enc) : null;
  }
  return out;
}

// Penyimpanan per script (maks 100 key, 16 KB per nilai). Sinkron: aman dari balapan dalam satu proses.
const storeFile = (uid, sid) => path.join(ROOT, uid, "script-store", sid + ".json");
const safeSid = (sid) => /^[A-Za-z0-9_-]+$/.test(String(sid || ""));
function readStore(uid, sid) {
  if (!safeUid(uid) || !safeSid(sid)) return {};
  try { const j = JSON.parse(fs.readFileSync(storeFile(uid, sid), "utf8")); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; }
  catch (_) { return {}; }
}
function writeStore(uid, sid, obj) {
  const f = storeFile(uid, sid);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, f);
}

// Sesi per script per chat (grup atau chat pribadi). Kedaluwarsa dicek saat dibaca.
const sessionFile = (uid, sid) => path.join(ROOT, uid, "script-session", sid + ".json");
function readSession(uid, sid, chat) {
  if (!safeUid(uid) || !safeSid(sid) || !chat) return null;
  let all = {};
  try { all = JSON.parse(fs.readFileSync(sessionFile(uid, sid), "utf8")) || {}; } catch (_) { return null; }
  const rec = all[chat];
  if (!rec || typeof rec !== "object" || !(rec.expiresAt > Date.now())) return null;
  return rec;
}
function writeSession(uid, sid, chat, rec) {
  const f = sessionFile(uid, sid);
  let all = {};
  try { all = JSON.parse(fs.readFileSync(f, "utf8")) || {}; } catch (_) {}
  if (rec === null) delete all[chat]; else all[chat] = rec;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(all));
  fs.renameSync(tmp, f);
}

function isPrivateIp(ip) {
  const net = require("net");
  ip = String(ip).toLowerCase();
  if (ip.startsWith("::ffff:")) { const v4 = ip.slice(7); if (!net.isIPv4(v4)) return true; ip = v4; }
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) return ip === "::1" || ip === "::" || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip);
  return true;
}

async function httpOp(a) {
  const net = require("net");
  const dns = require("dns").promises;
  let u;
  try { u = new URL(String(a.url || "")); } catch (_) { throw new Error("URL tidak valid."); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Hanya http/https yang diizinkan.");
  if (u.username || u.password) throw new Error("URL tidak boleh berisi kredensial.");
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((x) => isPrivateIp(x.address))) throw new Error("Alamat tujuan tidak diizinkan.");
  const method = a.method === "POST" ? "POST" : "GET";
  const headers = {};
  const h = a.headers && typeof a.headers === "object" && !Array.isArray(a.headers) ? a.headers : {};
  let n = 0;
  for (const k of Object.keys(h)) {
    if (++n > 20) break;
    if (/^[A-Za-z0-9-]{1,50}$/.test(k) && typeof h[k] === "string") headers[k] = h[k].slice(0, 1000);
  }
  const body = method === "POST" && a.body !== null && a.body !== undefined ? String(a.body).slice(0, HTTP_MAX_BODY) : undefined;
  const res = await fetch(u.href, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(HTTP_TIMEOUT) });
  if (res.status >= 300 && res.status < 400) return { ok: false, status: res.status, body: "" };
  const len = Number(res.headers.get("content-length") || 0);
  if (len > HTTP_MAX_BODY * 4) throw new Error("Respons terlalu besar.");
  const buf = Buffer.from(await res.arrayBuffer());
  return { ok: res.ok, status: res.status, body: buf.subarray(0, HTTP_MAX_BODY).toString("utf8") };
}

async function kickOp(c, jid) {
  if (!c || !c.isGroup) throw new Error("Hanya bisa dipakai di grup.");
  if (typeof jid !== "string" || !/^[\w.:+-]+@(s\.whatsapp\.net|lid|g\.us)$/.test(jid)) throw new Error("JID tidak valid.");
  const g = await c.deps.groupInfo(c.sock, c.jid, false).catch(() => null);
  if (!g || !g.admins.has(c.botPhone)) throw new Error("Jadikan bot admin grup dulu.");
  if (!c.isOwner && !g.admins.has(c.sender)) throw new Error("Hanya admin grup yang bisa mengeluarkan anggota.");
  if (jid === c.botPhone) throw new Error("Bot tidak bisa mengeluarkan dirinya sendiri.");
  await c.sock.groupParticipantsUpdate(c.jid, [jid], "remove");
  return { ok: true };
}

// Hapus pesan. Pesan bot sendiri selalu boleh. Pesan orang lain: bot harus admin grup,
// dan yang memanggil harus admin grup atau owner bot.
async function deleteOp(c, key) {
  if (!c || !key || !key.id) throw new Error("Pesan tidak ditemukan.");
  if (!key.fromMe) {
    if (!c.isGroup) throw new Error("Hanya bisa menghapus pesan bot di chat pribadi.");
    const g = await c.deps.groupInfo(c.sock, c.jid, false).catch(() => null);
    if (!g || !g.admins.has(c.botPhone)) throw new Error("Jadikan bot admin grup dulu.");
    const own = (key.participant || "") === c.sender;   // pesan milik pemanggil sendiri
    if (!own && !c.isOwner && !g.admins.has(c.sender)) throw new Error("Hanya admin grup yang bisa menghapus pesan orang lain.");
  }
  await c.sock.sendMessage(c.jid, { delete: key });
  return { ok: true };
}

// Ambil media dari pesan pemicu atau pesan yang di-reply. Null kalau tidak ada media.
async function fetchMedia(c, quoted) {
  const src = quoted ? quotedSource(c) : (c.m && c.m.message ? { key: c.m.key, message: unwrapMsg(c.m.message) } : null);
  const k = src ? mediaKeyOf(src.message) : null;
  if (!k) return null;
  const { downloadMediaMessage } = require("@whiskeysockets/baileys");
  const buf = await downloadMediaMessage(src, "buffer", {}, { logger: SILENT, reuploadRequest: c.sock.updateMediaMessage });
  if (!buf || buf.length > MEDIA_MAX) throw new Error("Media melebihi 8 MB.");
  return { buf, mime: String(src.message[k].mimetype || "") };
}

async function downloadOp(c, quoted) {
  const got = await fetchMedia(c, quoted);
  if (!got) return { ok: false };
  return { ok: true, mime: got.mime, size: got.buf.length, base64: got.buf.toString("base64") };
}

// ---------- Upload media jadi URL publik (bot.msg.upload) ----------
// File disimpan dengan nama acak dan dihapus otomatis setelah 1 jam.
const PUBLIC_MEDIA_DIR = path.join(DATA_DIR, "public-media");
const MEDIA_TTL = 60 * 60 * 1000;
const MEDIA_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf" };
function publicBase() { return (process.env.PUBLIC_URL || "https://ayasoft.my.id").replace(/\/$/, ""); }
function sweepPublicMedia() {
  let names = [];
  try { names = fs.readdirSync(PUBLIC_MEDIA_DIR); } catch (_) { return; }
  const now = Date.now();
  for (const n of names) {
    try { const f = path.join(PUBLIC_MEDIA_DIR, n); if (now - fs.statSync(f).mtimeMs > MEDIA_TTL) fs.unlinkSync(f); } catch (_) {}
  }
}
setInterval(sweepPublicMedia, 10 * 60 * 1000).unref();

async function uploadOp(c, quoted) {
  const got = await fetchMedia(c, quoted);
  if (!got) return { ok: false };
  const ext = MEDIA_EXT[got.mime.split(";")[0].trim().toLowerCase()] || "bin";
  fs.mkdirSync(PUBLIC_MEDIA_DIR, { recursive: true });
  const name = crypto.randomBytes(16).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(PUBLIC_MEDIA_DIR, name), got.buf);
  return { ok: true, url: publicBase() + "/media/" + name, mime: got.mime, size: got.buf.length };
}

// Template pesan bawaan (bot.mess) dan snapshot config (bot.config, read-only).
const MESS_TEMPLATES = require("./defaults.json").mess || {};
const CONFIG_KEYS = ["prefixMode", "packname", "authorname", "footerText", "game", "autoread", "antidelete",
  "onlyGroup", "onlyIndo", "onlyPrem", "levelling", "self", "buttonMode", "limit", "balancePerLimit", "joinToUse"];
function configSnapshot(c) {
  const st = (c && c.settings) || {};
  const out = { prefix: c.prefix || "", name: st.botName || "", anticall: !!(st.anticall && st.anticall !== "off") };
  for (const k of CONFIG_KEYS) {
    const v = st[k];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

// Menjalankan satu permintaan dari sandbox. Pemanggil membungkus hasil/galat.
async function hostOp(uid, env, req) {
  const a = req.args && typeof req.args === "object" ? req.args : {};
  switch (req.op) {
    case "http": return httpOp(a);
    case "kick": return kickOp(env.c, a.jid);
    case "groups.join": {
      const raw = String(a.link || "").trim();
      const match = raw.match(/(?:chat\.whatsapp\.com\/)?([A-Za-z0-9]{15,30})/);
      if (!match) return { ok: false, error: "Link undangan grup WhatsApp tidak valid." };
      try {
        const resJid = await env.c.sock.groupAcceptInvite(match[1]);
        return { ok: true, jid: resJid || "" };
      } catch (err) {
        return { ok: false, error: err.message || "Gagal bergabung ke grup." };
      }
    }
    case "groups.fromLink": {
      const raw = String(a.link || "").trim();
      const match = raw.match(/(?:chat\.whatsapp\.com\/)?([A-Za-z0-9]{15,30})/);
      if (!match) return { ok: false, error: "Link undangan grup WhatsApp tidak valid." };
      try {
        const info = await env.c.sock.groupGetInviteInfo(match[1]);
        return { ok: true, id: info?.id || "", name: info?.subject || "", size: info?.size || 0, desc: info?.desc || "" };
      } catch (err) {
        return { ok: false, error: err.message || "Gagal mengambil info grup." };
      }
    }
    case "users.get": {
      const phone = String(a.phone || "").replace(/\D/g, "");
      if (!phone) return { ok: false, error: "Nomor user kosong." };
      const E = env.c.deps?.E || require("./economy");
      const u = E.getUser ? E.getUser(env.c.uid, phone) : null;
      return u ? { ok: true, phone, level: u.level || 0, xp: u.xp || 0, limit: u.limit || 0, balance: u.balance || 0 } : { ok: false, error: "User tidak ditemukan." };
    }
    case "users.update": {
      const phone = String(a.phone || "").replace(/\D/g, "");
      const patch = a.patch && typeof a.patch === "object" ? a.patch : {};
      if (!phone) return { ok: false, error: "Nomor user kosong." };
      const E = env.c.deps?.E || require("./economy");
      if (patch.addBalance && E.addBalance) E.addBalance(env.c.uid, phone, Number(patch.addBalance) || 0);
      if (patch.addLimit && E.addLimit) E.addLimit(env.c.uid, phone, Number(patch.addLimit) || 0);
      if (patch.addXp && E.addXp) E.addXp(env.c.uid, phone, Number(patch.addXp) || 0);
      const u = E.getUser ? E.getUser(env.c.uid, phone) : null;
      return { ok: true, phone, level: u?.level || 0, xp: u?.xp || 0, limit: u?.limit || 0, balance: u?.balance || 0 };
    }
    case "download": return downloadOp(env.c, !!a.quoted);
    case "upload": return uploadOp(env.c, !!a.quoted);
    case "session.set": {
      const chat = String(env.chat || "");
      if (!chat) throw new Error("Session hanya untuk chat.");
      const data = a.data === undefined ? {} : a.data;
      if (Buffer.byteLength(JSON.stringify(data), "utf8") > STORE_MAX_VALUE) throw new Error("Data session melebihi 16 KB.");
      const cur = readSession(uid, env.s.id, chat);
      const ttl = Math.floor(Number(a.ttl) || 0);
      const expiresAt = ttl > 0 ? Date.now() + Math.min(3600, Math.max(1, ttl)) * 1000 : (cur ? cur.expiresAt : Date.now() + 300 * 1000);
      writeSession(uid, env.s.id, chat, { data, expiresAt });
      return { ok: true };
    }
    case "session.end": {
      const chat = String(env.chat || "");
      if (chat) writeSession(uid, env.s.id, chat, null);
      return { ok: true };
    }
    case "msg.delete": return deleteOp(env.c, a.quoted ? quotedSource(env.c)?.key : (env.c.m && env.c.m.key));
    case "msg.deleteId": {
      const id = String(a.id || "");
      if (!id) throw new Error("ID pesan kosong.");
      const key = { remoteJid: env.c.jid, id, fromMe: !a.sender, participant: a.sender ? String(a.sender) : undefined };
      return deleteOp(env.c, key);
    }
    case "owner.isPremium": {
      const phone = String(a.jid || "").split("@")[0];
      if (!/^\d{5,20}$/.test(phone) || !env.c) return false;
      return !!env.c.deps.E.isPremium(uid, phone);
    }
    case "owner.isSewa": {
      const jid = String(a.jid || "");
      if (!/@g\.us$/.test(jid) || !env.c) return false;
      return !!env.c.deps.sewa.isActive(uid, jid);
    }
    case "sleep": { const ms = Math.min(30000, Math.max(0, Number(a.ms) || 0)); await new Promise((r) => setTimeout(r, ms)); return { ok: true }; }
    case "owner.addPremium": {
      const c = env.c;
      if (!c || !c.isOwner) throw new Error("Hanya owner bot.");
      const phone = String(a.jid || "").split("@")[0];
      if (!/^\d{5,20}$/.test(phone)) throw new Error("Nomor tidak valid.");
      const days = Math.max(1, Math.floor((Number(a.ms) || 0) / 86400000));
      c.deps.E.addPremium(uid, phone, days, c.settings);
      return { ok: true };
    }
    case "store.set": {
      const key = String(a.key || "");
      const value = String(a.value === undefined ? "" : a.value);
      if (!key || key.length > 100) throw new Error("Key harus 1-100 karakter.");
      if (Buffer.byteLength(value, "utf8") > STORE_MAX_VALUE) throw new Error("Nilai melebihi 16 KB.");
      const cur = readStore(uid, env.s.id);
      if (!Object.prototype.hasOwnProperty.call(cur, key) && Object.keys(cur).length >= STORE_MAX_KEYS) throw new Error("Batas 100 key per script tercapai.");
      cur[key] = value;
      writeStore(uid, env.s.id, cur);
      return { ok: true };
    }
    default: throw new Error("Operasi tidak dikenal: " + req.op);
  }
}

// Menjalankan script. Kalau script meminta operasi host, operasi dijalankan lalu script diulang
// dengan hasil yang sudah ada sampai selesai (atau sampai batas putaran).
async function exec(uid, code, ctx, env) {
  const results = {};
  // Snapshot store diambil sekali per pemicu agar putaran ulang deterministik (kunci hasil tetap sama).
  const store = env && env.s ? readStore(uid, env.s.id) : {};
  const chat = String((ctx && (ctx.groupId || ctx.sender)) || "");
  const session = env && env.s ? readSession(uid, env.s.id, chat) : null;
  const secrets = env && env.s ? resolveSecrets(uid, env.s.id, scanSecretKeys(code)) : {};
  if (env) env.chat = chat;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await execOnce(uid, code, { ctx, store, results, session, secrets });
    if (!res || !Array.isArray(res.need)) {
      // console.log/warn/error dari script masuk log bot (bukan ke chat).
      if (res && Array.isArray(res.logs) && env && env.c && env.c.bot && env.c.bot.log) {
        for (const l of res.logs) env.c.bot.log(`Script "${env.s ? env.s.trigger : "?"}" ${l.lvl}: ${l.text}`, l.lvl === "error" ? "err" : "info");
      }
      return res;
    }
    if (!env || !env.c || !env.s) return { error: "Operasi ini hanya bisa dipakai dari pesan bot." };
    for (const req of res.need) {
      const out = await hostOp(uid, env, req).then(
        (value) => ({ key: req.key, ok: true, value }),
        (e) => ({ key: req.key, ok: false, error: String((e && e.message) || e).slice(0, 200) })
      );
      results[out.key] = out;
    }
  }
  return { error: "Script terlalu banyak memanggil layanan eksternal." };
}

// ---------- Eksekusi dari handler ----------
const lastEvent = new Map(); // "uid|id|sender" -> waktu
const lastCmd = new Map();   // "uid|id|sender" -> waktu

const runnable = (s) => s.active && s.status === "disetujui" && s.approvedHash === hashOf(s);

const MEDIA_FETCH_MAX = 8 * 1024 * 1024;
async function fetchBytesSafe(urlStr) {
  const net = require("net");
  const dns = require("dns").promises;
  let u;
  try { u = new URL(String(urlStr || "")); } catch (_) { throw new Error("URL media tidak valid."); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("URL media tidak diizinkan.");
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((x) => isPrivateIp(x.address))) throw new Error("Alamat media tidak diizinkan.");
  const res = await fetch(u.href, { redirect: "manual", signal: AbortSignal.timeout(HTTP_TIMEOUT) });
  if (!res.ok) throw new Error("Gagal mengambil media (HTTP " + res.status + ").");
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MEDIA_FETCH_MAX) throw new Error("Media melebihi 8 MB.");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MEDIA_FETCH_MAX) throw new Error("Media melebihi 8 MB.");
  return { buf, mime: String(res.headers.get("content-type") || "").split(";")[0].trim() };
}

async function sendMediaAction(sock, jid, m, a, quote) {
  const media = a.media || {};
  let buf, mime = String(media.mime || "");
  if (media.base64 !== undefined) {
    buf = Buffer.from(String(media.base64), "base64");
    if (buf.length > MEDIA_FETCH_MAX) throw new Error("Media melebihi 8 MB.");
  } else {
    const got = await fetchBytesSafe(media.url);
    buf = got.buf; mime = mime || got.mime;
  }
  const caption = media.caption || undefined;
  const opts = quote ? { quoted: m } : undefined;
  if (media.asDocument) {
    return sock.sendMessage(jid, { document: buf, mimetype: mime || "application/octet-stream", fileName: media.fileName || "file", caption }, opts);
  }
  if (mime.startsWith("image/")) return sock.sendMessage(jid, { image: buf, caption }, opts);
  if (mime.startsWith("video/")) return sock.sendMessage(jid, { video: buf, caption }, opts);
  if (mime.startsWith("audio/")) return sock.sendMessage(jid, { audio: buf, mimetype: mime, ptt: false }, opts);
  return sock.sendMessage(jid, { document: buf, mimetype: mime || "application/octet-stream", fileName: media.fileName || "file", caption }, opts);
}

async function applyActions({ sock, jid, m, bot, s }, res) {
  if (res.error) {
    bot.log?.(`Script "${s.trigger}": ${res.error}`, "warn");
    await sock.sendMessage(jid, { text: `⚠️ Script "${s.trigger}" gagal: ${res.error}` }, { quoted: m }).catch(() => {});
  }
  for (const a of res.actions || []) {
    const text = String(a.text || "").slice(0, 4000);
    try {
      if (a.media && (a.type === "reply" || a.type === "send")) { await sendMediaAction(sock, jid, m, a, a.type === "reply"); continue; }
      if (a.type === "reply" && text) await sock.sendMessage(jid, { text }, { quoted: m });
      else if (a.type === "send" && text) await sock.sendMessage(jid, { text });
      else if (a.type === "react" && text) await sock.sendMessage(jid, { react: { text, key: m.key } });
    } catch (e) { bot.log?.(`Script "${s.trigger}": gagal kirim: ${e.message}`, "warn"); }
  }
}

// Cek batasan (axes). Mengembalikan teks penolakan atau null kalau lolos.
async function checkAxes(s, c) {
  const ax = s.axes || {};
  if (ax.group && !c.isGroup) return "Perintah ini hanya bisa dipakai di dalam grup.";
  if (ax.private && c.isGroup) return "Perintah ini hanya bisa dipakai di chat pribadi.";
  if (ax.owner && !c.isOwner) return "Perintah ini khusus owner bot.";
  if (ax.premium && !(c.isOwner || c.premium || (c.isGroup && c.deps.ownerextra.isPremGroup(c.uid, c.jid)))) return "FITUR INI KHUSUS PREMIUM. Hubungi owner bot untuk upgrade ke premium.";
  if ((ax.adminGroup || ax.botAdmin) && c.isGroup) {
    const g = await c.deps.groupInfo(c.sock, c.jid, false).catch(() => null);
    if (ax.adminGroup && !c.isOwner && g && !g.admins.has(c.sender)) return "Perintah ini khusus admin grup.";
    if (ax.botAdmin && g && !g.admins.has(c.botPhone)) return "Jadikan bot admin grup dulu untuk memakai perintah ini.";
  } else if (ax.adminGroup && !c.isGroup && !c.isOwner) return "Perintah ini hanya bisa dipakai di dalam grup.";
  if (ax.sewa && c.isGroup && !c.isOwner && c.deps.GROUP_SEWA_ENFORCED && c.settings.sewaRequired !== false && !c.deps.sewa.isActive(c.uid, c.jid)) return "Grup ini belum menyewa bot.";
  return null;
}

function ctxFor(c, extra) {
  return Object.assign({
    sender: c.sender, pushName: c.m.pushName || "", isGroup: c.isGroup, groupId: c.isGroup ? c.jid : null,
    isOwner: !!c.isOwner, isPremium: !!(c.isOwner || c.premium), botName: c.settings.botName || "",
    prefix: c.prefix || "", text: "", args: [], command: "",
    mediaType: mediaTypeOf(c.m && c.m.message), quotedMediaType: mediaTypeOf(quotedSource(c)?.message),
    mess: MESS_TEMPLATES, config: configSnapshot(c),
    groupSewa: !!(c.isGroup && c.deps && c.deps.sewa && c.deps.sewa.isActive(c.uid, c.jid)),
  }, extra);
}

// Dipanggil handler untuk kata pertama pesan yang bukan command bawaan. Mengembalikan true bila ditangani.
async function tryCommand(c) {
  if (!isNitroUser(c.uid, c.platform || "whatsapp")) return false;
  const word = c.word;
  const s = load(c.uid).find((x) => runnable(x) && (x.trigger === word || (x.aliases || []).includes(word)));
  if (!s || !c.sock) return false;
  const reply = (text) => c.sock.sendMessage(c.jid, { text }, { quoted: c.m });
  if (c.deps.isMuted?.(c.uid, c.jid) && c.isGroup) return true;

  if (c.args[0] && /^(--help|-h)$/i.test(c.args[0])) {
    await reply(`*${s.title}*\n${s.desc || ""}\n\n${s.helper || "Tidak ada contoh penggunaan."}`.trim());
    return true;
  }
  const deny = await checkAxes(s, c);
  if (deny) { await reply(deny); return true; }

  const key = `${c.uid}|${s.id}|${c.sender}`, now = Date.now();
  const cd = (s.cooldown || 0) * 1000, last = lastCmd.get(key) || 0;
  if (cd && now - last < cd) { await reply(`Tunggu ${Math.ceil((cd - (now - last)) / 1000)} detik lagi sebelum memakai perintah ini.`); return true; }

  if (!c.isOwner && (s.limit || s.level)) {
    const r = c.deps.E.consume(c.uid, c.sender, { limitCost: s.limit || 0, levelReq: s.level || 0 }, c.settings);
    if (!r.ok) { await reply(r.reason === "level" ? `Level kamu belum cukup. Dibutuhkan level ${r.need}.` : "Limit harianmu tidak cukup untuk perintah ini."); return true; }
  }
  lastCmd.set(key, now);
  if (lastCmd.size > 5000) lastCmd.delete(lastCmd.keys().next().value);
  c.deps.logic?.hit(c.uid, "dijalankan", { cmd: "script:" + s.trigger, sender: c.sender, group: c.isGroup });
  c.deps.U.appendStat(c.uid, { t: now, cmd: "script:" + s.trigger, cat: s.cat || "script", user: c.sender, group: c.isGroup });
  c.bot.log?.(`Script "${s.trigger}" dijalankan oleh ${c.sender}.`);

  const res = await exec(c.uid, s.code, ctxFor(c, { text: c.body.split(/\s+/).slice(1).join(" "), args: c.args, command: word }), { c, s });
  await applyActions({ sock: c.sock, jid: c.jid, m: c.m, bot: c.bot, s }, res);
  return true;
}

// Dipanggil handler untuk setiap pesan teks. Tidak menunggu hasil (fire-and-forget oleh pemanggil).
// Mengembalikan { handled: true } bila salah satu script memanggil bot.handled() untuk pesan ini.
async function runEvents(c) {
  const out = { handled: false };
  if (!isNitroUser(c.uid, c.platform || "whatsapp")) return out;
  const list = load(c.uid).filter((x) => runnable(x) && (x.event || "").trim());
  if (!list.length) return out;
  for (const s of list) {
    const key = `${c.uid}|${s.id}|${c.sender}`, now = Date.now();
    if (now - (lastEvent.get(key) || 0) < EVENT_GAP) continue;
    if (await checkAxes(s, c)) continue;
    lastEvent.set(key, now);
    if (lastEvent.size > 5000) lastEvent.delete(lastEvent.keys().next().value);
    const res = await exec(c.uid, s.event, ctxFor(c, { text: c.text, args: c.text.split(/\s+/).filter(Boolean), command: "", isEvent: true }), { c, s });
    if (res.error) c.bot.log?.(`Event script "${s.trigger}": ${res.error}`, "warn");
    else await applyActions({ sock: c.sock, jid: c.jid, m: c.m, bot: c.bot, s }, { actions: res.actions });
    if (res.handled) { out.handled = true; break; }
  }
  return out;
}

const hasEvents = (uid) => load(uid).some((x) => runnable(x) && (x.event || "").trim());


// ---------- Galeri publik: script yang disetujui dan ditandai publik ----------
const verifiedScript = (s) => s.vis === "publik" && s.status === "disetujui" && s.approvedHash === hashOf(s);
const likesOf = (s) => Array.isArray(s.likes) ? s.likes : [];
function ownerName(uid) {
  const u = auth.findUserById(uid);
  return String(u?.name || "").trim() || "Pengguna";
}
function avatarUrl(uid) {
  const u = auth.findUserById(uid);
  return u && u.avatarExt ? `/avatars/${uid}.${u.avatarExt}?v=${u.avatarVer || 0}` : "";
}
function galleryItems(viewerId) {
  const out = [];
  for (const uid of allUids()) {
    for (const s of load(uid)) {
      if (!verifiedScript(s)) continue;
      out.push({
        id: s.id, uid, title: s.title, trigger: s.trigger, cat: s.cat || "", desc: s.desc || "",
        date: s.date, owner: ownerName(uid), verified: true,
        likes: likesOf(s).length, likedByMe: likesOf(s).includes(viewerId),
        views: s.views || 0, forks: s.forks || 0, mine: uid === viewerId,
      });
    }
  }
  return out;
}
function findGallery(uid, id) {
  if (!safeUid(uid)) return null;
  const list = load(uid);
  const s = list.find((x) => x.id === id);
  return s && verifiedScript(s) ? { list, s } : null;
}

function galleryRouter() {
  const r = express.Router();
  r.use(auth.requireAuth);

  r.get("/", (req, res) => {
    const q = String(req.query.q || "").trim().toLowerCase();
    const cat = String(req.query.cat || "");
    const sort = String(req.query.sort || "terbaru");
    let items = galleryItems(req.userId);
    if (q) items = items.filter((x) => [x.title, x.trigger, x.cat, x.desc, x.owner].join(" ").toLowerCase().includes(q));
    if (cat) items = items.filter((x) => x.cat === cat);
    const cmp = {
      terfavorit: (a, b) => b.likes - a.likes,
      terbanyak: (a, b) => b.views - a.views,
      terbaru: (a, b) => String(b.date).localeCompare(String(a.date)),
    }[sort] || ((a, b) => String(b.date).localeCompare(String(a.date)));
    items.sort(cmp);
    const cats = [...new Set(galleryItems(req.userId).map((x) => x.cat).filter(Boolean))].sort();
    res.json({ scripts: items.slice(0, 200), total: items.length, cats });
  });

  // Peringkat kontributor: love x3 + fork x5 + views x1 (dihitung dari semua script publik terverifikasi).
  r.get("/top", (_req, res) => {
    const byOwner = new Map();
    for (const it of galleryItems("")) {
      const o = byOwner.get(it.uid) || { uid: it.uid, name: it.owner, points: 0, scripts: 0, likes: 0, views: 0, forks: 0 };
      o.points += it.likes * 3 + it.forks * 5 + it.views;
      o.scripts += 1; o.likes += it.likes; o.views += it.views; o.forks += it.forks;
      byOwner.set(it.uid, o);
    }
    const top = [...byOwner.values()].sort((a, b) => b.points - a.points).slice(0, 10)
      .map((c) => ({ ...c, avatar: avatarUrl(c.uid) }));
    res.json({ contributors: top });
  });

  r.get("/:uid/:id", (req, res) => {
    const f = findGallery(req.params.uid, req.params.id);
    if (!f) return res.status(404).json({ error: "Script tidak ditemukan di galeri." });
    const s = f.s;
    res.json({ script: { id: s.id, uid: req.params.uid, title: s.title, trigger: s.trigger, cat: s.cat || "", desc: s.desc || "", helper: s.helper || "", code: s.code, date: s.date, created: s.created || s.date, owner: ownerName(req.params.uid), likes: likesOf(s).length, likedByMe: likesOf(s).includes(req.userId), views: s.views || 0, forks: s.forks || 0, mine: req.params.uid === req.userId } });
  });

  r.post("/:uid/:id/like", (req, res) => {
    const f = findGallery(req.params.uid, req.params.id);
    if (!f) return res.status(404).json({ error: "Script tidak ditemukan di galeri." });
    const cur = likesOf(f.s);
    f.s.likes = cur.includes(req.userId) ? cur.filter((x) => x !== req.userId) : [...cur, req.userId];
    save(req.params.uid, f.list);
    res.json({ likes: f.s.likes.length, likedByMe: f.s.likes.includes(req.userId) });
  });

  r.post("/:uid/:id/view", (req, res) => {
    const f = findGallery(req.params.uid, req.params.id);
    if (!f) return res.status(404).json({ error: "Script tidak ditemukan di galeri." });
    if (req.params.uid !== req.userId) { f.s.views = (f.s.views || 0) + 1; save(req.params.uid, f.list); }
    res.json({ views: f.s.views || 0 });
  });

  // Pakai script: salin sebagai template ke daftar script sendiri (privat, nonaktif, siap diedit).
  r.post("/:uid/:id/fork", requireNitro, (req, res) => {
    const f = findGallery(req.params.uid, req.params.id);
    if (!f) return res.status(404).json({ error: "Script tidak ditemukan di galeri." });
    if (req.params.uid === req.userId) return res.status(400).json({ error: "Ini script kamu sendiri." });
    const mine = load(req.userId);
    if (mine.length >= MAX_SCRIPTS) return res.status(400).json({ error: `Maksimal ${MAX_SCRIPTS} script.` });
    const src = f.s;
    const data = { title: src.title, trigger: src.trigger, cat: src.cat || "", vis: "privat", aliases: src.aliases || [], code: src.code, event: src.event || "", axes: src.axes || {}, cooldown: src.cooldown || 0, limit: src.limit || 0, level: src.level || 0, desc: src.desc || "", helper: src.helper || "" };
    // Jadi template: perintah (trigger) yang bentrok dengan script atau command lain DITOLAK.
    // Alias yang bentrok tidak menolak fork, alias dikosongkan saja supaya salinan tetap bisa dibuat.
    let note = "";
    const bare = clean({ ...data, aliases: [] }, req.userId, null);
    if (bare.error) return res.status(400).json({ error: bare.error.includes("sudah dipakai") ? `Perintah "${data.trigger}" sudah dipakai. Ubah atau hapus script/command yang memakainya dulu.` : bare.error });
    let v = data.aliases.length ? clean(data, req.userId, null) : bare;
    if (v.error) { v = bare; note = "Alias dikosongkan karena bentrok dengan perintah lain."; }
    const copy = { id: newId(), ...v.data, active: false, date: today(), created: today(), forkSrc: { uid: req.params.uid, id: src.id, trigger: src.trigger, sig: codeSig(src) }, ...approvalFor(v.data) };
    save(req.userId, [copy, ...mine]);
    src.forks = (src.forks || 0) + 1;
    save(req.params.uid, f.list);
    res.json({ script: publicView(copy), note });
  });
  return r;
}

module.exports = { userRouter, galleryRouter, adminRoutes, tryCommand, runEvents, hasEvents, exec, sandboxReady, hashOf };
