// Inti command lintas platform (Telegram + Discord). Adapter platform hanya mengubah pesan ke bentuk seragam:
//   msg = { platform, client, chatId, isGroup, messageId, senderId, senderName, text, replyTo, mentions, reply(), say(), remove() }
// Ekonomi (balance, level, XP) memakai economy.js yang sama dengan bot WhatsApp, dengan kunci "tg:<id>" / "dc:<id>".
const U = require("../userdata");
const E = require("../economy");
const S = require("./store");
const extraplatform = require("./extraplatform");

const PREFIX_KEY = { telegram: "tg", discord: "dc" };
const keyOf = (msg) => `${PREFIX_KEY[msg.platform]}:${msg.senderId}`;
const rp = (n) => "Rp" + Number(n || 0).toLocaleString("id-ID");
const num = (n) => Number(n || 0).toLocaleString("id-ID");
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const startedAt = Date.now();

// ---------- Akses paket ----------
const accessCache = new Map();
// Tiap platform punya paket sendiri: paket Telegram tidak membuka bot Discord, dan sebaliknya.
function planActive(uid, platform) {
  const key = `${uid}:${platform}`;
  const c = accessCache.get(key);
  if (c && Date.now() - c.at < 60000) return c.v;
  let v = false;
  try {
    const auth = require("../auth");
    const mod = require("../moderation");
    const user = auth.findUserById(uid);
    v = !!user && auth.getAccess(user, platform).active && !mod.getUserBan(uid);
  } catch (_) { v = false; }
  accessCache.set(key, { at: Date.now(), v });
  return v;
}
// Buang cache saat paket berubah (dipanggil setelah pembayaran disetujui atau admin mengubah masa aktif).
function resetAccess(uid) { for (const k of [...accessCache.keys()]) if (k.startsWith(uid + ":")) accessCache.delete(k); }

// Pengaturan bot per platform (halaman Config Telegram/Discord). Kalau belum disimpan, pakai pengaturan WhatsApp.
function settingsFor(uid, platform) {
  const base = U.getSettings(uid);
  const own = S.load(uid)[platform]?.settings;
  return own ? { ...base, ...own } : base;
}

// ---------- Utilitas ----------
const isOwner = (uid, msg) => (S.load(uid)[msg.platform].owners || []).includes(String(msg.senderId));

async function sendLong(msg, text) {
  const max = msg.client.maxLen || 1900;
  const parts = [];
  let rest = String(text);
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  parts.push(rest);
  for (let i = 0; i < parts.length; i++) await (i === 0 ? msg.reply(parts[i]) : msg.say(parts[i]));
}

// Prefix mengikuti pengaturan Config bot (prefixMode: multi | single | none).
// Di Telegram/Discord, awalan "/" juga selalu dikenali agar slash-style command tetap berjalan lancar.
function parseCommand(text, settings, platform) {
  const t = String(text || "").trim();
  if (!t) return null;
  const chars = settings.prefixChars || "!#$./?";
  let body;
  if (settings.prefixMode === "none") body = t;
  else if (chars.includes(t[0]) || ((platform === "telegram" || platform === "discord") && t[0] === "/")) body = t.slice(1).trim();
  else return null;
  if (!body) return null;
  const parts = body.split(/\s+/);
  let word = parts[0].toLowerCase();
  word = word.replace(/@\w+$/, ""); // "/menu@NamaBot" di Telegram
  return { word, args: parts.slice(1), rest: body.slice(parts[0].length).trim() };
}

const looksId = (s) => /^\d{5,22}$/.test(String(s || ""));
const cleanId = (s) => String(s || "").replace(/[<@!>]/g, "");
// Cari target: reply > mention > ID di argumen (token angka terpanjang, minimal 5 digit).
// "argIndex" menunjukkan token argumen yang dipakai sebagai ID supaya tidak dibaca sebagai jumlah.
function targetOf(msg, args) {
  if (msg.replyTo && !msg.replyTo.isBot) return { id: msg.replyTo.userId, name: msg.replyTo.name, argIndex: -1 };
  if (msg.mentions && msg.mentions[0]) return { id: msg.mentions[0].userId, name: msg.mentions[0].name, argIndex: -1 };
  let best = -1;
  (args || []).forEach((x, i) => { const d = cleanId(x); if (looksId(d) && (best < 0 || d.length > cleanId(args[best]).length)) best = i; });
  if (best >= 0) { const d = cleanId(args[best]); return { id: d, name: d, argIndex: best }; }
  return null;
}
const argsWithoutTarget = (args, t) => args.filter((_, i) => i !== (t ? t.argIndex : -1));
// Mention Discord memakai <@id>; buang dari argumen supaya tidak dibaca sebagai jumlah.
const isMentionTok = (x) => /^<@!?\d+>$/.test(x);

// Kalkulator aman (tanpa eval): + - * / % ^ dan tanda kurung.
function calc(expr) {
  if (!/^[0-9+\-*/%^().,\s]+$/.test(expr)) throw new Error("bad");
  const s = expr.replace(/,/g, ".").replace(/\s+/g, "");
  let i = 0;
  const peek = () => s[i];
  function number() {
    const m = /^\d*\.?\d+/.exec(s.slice(i));
    if (!m) throw new Error("bad");
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function atom() {
    if (peek() === "(") { i++; const v = add(); if (peek() !== ")") throw new Error("bad"); i++; return v; }
    if (peek() === "-") { i++; return -atom(); }
    if (peek() === "+") { i++; return atom(); }
    return number();
  }
  function pow() { let b = atom(); if (peek() === "^") { i++; b = Math.pow(b, pow()); } return b; }
  function mul() {
    let v = pow();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = s[i++]; const r = pow();
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  }
  function add() {
    let v = mul();
    while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = mul(); v = op === "+" ? v + r : v - r; }
    return v;
  }
  const out = add();
  if (i !== s.length || !Number.isFinite(out)) throw new Error("bad");
  return out;
}

// Gagal karena bot bukan admin / izin kurang.
const permHint = "Bot perlu dijadikan admin dengan izin hapus pesan dan blokir anggota.";

// ---------- Definisi command ----------
// scope: all (siapa saja), group (hanya grup), admin (admin grup/owner, hanya grup), owner (owner bot)
const CMDS = {};
const def = (names, cat, scope, desc, run) => {
  const list = [].concat(names);
  const c = { name: list[0], aliases: list.slice(1), cat, scope, desc, run };
  CMDS[list[0]] = c;
};

// --- Umum ---
// Menu Telegram/Discord: pakai template dari editor (plain text), variable diganti, command nonaktif disembunyikan.
const MENU_CMD_LINE = /^(?:\|➤|-)\s*\{prefix\}(\S+)\s*$/;
function renderPlatformMenu(c) {
  const tpl = U.getMenu(c.uid, c.msg.platform).text;
  const state = {};
  for (const x of U.getCommands(c.uid, c.msg.platform)) for (const n of [x.name, ...(x.aliases || [])]) state[String(n).toLowerCase()] = x;
  const off = (n) => { const st = state[n.toLowerCase()]; return !!st && (!st.active || st.maintenance); };
  const lines = tpl.split("\n").filter((l) => { const m = l.match(MENU_CMD_LINE); return !(m && off(m[1])); });
  const now = new Date(), TZ = { timeZone: "Asia/Jakarta" };
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, ...TZ }).format(now));
  const ucapan = h < 4 ? "selamat malam" : h < 11 ? "selamat pagi" : h < 15 ? "selamat siang" : h < 18 ? "selamat sore" : "selamat malam";
  const v = E.view(c.uid, c.key, c.settings);
  const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, ...TZ }).format(now);
  const vars = {
    namebot: c.settings.botName || "Aya Bot", pushname: c.msg.senderName, prefix: c.prefix, ucapan, server: "ayasoft.my.id",
    status: c.owner ? "Owner" : v.premium ? "Premium" : "Free",
    limit: c.owner ? "Unlimited" : v.limit, balance: rp(v.balance), level: v.level,
    hari: new Intl.DateTimeFormat("id-ID", { weekday: "long", ...TZ }).format(now),
    tanggal: new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", ...TZ }).format(now),
    time, wib: time, runtime: fmtDur(Date.now() - startedAt),
  };
  return lines.join("\n").replace(/\{([^{}\n]+)\}/g, (all, n) => (n in vars ? String(vars[n]) : all)).trim();
}
def(["menu", "help"], "Umum", "all", "Daftar command", async (c) => {
  if (c.msg.platform === "telegram" || c.msg.platform === "discord") return c.say(renderPlatformMenu(c));
  const p = c.prefix;
  const cats = {};
  // Hanya tampilkan command yang aktif (dan tidak maintenance) untuk bot pemilik menu ini.
  const state = Object.fromEntries(U.getCommands(c.uid, c.msg.platform).map((x) => [x.name, x]));
  for (const x of Object.values(CMDS)) {
    if (x.scope === "owner" && !c.owner) continue;
    const st = state[x.name];
    if (st && (!st.active || st.maintenance)) continue;
    (cats[x.cat] ||= []).push(x);
  }
  let out = `*${c.settings.botName || "Aya Bot"}*\nHalo ${c.msg.senderName}! Berikut command yang tersedia.\n`;
  for (const [cat, list] of Object.entries(cats)) {
    out += `\n── ${cat} ──\n` + list.map((x) => `${p}${x.name}${x.scope === "admin" ? " (admin)" : x.scope === "owner" ? " (owner)" : ""} — ${x.desc}`).join("\n") + "\n";
  }
  return c.say(out.trim());
});
def("ping", "Umum", "all", "Cek bot hidup", async (c) => {
  const t0 = Date.now();
  await c.say(`Pong! ${Date.now() - t0} ms\nAktif: ${fmtDur(Date.now() - startedAt)}`);
});
def("id", "Umum", "all", "Lihat ID kamu dan chat ini", async (c) =>
  c.say(`ID kamu: ${c.msg.senderId}\nID chat: ${c.msg.chatId}\nPlatform: ${c.msg.platform}`));
def("info", "Umum", "all", "Info bot, prefix, dan kategori command", async (c) => {
  const PLAT = { telegram: "Telegram", discord: "Discord" }[c.msg.platform] || "WhatsApp";
  const prefixText = c.settings.prefixMode === "none" ? "tanpa prefix" : `prefix ${c.settings.prefixChars || "!"}`;
  const active = new Map(U.getCommands(c.uid, c.msg.platform).map((x) => [x.name, x]));
  const cats = [...new Set(
    Object.values(CMDS)
      .filter((x) => x.scope !== "owner" || c.owner)
      .filter((x) => { const st = active.get(x.name); return !st || (st.active && !st.maintenance); })
      .map((x) => x.cat)
  )];
  const menuHint = c.prefix ? `${c.prefix}menu` : "menu";
  return c.say(`*${c.settings.botName || "Aya Bot"}*\nPlatform: ${PLAT}\nPrefix: ${prefixText}\n\nKategori command:\n${cats.map((k) => `• ${k}`).join("\n")}\n\nKetik ${menuHint} untuk daftar lengkap.`);
});
// --- Random (fitur umum Telegram/Discord) ---
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const KATA_BIJAK = [
  "Hari ini kerja keras, besok hasilnya.",
  "Sabar itu bukan diam, tapi tetap melangkah.",
  "Ilmu yang dibagi tidak akan berkurang.",
  "Yang tenang sering lebih kuat dari yang ribut.",
  "Jangan menunggu sempurna untuk mulai."
];
const PANTUN = [
  "Buah mangga buah rambutan,\nDimakan enak di waktu pagi.\nKalau kamu suka sama saya,\nJangan lupa bilang pagi-pagi.",
  "Pergi ke pasar membeli ikan,\nIkannya segar dibawa pulang.\nBelajar rajin supaya pintar,\nBiar hidup tidak kebingungan.",
  "Naik sepeda ke kota Bandung,\nJalannya lurus berbatu-batu.\nJangan pernah cepat menyerah,\nTetap semangat, kamu pasti tahu."
];
const JAWAB_APAKAH = ["Ya", "Tidak", "Mungkin", "Bisa jadi", "Tentu saja", "Jangan harap", "Coba tanya lagi nanti"];
const JAWAB_KAPAN = ["Hari ini", "Besok", "Minggu depan", "Bulan depan", "Tahun depan", "Entah kapan", "Sebentar lagi"];

def("apakah", "Random", "all", "Jawaban ya atau tidak, contoh: apakah besok hujan", async (c) => {
  if (!c.rest) return c.say("Tulis pertanyaannya. Contoh: apakah besok hujan");
  return c.say(`❓ ${c.rest}\n👉 ${pick(JAWAB_APAKAH)}`);
});
def("kapankah", "Random", "all", "Jawaban waktu acak, contoh: kapankah aku kaya", async (c) => {
  if (!c.rest) return c.say("Tulis pertanyaannya. Contoh: kapankah aku kaya");
  return c.say(`⏳ ${c.rest}\n👉 ${pick(JAWAB_KAPAN)}`);
});
def("rate", "Random", "all", "Nilai acak 0-100, contoh: rate ganteng", async (c) => {
  if (!c.rest) return c.say("Tulis yang mau dinilai. Contoh: rate ganteng");
  const n = Math.floor(Math.random() * 101);
  return c.say(`⭐ Rate ${c.rest}: ${n}%`);
});
def("katabijak", "Random", "all", "Kata bijak acak", async (c) => c.say(`💬 ${pick(KATA_BIJAK)}`));
def("pantun", "Random", "all", "Pantun acak", async (c) => c.say(`📜 ${pick(PANTUN)}`));
def("randomnumber", "Random", "all", "Angka acak, contoh: randomnumber 1 10", async (c) => {
  let a = parseInt(c.args[0], 10), b = parseInt(c.args[1], 10);
  if (!Number.isFinite(a) || !Number.isFinite(b)) { a = 1; b = 100; }
  if (a > b) [a, b] = [b, a];
  if (b - a > 1e9) return c.say("Rentang terlalu besar.");
  return c.say(`🎲 Angka acak (${a}-${b}): ${rand(a, b)}`);
});

def("profile", "Umum", "all", "Profil, level, dan balance", async (c) => {
  E.update(c.uid, c.key, (u) => { u.pname = c.msg.senderName; });
  const v = E.view(c.uid, c.key, c.settings);
  return c.say(`*Profil ${c.msg.senderName}*\nStatus: ${c.owner ? "Owner" : v.premium ? "Premium" : "Free"}\nLevel: ${v.level} (${v.tier})\nXP: ${num(v.xp)}/${num(v.maxXp)}\nBalance: ${rp(v.balance)}`);
});
def(["calc", "calculator"], "Umum", "all", "Kalkulator, contoh: calc 2*(3+4)", async (c) => {
  if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} 12*(3+4)`);
  try { return c.say(`${c.rest} = ${+calc(c.rest).toFixed(10)}`); } catch (_) { return c.say("Ekspresi tidak valid. Pakai angka dan + - * / % ^ ( )."); }
});
def(["pilih", "choose"], "Umum", "all", "Pilih acak, contoh: pilih nasi|mie|roti", async (c) => {
  const opts = c.rest.split(/[|,]/).map((x) => x.trim()).filter(Boolean);
  if (opts.length < 2) return c.say(`Contoh: ${c.prefix}${c.name} nasi|mie|roti`);
  return c.say(`Aku pilih: *${opts[rand(0, opts.length - 1)]}*`);
});
def("dice", "Umum", "all", "Lempar dadu", async (c) => c.say(`🎲 Hasil dadu: *${rand(1, 6)}*`));

// --- Ekonomi ---
def(["balance", "saldo", "bal"], "Ekonomi", "all", "Cek balance", async (c) => {
  E.update(c.uid, c.key, (u) => { u.pname = c.msg.senderName; });
  const v = E.view(c.uid, c.key, c.settings);
  return c.say(`Balance kamu: *${rp(v.balance)}*\nLevel ${v.level} (${v.tier}), XP ${num(v.xp)}/${num(v.maxXp)}`);
});
def("daily", "Ekonomi", "all", "Hadiah harian (reset 05.05 WIB)", async (c) => {
  const today = E.resetDay();
  const premium = E.isPremium(c.uid, c.key);
  let res;
  E.update(c.uid, c.key, (u) => {
    u.pname = c.msg.senderName;
    if (u.dailyDay === today) { res = { ok: false }; return; }
    const base = rand(500, 1000);
    const reward = premium ? base * 2 : base;
    u.balance += reward; u.dailyDay = today; E.grantXp(u, 100);
    res = { ok: true, reward, balance: u.balance };
  });
  if (!res.ok) return c.say("Kamu sudah mengambil hadiah harian. Coba lagi setelah reset pukul 05.05 WIB.");
  return c.say(`Hadiah harian: *+${rp(res.reward)}*${premium ? " (bonus premium x2)" : ""}\n+100 XP\nBalance kamu: ${rp(res.balance)}`);
});
def(["transfer", "tf"], "Ekonomi", "all", "Kirim balance, contoh: transfer @user 500", async (c) => {
  const t = targetOf(c.msg, c.args);
  const amountArg = t ? argsWithoutTarget(c.args, t).filter((x) => !isMentionTok(x)).find((x) => /^\d+$/.test(x)) : null;
  if (!t || !amountArg) return c.say(`Reply atau mention penerima (atau tulis ID), lalu jumlahnya.\nContoh: ${c.prefix}transfer @user 500`);
  const amount = parseInt(amountArg, 10);
  const targetKey = `${PREFIX_KEY[c.msg.platform]}:${t.id}`;
  if (targetKey === c.key) return c.say("Tidak bisa transfer ke diri sendiri.");
  if (!(amount >= 1)) return c.say("Jumlah harus lebih dari 0.");
  const rate = Number.isFinite(Number(c.settings.transferTax)) ? Math.min(100, Math.max(0, Number(c.settings.transferTax))) : 5;
  const tax = Math.floor(amount * rate / 100);
  const received = amount - tax;
  let res;
  E.update(c.uid, c.key, (u) => {
    if (u.balance < amount) { res = { ok: false, balance: u.balance }; return; }
    u.balance -= amount; res = { ok: true, balance: u.balance };
  });
  if (!res.ok) return c.say(`Balance tidak cukup. Balance kamu ${rp(res.balance)}.`);
  E.update(c.uid, targetKey, (u) => { u.balance += received; u.pname = u.pname || t.name; });
  return c.say(`Transfer ke ${t.name} berhasil.\nDipotong: ${rp(amount)}\nPajak ${rate}%: ${rp(tax)}\nDiterima: ${rp(received)}\nBalance kamu: ${rp(res.balance)}`);
});
def(["leaderboard", "lb", "top"], "Ekonomi", "all", "10 balance tertinggi di platform ini", async (c) => {
  const pre = PREFIX_KEY[c.msg.platform] + ":";
  const rows = E.listAll(c.uid, c.settings).filter((u) => u.phone.startsWith(pre))
    .map((u) => ({ ...u, name: E.getUser(c.uid, u.phone).pname || u.phone.slice(pre.length) }))
    .sort((a, b) => b.balance - a.balance).slice(0, 10);
  if (!rows.length) return c.say("Belum ada data.");
  return c.say("*Leaderboard Balance*\n" + rows.map((r, i) => `${i + 1}. ${r.name} — ${rp(r.balance)} (Lv ${r.level})`).join("\n"));
});

// --- Game ---
const MAX_BET = 100000;
const gameCd = new Map();
function gameGate(c) {
  const k = `${c.key}`;
  if (CD_MS && Date.now() - (gameCd.get(k) || 0) < 4000) { c.say("Tunggu beberapa detik sebelum main lagi."); return false; }
  gameCd.set(k, Date.now());
  return true;
}
function parseBet(c, arg) {
  const bal = E.getUser(c.uid, c.key).balance;
  let bet = String(arg || "").toLowerCase() === "all" ? Math.min(bal, MAX_BET) : parseInt(arg, 10);
  if (!(bet >= 10)) { c.say(`Taruhan minimal ${rp(10)}. Contoh: ${c.prefix}${c.name} 100`); return null; }
  if (bet > MAX_BET) { c.say(`Taruhan maksimal ${rp(MAX_BET)}.`); return null; }
  if (bet > bal) { c.say(`Balance tidak cukup. Balance kamu ${rp(bal)}.`); return null; }
  return bet;
}
def(["slot", "slots"], "Game", "all", "Mesin slot, contoh: slot 100", async (c) => {
  if (!gameGate(c)) return;
  const bet = parseBet(c, c.args[0]); if (bet === null) return;
  const sym = ["🍒", "🍋", "🔔", "⭐", "💎", "7️⃣"];
  const r = [sym[rand(0, 5)], sym[rand(0, 5)], sym[rand(0, 5)]];
  let mult = 0;
  if (r[0] === r[1] && r[1] === r[2]) mult = r[0] === "7️⃣" ? 15 : 8;
  else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) mult = 1.2;
  const win = Math.floor(bet * mult);
  let bal;
  E.update(c.uid, c.key, (u) => { u.balance = u.balance - bet + win; bal = u.balance; E.grantXp(u, 5); });
  return c.say(`[ ${r.join(" | ")} ]\n${win > bet ? `Menang! *+${rp(win - bet)}*` : win > 0 ? `Dua sama, dapat ${rp(win)} (${win - bet >= 0 ? "+" : ""}${rp(win - bet)})` : `Kalah *-${rp(bet)}*`}\nBalance: ${rp(bal)}`);
});
def(["coinflip", "cf"], "Game", "all", "Tebak koin, contoh: cf 100 h (h=head, t=tail)", async (c) => {
  if (!gameGate(c)) return;
  const bet = parseBet(c, c.args[0]); if (bet === null) return;
  const pick = String(c.args[1] || "").toLowerCase()[0];
  if (!["h", "t"].includes(pick)) return c.say(`Pilih sisi: ${c.prefix}cf ${bet} h (head) atau t (tail).`);
  const side = Math.random() < 0.5 ? "h" : "t";
  const win = side === pick;
  let bal;
  E.update(c.uid, c.key, (u) => { u.balance += win ? Math.floor(bet * 0.9) : -bet; bal = u.balance; E.grantXp(u, 5); });
  return c.say(`Koin jatuh: *${side === "h" ? "Head" : "Tail"}*\n${win ? `Menang *+${rp(Math.floor(bet * 0.9))}*` : `Kalah *-${rp(bet)}*`}\nBalance: ${rp(bal)}`);
});

// --- Moderasi grup ---
const WARN_LIMIT = 3;
async function addWarn(c, userId, name, reason) {
  const chat = S.chat(c.uid, c.msg.chatId);
  chat.warns[userId] = (chat.warns[userId] || 0) + 1;
  const n = chat.warns[userId];
  S.save(c.uid);
  if (n >= WARN_LIMIT) {
    chat.warns[userId] = 0; S.save(c.uid);
    try {
      await c.msg.client.kick(c.msg.chatId, userId);
      return c.say(`${name} dikeluarkan setelah ${WARN_LIMIT} peringatan (${reason}).`);
    } catch (_) { return c.say(`${name} sudah ${WARN_LIMIT} peringatan (${reason}), tapi gagal dikeluarkan. ${permHint}`); }
  }
  return c.say(`⚠️ ${name}: ${reason}. Peringatan ${n}/${WARN_LIMIT}.`);
}
const toggle = (field, label) => async (c) => {
  const v = String(c.args[0] || "").toLowerCase();
  const chat = S.chat(c.uid, c.msg.chatId);
  if (v !== "on" && v !== "off") return c.say(`${label} sekarang: *${chat[field] ? "aktif" : "nonaktif"}*.\nPakai: ${c.prefix}${c.name} on / off`);
  chat[field] = v === "on"; S.save(c.uid);
  return c.say(`${label} ${chat[field] ? "diaktifkan" : "dimatikan"}.`);
};
def("antilink", "Grup", "admin", "Hapus pesan berisi link (on/off)", toggle("antilink", "Anti-link"));
// antispam dihapus sesuai permintaan owner
def("welcome", "Grup", "admin", "Sambutan anggota baru (on/off)", toggle("welcome", "Welcome"));
def("setwelcome", "Grup", "admin", "Atur teks welcome. Variabel: {name} {group}", async (c) => {
  if (!c.rest) return c.say(`Contoh: ${c.prefix}setwelcome Halo {name}, selamat datang di {group}!`);
  S.chat(c.uid, c.msg.chatId).welcomeText = c.rest.slice(0, 500); S.save(c.uid);
  return c.say("Teks welcome disimpan.");
});
def("kick", "Grup", "admin", "Keluarkan anggota (reply/mention/ID)", async (c) => {
  const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply pesan, mention, atau tulis ID anggota.");
  if (t.id === String(c.msg.client.me?.id) || isOwnerId(c, t.id)) return c.say("Tidak bisa mengeluarkan bot atau owner.");
  try { await c.msg.client.kick(c.msg.chatId, t.id); return c.say(`${t.name} dikeluarkan.`); } catch (_) { return c.say(`Gagal mengeluarkan. ${permHint}`); }
});
def("ban", "Grup", "admin", "Blokir anggota (reply/mention/ID)", async (c) => {
  const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply pesan, mention, atau tulis ID anggota.");
  if (t.id === String(c.msg.client.me?.id) || isOwnerId(c, t.id)) return c.say("Tidak bisa memblokir bot atau owner.");
  try { await c.msg.client.ban(c.msg.chatId, t.id); return c.say(`${t.name} diblokir dari grup.`); } catch (_) { return c.say(`Gagal memblokir. ${permHint}`); }
});
def("unban", "Grup", "admin", "Buka blokir (ID)", async (c) => {
  const t = targetOf(c.msg, c.args); if (!t) return c.say("Tulis ID anggota yang akan dibuka blokirnya.");
  try { await c.msg.client.unban(c.msg.chatId, t.id); return c.say(`Blokir ${t.name} dibuka.`); } catch (_) { return c.say(`Gagal membuka blokir. ${permHint}`); }
});
def("warn", "Grup", "admin", "Beri peringatan (3x = keluar)", async (c) => {
  const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply pesan, mention, atau tulis ID anggota.");
  if (t.id === String(c.msg.client.me?.id) || isOwnerId(c, t.id)) return c.say("Tidak bisa memberi peringatan ke bot atau owner.");
  const why = argsWithoutTarget(c.args, t).filter((x) => !isMentionTok(x)).join(" ").slice(0, 100);
  return addWarn(c, t.id, t.name, why ? `peringatan dari admin: ${why}` : "peringatan dari admin");
});
def(["warns", "warnings"], "Grup", "admin", "Lihat jumlah peringatan", async (c) => {
  const t = targetOf(c.msg, c.args) || { id: c.msg.senderId, name: c.msg.senderName };
  return c.say(`${t.name}: ${S.chat(c.uid, c.msg.chatId).warns[t.id] || 0}/${WARN_LIMIT} peringatan.`);
});
def("resetwarn", "Grup", "admin", "Hapus peringatan anggota", async (c) => {
  const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply pesan, mention, atau tulis ID anggota.");
  S.chat(c.uid, c.msg.chatId).warns[t.id] = 0; S.save(c.uid);
  return c.say(`Peringatan ${t.name} direset.`);
});
def(["del", "hapus"], "Grup", "admin", "Hapus pesan yang di-reply", async (c) => {
  if (!c.msg.replyTo) return c.say("Reply pesan yang mau dihapus.");
  try {
    const cl = c.msg.client;
    await cl.deleteMessage(cl.platform === "discord" ? c.msg.channelId : c.msg.chatId, c.msg.replyTo.messageId);
    try { await c.msg.remove(); } catch (_) {}
  } catch (_) { return c.say(`Gagal menghapus. ${permHint}`); }
});
function isOwnerId(c, id) { return (S.load(c.uid)[c.msg.platform].owners || []).includes(String(id)); }

// --- Toko / order ---
const shopOf = (uid) => S.load(uid).shop;
const findProduct = (uid, code) => shopOf(uid).products.find((p) => p.code === String(code || "").toLowerCase());
const stockText = (p) => (p.stock < 0 ? "tersedia" : p.stock === 0 ? "habis" : `stok ${p.stock}`);

def(["katalog", "shop", "produk"], "Toko", "all", "Daftar produk & toko item ekonomi", async (c) => {
  const list = shopOf(c.uid).products;
  let out = "";
  if (list.length) {
    out += "*Katalog Produk*\n" + list.map((p) => `• ${p.code} — ${p.name} — ${rp(p.price)} (${stockText(p)})${p.desc ? `\n  ${p.desc}` : ""}`).join("\n") + `\nPesan: ${c.prefix}order <kode> [jumlah]\n\n`;
  }
  out += `*Toko Item Ekonomi*\nGunakan \`${c.prefix}buy <kode>\`:\n• \`sword\` ⚔️ Sword (Rp1.500)\n• \`shield\` 🛡️ Shield (Rp1.200)\n• \`lucky\` 🍀 Lucky Charm (Rp2.000)\n• \`limitcard\` ⚡ Limit Card (Rp1.000)\n• \`vipbox\` 🎁 Mystery Box (Rp2.500)`;
  return c.say(out.trim());
});
def("order", "Toko", "all", "Pesan produk, contoh: order kode 2", async (c) => {
  const p = findProduct(c.uid, c.args[0]);
  if (!p) return c.say(`Produk tidak ditemukan. Lihat ${c.prefix}katalog.`);
  const qty = Math.max(1, Math.min(100, parseInt(c.args[1] || "1", 10) || 1));
  if (p.stock >= 0 && p.stock < qty) return c.say(`Stok tidak cukup (${stockText(p)}).`);
  const shop = shopOf(c.uid);
  const pending = shop.orders.filter((o) => o.buyerKey === c.key && o.status === "pending").length;
  if (pending >= 5) return c.say("Kamu punya terlalu banyak pesanan yang belum dibayar. Selesaikan atau batalkan dulu.");
  if (p.stock >= 0) p.stock -= qty;
  const o = { id: ++shop.seq, buyerKey: c.key, platform: c.msg.platform, buyerId: c.msg.senderId, buyerName: c.msg.senderName, code: p.code, name: p.name, qty, total: p.price * qty, status: "pending", at: Date.now() };
  shop.orders.push(o);
  if (shop.orders.length > 500) shop.orders.splice(0, shop.orders.length - 500);
  S.save(c.uid);
  await c.say(`*Pesanan #${o.id}*\n${p.name} x${qty}\nTotal: *${rp(o.total)}*\n\n${shop.payInfo || "Hubungi owner untuk info pembayaran."}\n\nSetelah membayar, kirim bukti ke owner. Batalkan dengan ${c.prefix}batal ${o.id}`);
  await notifyOwners(c, `🛒 Pesanan baru #${o.id}\nPembeli: ${o.buyerName} (${o.buyerId})\n${o.name} x${qty} = ${rp(o.total)}\n\nKonfirmasi: ${c.prefix}konfirmasi ${o.id}\nTolak: ${c.prefix}tolak ${o.id}`);
});
def(["pesanan", "orders"], "Toko", "all", "Lihat pesanan kamu (owner: yang pending)", async (c) => {
  const all = shopOf(c.uid).orders;
  const list = c.owner ? all.filter((o) => o.status === "pending").slice(-15) : all.filter((o) => o.buyerKey === c.key).slice(-5);
  if (!list.length) return c.say(c.owner ? "Tidak ada pesanan pending." : "Kamu belum punya pesanan.");
  return c.say(list.map((o) => `#${o.id} ${o.name} x${o.qty} — ${rp(o.total)} — ${o.status}${c.owner ? ` — ${o.buyerName} (${o.buyerId})` : ""}`).join("\n"));
});
def("batal", "Toko", "all", "Batalkan pesanan pending milikmu", async (c) => {
  const o = shopOf(c.uid).orders.find((x) => x.id === parseInt(c.args[0], 10));
  if (!o || (o.buyerKey !== c.key && !c.owner)) return c.say("Pesanan tidak ditemukan.");
  if (o.status !== "pending") return c.say(`Pesanan #${o.id} sudah ${o.status}.`);
  restock(c.uid, o); o.status = "cancelled"; S.save(c.uid);
  return c.say(`Pesanan #${o.id} dibatalkan.`);
});
function restock(uid, o) { const p = findProduct(uid, o.code); if (p && p.stock >= 0) p.stock += o.qty; }
async function notifyOwners(c, text) {
  for (const id of S.load(c.uid)[c.msg.platform].owners || []) {
    try { await c.msg.client.dm(id, text); } catch (_) { /* owner belum pernah chat bot */ }
  }
}
async function dmBuyer(c, o, text) {
  const cl = c.msg.client;
  if (o.platform !== c.msg.platform) return false;
  try { await cl.dm(o.buyerId, text); return true; } catch (_) { return false; }
}
def("konfirmasi", "Toko", "owner", "Konfirmasi pembayaran pesanan", async (c) => {
  const o = shopOf(c.uid).orders.find((x) => x.id === parseInt(c.args[0], 10));
  if (!o) return c.say("Pesanan tidak ditemukan.");
  if (o.status !== "pending") return c.say(`Pesanan #${o.id} sudah ${o.status}.`);
  o.status = "paid"; o.paidAt = Date.now(); S.save(c.uid);
  const p = findProduct(c.uid, o.code);
  const text = `✅ Pembayaran pesanan #${o.id} dikonfirmasi.\n${o.name} x${o.qty}\n${p?.delivery ? `\n${p.delivery}` : "\nOwner akan segera mengirim pesananmu."}`;
  const sent = await dmBuyer(c, o, text);
  return c.say(`Pesanan #${o.id} ditandai lunas.${sent ? " Pembeli sudah dikabari lewat DM." : ` Pembeli belum bisa dikabari lewat DM (belum pernah chat bot). Kabari manual: ${o.buyerName} (${o.buyerId}).`}`);
});
def("tolak", "Toko", "owner", "Tolak pesanan: tolak <id> [alasan]", async (c) => {
  const o = shopOf(c.uid).orders.find((x) => x.id === parseInt(c.args[0], 10));
  if (!o) return c.say("Pesanan tidak ditemukan.");
  if (o.status !== "pending") return c.say(`Pesanan #${o.id} sudah ${o.status}.`);
  restock(c.uid, o); o.status = "rejected"; S.save(c.uid);
  await dmBuyer(c, o, `❌ Pesanan #${o.id} ditolak.${c.args.slice(1).length ? ` Alasan: ${c.args.slice(1).join(" ")}` : ""}`);
  return c.say(`Pesanan #${o.id} ditolak dan stok dikembalikan.`);
});
def("addproduk", "Toko", "owner", "kode|nama|harga|stok|deskripsi (stok -1 = tanpa batas)", async (c) => {
  const [code, name, price, stock, desc] = c.rest.split("|").map((x) => x.trim());
  if (!/^[a-z0-9_-]{1,20}$/i.test(code || "") || !name || !(parseInt(price, 10) >= 0))
    return c.say(`Format: ${c.prefix}addproduk kode|nama|harga|stok|deskripsi\nContoh: ${c.prefix}addproduk vip1|Akun VIP 1 Bulan|25000|10|Akses penuh`);
  const shop = shopOf(c.uid);
  const prev = shop.products.find((p) => p.code === code.toLowerCase());
  const item = { code: code.toLowerCase(), name: name.slice(0, 80), price: parseInt(price, 10), stock: stock === undefined || stock === "" ? -1 : parseInt(stock, 10), desc: (desc || "").slice(0, 200), delivery: prev?.delivery || "" };
  if (Number.isNaN(item.stock)) item.stock = -1;
  if (prev) Object.assign(prev, item); else { if (shop.products.length >= 100) return c.say("Maksimal 100 produk."); shop.products.push(item); }
  S.save(c.uid);
  return c.say(`Produk ${prev ? "diperbarui" : "ditambahkan"}: ${item.code} — ${item.name} — ${rp(item.price)} (${stockText(item)})`);
});
def("delproduk", "Toko", "owner", "Hapus produk: delproduk <kode>", async (c) => {
  const shop = shopOf(c.uid);
  const i = shop.products.findIndex((p) => p.code === String(c.args[0] || "").toLowerCase());
  if (i < 0) return c.say("Produk tidak ditemukan.");
  const [p] = shop.products.splice(i, 1); S.save(c.uid);
  return c.say(`Produk ${p.code} dihapus.`);
});
def("setkirim", "Toko", "owner", "Isi pesan pengiriman produk: setkirim kode|teks", async (c) => {
  const [code, ...rest] = c.rest.split("|");
  const p = findProduct(c.uid, (code || "").trim());
  if (!p || !rest.length) return c.say(`Format: ${c.prefix}setkirim kode|teks yang dikirim ke pembeli saat lunas`);
  p.delivery = rest.join("|").trim().slice(0, 1500); S.save(c.uid);
  return c.say(`Pesan pengiriman ${p.code} disimpan.`);
});
def("setpay", "Toko", "owner", "Atur info pembayaran di pesan order", async (c) => {
  if (!c.rest) return c.say(`Contoh: ${c.prefix}setpay Transfer ke DANA 08xxxx a.n. Nama`);
  shopOf(c.uid).payInfo = c.rest.slice(0, 600); S.save(c.uid);
  return c.say("Info pembayaran disimpan.");
});

// --- Owner ---
def("addsaldo", "Owner", "owner", "Tambah/kurangi balance: addsaldo @user 1000", async (c) => {
  const t = targetOf(c.msg, c.args);
  const amt = t ? parseInt(argsWithoutTarget(c.args, t).filter((x) => !isMentionTok(x)).find((x) => /^-?\d+$/.test(x)) ?? "", 10) : NaN;
  if (!t || Number.isNaN(amt)) return c.say(`Reply/mention/ID penerima lalu jumlah. Contoh: ${c.prefix}addsaldo 123456789 5000`);
  const key = `${PREFIX_KEY[c.msg.platform]}:${t.id}`;
  let bal;
  E.update(c.uid, key, (u) => { u.balance = Math.max(0, u.balance + amt); bal = u.balance; u.pname = u.pname || t.name; });
  return c.say(`Balance ${t.name}: ${rp(bal)} (${amt >= 0 ? "+" : ""}${rp(amt)})`);
});

function fmtDur(ms) {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return `${d ? d + " hari " : ""}${h ? h + " jam " : ""}${m} menit`;
}

// Daftarkan seluruh command tambahan Telegram & Discord
// ---------- REST API Commands (AI, Stalker, Search, Downloader) untuk Discord & Telegram ----------
async function fetchApiJson(url) {
  const r = await fetch(url, { headers: { "user-agent": "AyaSoftMultiBot/4.0" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`API ${r.status}`);
  return r.json();
}
function fmtApiObj(title, data) {
  const obj = data?.result || data?.data || data || {};
  const lines = [`**${title}**`];
  const walk = (o, d = 0) => {
    if (!o || typeof o !== "object" || d > 2) return;
    for (const [k, v] of Object.entries(o)) {
      if (v == null || v === "" || /^(status|creator|success|code|avatar|photo|image|banner|thumbnail|icon)$/i.test(k)) continue;
      if (Array.isArray(v)) { if (v.length && typeof v[0] !== "object") lines.push(`• ${k}: ${v.slice(0, 6).join(", ")}`); }
      else if (typeof v === "object") walk(v, d + 1);
      else { const s = String(v).trim(); if (s && s.length < 240) lines.push(`• ${k}: ${s}`); }
      if (lines.length >= 20) break;
    }
  };
  walk(obj);
  return lines.length > 1 ? lines.join("\n") : JSON.stringify(obj).slice(0, 1000);
}
for (const [aiName, aliases] of [["deepseek", ["deepseek", "dsai"]], ["grok", ["grok", "grokai"]], ["qwen", ["qwen", "qwenai"]], ["blackbox", ["blackbox", "bbai"]]]) {
  def(aliases, "AI", "all", `Tanya AI ${aiName}`, async (c) => {
    const q = c.args.join(" ").trim();
    if (!q) return c.reply(`Format: ${c.prefix}${aiName} <pertanyaan>`);
    try {
      const d = await fetchApiJson(`https://my.izuka-api.xyz/api/ai/${aiName}?prompt=${encodeURIComponent(q)}&text=${encodeURIComponent(q)}&q=${encodeURIComponent(q)}`);
      const ans = d?.result?.response || d?.result?.answer || d?.result?.text || (typeof d?.result === "string" ? d.result : "") || d?.data || d?.answer || d?.message;
      return c.reply(ans ? String(ans).slice(0, 1900) : "AI tidak memberikan jawaban.");
    } catch (e) { return c.reply(`Gagal menghubungi AI ${aiName}: ${e.message}`); }
  });
}
for (const [cmdNames, pathPart, param, title] of [
  [["ffstalk", "stalkff", "cekidff"], "freefire", "uid", "FREE FIRE STALK"],
  [["ttstalk", "stalktt", "tiktokstalk"], "tiktok", "username", "TIKTOK STALK"],
  [["igstalk", "stalkig", "instagramstalk"], "instagram", "username", "INSTAGRAM STALK"],
  [["ghstalk", "stalkgh", "githubstalk"], "github", "username", "GITHUB STALK"],
  [["robloxstalk", "stalkroblox", "rbxstalk"], "roblox", "username", "ROBLOX STALK"],
  [["ytstalk", "stalkyt", "youtubestalk"], "youtube", "channel", "YOUTUBE STALK"],
  [["zzzstalk", "stalkzzz", "cekidzzz"], "zzz", "uid", "ZZZ STALK"],
  [["npmstalk", "stalknpm"], "npm", "username", "NPM STALK"],
]) {
  def(cmdNames, "Search", "all", `Stalk ${pathPart}`, async (c) => {
    const q = c.args.join(" ").trim().replace(/^@/, "");
    if (!q) return c.reply(`Format: ${c.prefix}${cmdNames[0]} <${param}>`);
    try {
      const d = await fetchApiJson(`https://my.izuka-api.xyz/api/stalk/${pathPart}?${param}=${encodeURIComponent(q)}`);
      return c.reply(fmtApiObj(title, d));
    } catch (e) { return c.reply(`Gagal stalk ${pathPart}: ${e.message}`); }
  });
}
def(["mlstalk", "stalkml", "cekidml"], "Search", "all", "Stalk Mobile Legends (ID & Server)", async (c) => {
  if (c.args.length < 2) return c.reply(`Format: ${c.prefix}mlstalk <UserID> <ServerID>`);
  try {
    const d = await fetchApiJson(`https://my.izuka-api.xyz/api/stalk/mobilelegends?id=${encodeURIComponent(c.args[0])}&server=${encodeURIComponent(c.args[1])}`);
    return c.reply(fmtApiObj("MOBILE LEGENDS STALK", d));
  } catch (e) { return c.reply(`Gagal stalk ML: ${e.message}`); }
});
def(["otakudesu", "otaku"], "Search", "all", "Cari anime di Otakudesu", async (c) => {
  const q = c.args.join(" ").trim();
  if (!q) return c.reply(`Format: ${c.prefix}otakudesu <judul anime>`);
  try { return c.reply(fmtApiObj("OTAKUDESU", await fetchApiJson(`https://my.izuka-api.xyz/api/anime/otakudesu-search?q=${encodeURIComponent(q)}`))); }
  catch (e) { return c.reply(`Gagal mencari anime: ${e.message}`); }
});
def(["topanime", "animetop"], "Search", "all", "Daftar Top Anime", async (c) => {
  try { return c.reply(fmtApiObj("TOP ANIME", await fetchApiJson("https://my.izuka-api.xyz/api/anime/top-anime"))); }
  catch (e) { return c.reply(`Gagal mengambil Top Anime: ${e.message}`); }
});
def(["jadwalshalat", "sholat", "jadwalsholat"], "Search", "all", "Jadwal shalat per kota", async (c) => {
  const kota = c.args.join(" ").trim() || "Jakarta";
  try { return c.reply(fmtApiObj(`JADWAL SHALAT (${kota.toUpperCase()})`, await fetchApiJson(`https://my.izuka-api.xyz/api/religion/jadwalsholat?kota=${encodeURIComponent(kota)}`))); }
  catch (e) { return c.reply(`Gagal mengambil jadwal shalat: ${e.message}`); }
});
def(["alquran", "quran"], "Search", "all", "Baca surah Al-Quran", async (c) => {
  const surah = c.args.join(" ").trim() || "1";
  try { return c.reply(fmtApiObj(`AL-QURAN SURAH ${surah}`, await fetchApiJson(`https://my.izuka-api.xyz/api/religion/alquran?surah=${encodeURIComponent(surah)}`))); }
  catch (e) { return c.reply(`Gagal mengambil surah: ${e.message}`); }
});
def(["aio", "aiodl", "dl", "igdl", "facebook", "spotify", "twitterdl"], "Downloader", "all", "All-in-One Downloader (TikTok, IG, FB, YT, X, Spotify)", async (c) => {
  const link = c.args[0];
  if (!link || !/^https?:\/\//i.test(link)) return c.reply(`Format: ${c.prefix}aio <link>`);
  try {
    const d = await fetchApiJson(`https://my.izuka-api.xyz/api/downloader/aio-v2?url=${encodeURIComponent(link)}`);
    const obj = d?.result || d?.data || d || {};
    const dlUrl = obj.download_url || obj.video || obj.url || obj.play || obj.hdplay || "";
    return c.reply(dlUrl ? `Link Download:\n${dlUrl}` : fmtApiObj("AIO DOWNLOADER", d));
  } catch (e) { return c.reply(`Gagal mengunduh: ${e.message}`); }
});
def(["ytmp3", "yta", "ytaudio"], "Downloader", "all", "Download audio MP3 YouTube", async (c) => {
  const link = c.args[0];
  if (!link || !/youtu\.?be/i.test(link)) return c.reply(`Format: ${c.prefix}ytmp3 <link YouTube>`);
  try {
    const d = await fetchApiJson(`https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(link)}`);
    const obj = d?.result || d?.data || d || {};
    const dlUrl = obj.download_url || obj.audio || obj.url || "";
    return c.reply(dlUrl ? `**${obj.title || "YouTube MP3"}**\nDownload MP3: ${dlUrl}` : "Gagal mengambil link MP3.");
  } catch (e) { return c.reply(`Gagal mengunduh MP3: ${e.message}`); }
});
def(["play", "musik", "song"], "Downloader", "all", "Cari & putar/download lagu full MP3 dari YouTube", async (c) => {
  const q = c.args.join(" ").trim();
  if (!q) return c.reply(`Format: ${c.prefix}play <judul lagu>`);
  try {
    let videoId = "", title = q;
    const dm = q.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/))([A-Za-z0-9_-]{11})/);
    if (dm) videoId = dm[1];
    else {
      const html = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
        headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12000),
      }).then((x) => x.text());
      const mId = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
      if (mId) videoId = mId[1];
      const mT = html.match(/"title":\{"runs":\[\{"text":"([^"]+)"\}/);
      if (mT) title = mT[1];
    }
    if (!videoId) return c.reply(`Lagu "${q}" tidak ditemukan.`);
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const d = await fetchApiJson(`https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(ytUrl)}`);
    const obj = d?.result || d?.data || d || {};
    const dlUrl = obj.download_url || obj.audio || obj.url || "";
    return c.reply(`🎵 **${obj.title || title}**\n• YouTube: ${ytUrl}${dlUrl ? `\n• Audio MP3 Full: ${dlUrl}` : ""}`);
  } catch (e) { return c.reply(`Gagal memutar lagu: ${e.message}`); }
});
def(["tiktok", "tt", "ttdl"], "Downloader", "all", "Download video TikTok tanpa watermark", async (c) => {
  const link = c.args[0];
  if (!link || !/tiktok\.com/i.test(link)) return c.reply(`Format: ${c.prefix}tiktok <link TikTok>`);
  try {
    const r = await fetchApiJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(link)}&hd=1`);
    const d = r?.data;
    if (!d || (!d.play && !d.hdplay)) return c.reply("Video TikTok privat, dihapus, atau tidak ditemukan.");
    return c.reply(`🎬 **${d.author?.unique_id || "TikTok"}**\n${(d.title || "").slice(0, 180)}\n• Video HD: ${d.hdplay || d.play}`);
  } catch (e) { return c.reply(`Gagal download TikTok: ${e.message}`); }
});
def(["capcut", "ccdl", "capcutdl"], "Downloader", "all", "Download template video CapCut", async (c) => {
  const link = c.args[0];
  if (!link || !/capcut\.com/i.test(link)) return c.reply(`Format: ${c.prefix}capcut <link CapCut>`);
  try { return c.reply(fmtApiObj("CAPCUT DOWNLOADER", await fetchApiJson(`https://api.snowping.cfd/api/downloader/capcut?url=${encodeURIComponent(link)}`))); }
  catch (e) { return c.reply(`Gagal download CapCut: ${e.message}`); }
});
def(["pinterest", "pin"], "Search", "all", "Cari gambar dari Pinterest", async (c) => {
  const q = c.args.join(" ").trim();
  if (!q) return c.reply(`Format: ${c.prefix}pinterest <kata kunci>`);
  try {
    const r = await fetchApiJson(`https://my.izuka-api.xyz/api/search/pinterest?query=${encodeURIComponent(q)}&q=${encodeURIComponent(q)}`);
    const arr = Array.isArray(r?.result) ? r.result : (Array.isArray(r?.data) ? r.data : []);
    const pick = arr[Math.floor(Math.random() * Math.min(arr.length, 8))];
    const img = typeof pick === "string" ? pick : (pick?.image || pick?.url || pick?.images_url || "");
    return c.reply(img ? `🖼️ **Pinterest: ${q}**\n${img}` : `Gambar "${q}" tidak ditemukan.`);
  } catch (e) { return c.reply(`Gagal mencari Pinterest: ${e.message}`); }
});
def(["screenshot", "ssweb"], "Tools", "all", "Screenshot tampilan website", async (c) => {
  const link = c.args[0];
  if (!link || !/^https?:\/\//i.test(link)) return c.reply(`Format: ${c.prefix}screenshot <https://...>`);
  return c.reply(`📸 **Screenshot Website**\nhttps://my.izuka-api.xyz/api/tools/ssweb?url=${encodeURIComponent(link)}`);
});

extraplatform.registerAll(def, { targetOf, startedAt, fmtDur, KEY_PREFIX: PREFIX_KEY });

// ---------- Pencarian command & cooldown ----------
const BY_WORD = new Map();
for (const c of Object.values(CMDS)) { BY_WORD.set(c.name, c); for (const a of c.aliases) BY_WORD.set(a, c); }
const cd = new Map();
let CD_MS = 1500; // jeda antar command yang sama dari orang yang sama

// ---------- Penegakan aturan grup (antilink / antispam) ----------
const LINK_RE = /(https?:\/\/|www\.|t\.me\/|telegram\.me\/|discord\.gg\/|discord(app)?\.com\/invite\/|wa\.me\/|chat\.whatsapp\.com\/)\S+/i;
const spamLog = new Map();
async function enforce(uid, msg, ctxBase) {
  const chat = S.chat(uid, msg.chatId);
  if (!chat.antilink) return false;
  let reason = null;
  if (chat.antilink && LINK_RE.test(msg.text)) {
    const allowed = Array.isArray(chat.allowedLinks) && chat.allowedLinks.some((d) => String(msg.text || "").toLowerCase().includes(d));
    if (!allowed) reason = "link tidak diizinkan";
  }
  if (!reason && chat.antispam) {
    const k = `${msg.chatId}:${msg.senderId}`;
    const now = Date.now();
    const arr = (spamLog.get(k) || []).filter((t) => now - t < 8000);
    arr.push(now); spamLog.set(k, arr);
    if (spamLog.size > 5000) spamLog.clear();
    if (arr.length >= 6) { spamLog.delete(k); reason = "jangan spam"; }
  }
  if (!reason) return false;
  if (isOwner(uid, msg) || await msg.client.isAdmin(msg)) return false;
  try { await msg.remove(); } catch (_) { /* bot bukan admin: tetap beri peringatan */ }
  await addWarn({ ...ctxBase, msg, uid }, msg.senderId, msg.senderName, reason);
  return true;
}

// ---------- Titik masuk ----------
async function onMessage(uid, msg) {
  if (!planActive(uid, msg.platform) || msg.isBot) return;
  const settings = settingsFor(uid, msg.platform);
  const owner = isOwner(uid, msg);
  const say = (t) => sendLong(msg, t);
  const rawChars = settings.prefixChars || "/!#$.?";
  const prefix = settings.prefixMode === "none" ? "" : ((msg.platform === "telegram" || msg.platform === "discord") && rawChars.includes("/") ? "/" : rawChars[0]);
  const base = { uid, settings, owner, say, key: keyOf(msg), prefix };

  if (msg.isGroup && await enforce(uid, msg, base).catch(() => false)) return;
  if (await extraplatform.inspectMessage(uid, msg, base).catch(() => false)) return;

  const p = parseCommand(msg.text, settings, msg.platform);
  if (!p) return;
  const stList = U.getCommands(uid, msg.platform);
  let cmd = BY_WORD.get(p.word);
  let st = cmd ? stList.find((x) => x.name === cmd.name) : null;
  if (!cmd) {
    st = stList.find((x) => (x.aliases || []).some((a) => String(a).toLowerCase() === p.word));
    if (st) cmd = BY_WORD.get(st.name);
  }
  if (!cmd) {
    const cc = extraplatform.pData(uid, msg.platform).customCmds?.[p.word];
    if (cc) {
      const txt = String(cc.reply || "").replace(/\{user\}|\{name\}|\{sender\}/gi, msg.senderName);
      return say(txt);
    }
    return;
  }
  if (st && (!st.active || st.maintenance)) return;
  const cons = st && Array.isArray(st.cons) ? st.cons : null;
  const needGroup = cons ? cons.includes("group") : (cmd.scope === "group" || cmd.scope === "admin");
  const needPriv = cons ? cons.includes("private") : false;
  const needOwner = cons ? cons.includes("owner") : (cmd.scope === "owner");
  const needAdmin = cons ? cons.includes("admin") : (cmd.scope === "admin");
  const needPrem = cons ? cons.includes("premium") : false;

  if (needGroup && !msg.isGroup) return say("Command ini hanya bisa dipakai di grup.");
  if (needPriv && msg.isGroup) return say("Command ini hanya bisa dipakai di chat pribadi.");
  if (needOwner && !owner) return say("Command ini khusus owner bot.");
  if (needAdmin && !owner) {
    if (!msg.isGroup) return say("Command ini hanya bisa dipakai di grup.");
    if (!(await msg.client.isAdmin(msg))) return say("Command ini khusus admin grup.");
  }
  if (needPrem && !owner && !E.isPremium(uid, base.key)) {
    return say("Command ini khusus pengguna Premium.");
  }
  const cdMs = st && st.cd > 0 ? st.cd * 1000 : CD_MS;
  const ck = `${base.key}|${cmd.name}`;
  if (cdMs && Date.now() - (cd.get(ck) || 0) < cdMs) return;
  cd.set(ck, Date.now());
  if (cd.size > 20000) cd.clear();

  if (!owner && st && (st.limit > 0 || st.level > 0)) {
    const chk = E.consume(uid, base.key, { limitCost: st.limit || 0, levelReq: st.level || 0 }, settings);
    if (!chk.ok) {
      return say(chk.reason === "level" ? `Level belum cukup. Dibutuhkan level ${chk.need}.` : "Limit harianmu tidak cukup.");
    }
    if (chk.leveledUp) await say(`🎉 ${msg.senderName} naik ke level ${chk.level} (${chk.tier})!`);
  }

  const ctx = { ...base, msg, name: cmd.name, args: p.args, rest: p.rest };
  try {
    await cmd.run(ctx);
    U.appendStat(uid, { t: Date.now(), cmd: cmd.name, cat: cmd.cat, user: base.key, group: !!msg.isGroup });
    if (!st || (!st.limit && !st.level)) {
      const x = E.consume(uid, base.key, { limitCost: 0, levelReq: 0 }, settings);
      if (x.ok && x.leveledUp) await say(`🎉 ${msg.senderName} naik ke level ${x.level} (${x.tier})!`);
    }
  } catch (err) {
    msg.client.log?.(`Command ${cmd.name}: ${err.message}`, "err");
    try { await msg.reply("Terjadi kesalahan saat menjalankan command."); } catch (_) {}
  }
}

async function onJoin(uid, j) {
  if (!planActive(uid, j.platform)) return;
  await extraplatform.onMemberJoin(uid, j).catch(() => {});
}

async function onLeave(uid, l) {
  if (!planActive(uid, l.platform)) return;
  await extraplatform.onMemberLeave(uid, l).catch(() => {});
}

async function onInteraction(uid, ev) {
  if (!planActive(uid, ev.platform)) return;
  await extraplatform.handleInteraction(uid, ev).catch(() => {});
}

module.exports = { onMessage, onJoin, onLeave, onInteraction, parseCommand, calc, CMDS, planActive, resetAccess, setCooldown: (ms) => { CD_MS = ms; } };
