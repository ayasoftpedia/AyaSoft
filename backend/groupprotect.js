// Fitur proteksi grup: antibot, antidelete, dan antiviewonce.
//  - antibot: mengeluarkan akun bot lain dari grup (bukan admin, bukan owner, bukan bot ini).
//    Deteksi memakai pola ID pesan (prefix BAE5, ciri library Baileys). Ini heuristik, perlu dicek
//    terhadap pesan nyata sebelum dipakai.
//  - antidelete: menyimpan pesan grup sementara di memori, lalu mengirim ulang pesan yang dihapus
//    beserta keterangan pengirimnya dan waktu kirimnya. Pesan yang belum tersimpan (misalnya dikirim
//    sebelum fitur aktif atau sebelum bot restart) tidak bisa dipulihkan.
//  - antiviewonce: mengirim ulang media sekali lihat dengan keterangan pengirimnya. Pengiriman ulang
//    selalu terlihat oleh anggota grup, tidak diam-diam.
//  - antiswgroup: menangani status grup, yaitu status yang dibuat dari profil grup (bukan admin, bukan owner).
//  - antimentionsw: menangani status pribadi yang men-tag grup ini.
//    Deteksi memakai nama pesan dari Baileys (heuristik, perlu dicek terhadap pesan nyata sebelum dipakai).
//    Bot harus jadi admin grup agar bisa menghapus pesan.
// Data per bot di DATA_DIR/users/<uid>/groupprotect.json:
//   { "<jid grup>": { antibot, antidelete, antiviewonce, antiswgroup } }
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");
const U = require("./userdata");

const ACTIONS = new Set(["antibot", "antidelete", "antiviewonce", "antiswgroup", "antimentionsw"]);
const LABEL = { antibot: "Antibot", antidelete: "Antidelete", antiviewonce: "Antiviewonce", antiswgroup: "Antiswgroup", antimentionsw: "Antimentionsw" };
// Antiswgroup: mode 1 = kick, 2 = warn (hapus + peringatan), 3 = delete (hapus saja).
const SW_MODES = { 1: "kick", 2: "warn", 3: "delete" };
// Type 1 = ignoreAdmin, 2 = ignorePrem, 3 = ignoreAdminAndPrem, 4 = allParticipant.
const SW_TYPES = { 1: "ignoreAdmin", 2: "ignorePrem", 3: "ignoreAdminAndPrem", 4: "allParticipant" };
const TYPE_LABEL = { text: "Teks", image: "Gambar", video: "Video", audio: "Audio", sticker: "Stiker", document: "Dokumen", other: "Lainnya" };
const MEDIA_NODES = { imageMessage: "image", videoMessage: "video", audioMessage: "audio", stickerMessage: "sticker", documentMessage: "document" };
const DEFAULT_ANTIDELETE = "*[ Anti delete ]*\n\n• Sender : {sender}\n• Type : {type}\n• Time : {time}";
const DEFAULT_VIEWONCE = "*[ Anti view once ]*\n\n• Sender : {sender}\n• Type : {type}\n• Time : {time}";

const BOT_ID_PREFIX = "BAE5";       // ID pesan dari library Baileys (heuristik)
const REVOKE = 0;                   // protocolMessage.type untuk pesan yang dihapus
const CACHE_MAX = 2000;             // jumlah pesan grup yang disimpan di memori
const CACHE_TTL = 12 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
// Logger diam untuk Baileys (tidak perlu dependensi pino di modul ini).
const noop = () => {};
const logger = { level: "silent", trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child() { return logger; } };

const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "groupprotect.json");
const wibTime = (ts) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ts));

// ---------- penyimpanan toggle ----------
const store = new Map();
function load(uid) {
  if (!store.has(uid)) {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch (_) {}
    store.set(uid, d);
  }
  return store.get(uid);
}
function save(uid) {
  const f = fileOf(uid);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(load(uid)));
  fs.renameSync(tmp, f);
}
const group = (uid, jid) => (load(uid)[jid] ??= {});
const peek = (uid, jid) => load(uid)[jid] || {};

// Fitur aktif bila diaktifkan di grup DAN command-nya aktif di dashboard.
function isOn(uid, jid, name) {
  if (!peek(uid, jid)[name]) return false;
  const c = U.getCommands(uid).find((x) => x.name === name);
  return !!c && c.active && !c.maintenance;
}

// ---------- admin grup, di-cache 60 detik ----------
const metaCache = new Map();
async function adminsOf(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.at < 60000) return c;
  const meta = await sock.groupMetadata(jid);
  const admins = new Set();
  const botPhone = phoneOf(sock.user?.id);
  let botAdmin = false;
  for (const p of meta.participants) {
    const ids = [phoneOf(p.id), phoneOf(p.phoneNumber)].filter(Boolean);
    if (p.admin) ids.forEach((i) => admins.add(i));
    if (p.admin && ids.includes(botPhone)) botAdmin = true;
  }
  const info = { at: Date.now(), admins, botAdmin };
  metaCache.set(jid, info);
  return info;
}

// ---------- command on/off ----------
async function run({ sock, jid, uid, name, args, say, prefix }) {
  if (SW_FEATURES[name]) return runSw({ sock, jid, uid, feat: name, args, say, prefix });
  const g = group(uid, jid);
  const v = (args[0] || "").toLowerCase();
  if (!["on", "off"].includes(v)) {
    return say(`${LABEL[name]} grup ini: ${g[name] ? "AKTIF" : "mati"}.\nPakai: ${prefix}${name} on atau ${prefix}${name} off`);
  }
  g[name] = v === "on";
  save(uid);
  let note = "";
  if (g[name]) {
    const info = await adminsOf(sock, jid).catch(() => null);
    if (info && !info.botAdmin) note = "\nJadikan bot admin grup supaya bisa menghapus atau mengeluarkan anggota.";
  }
  return say("Success!");
}

// ---------- helper pesan ----------
// Lepas pembungkus ephemeral dan view once, lalu kembalikan isi pesan.
function unwrap(msg) {
  return msg?.ephemeralMessage?.message || msg?.viewOnceMessage?.message ||
    msg?.viewOnceMessageV2?.message || msg?.viewOnceMessageV2Extension?.message || msg || {};
}

function textOf(inner) {
  return inner.conversation || inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption || inner.videoMessage?.caption || inner.documentMessage?.caption || "";
}

// Tentukan jenis isi pesan: text, atau salah satu jenis media.
function kindOf(inner) {
  for (const key of Object.keys(MEDIA_NODES)) {
    if (inner[key]) return { kind: MEDIA_NODES[key], node: inner[key] };
  }
  return textOf(inner) ? { kind: "text" } : { kind: "other" };
}

// Isi pesan sekali lihat, atau null bila bukan view once.
function viewOnceOf(msg) {
  const outer = msg?.ephemeralMessage?.message || msg;
  const v = outer?.viewOnceMessage || outer?.viewOnceMessageV2 || outer?.viewOnceMessageV2Extension;
  return v?.message || null;
}

function fill(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
}

// ---------- simpan pesan grup untuk antidelete ----------
const cache = new Map(); // "jid|msgId" -> { key, senderJid, sender, msg, ts }

function remember(jid, m) {
  const id = m.key?.id;
  if (!id || !m.message) return;
  const senderJid = m.key.participant || m.key.remoteJid || jid;
  cache.set(`${jid}|${id}`, { key: m.key, senderJid, sender: phoneOf(senderJid), msg: m.message, ts: Date.now() });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function pruneCache() {
  const limit = Date.now() - CACHE_TTL;
  for (const [k, v] of cache) if (v.ts < limit) cache.delete(k);
}

// ---------- kirim ulang isi pesan ----------
async function sendRecovered(sock, jid, src, k, header, mentions, bot) {
  if (k.kind === "text") {
    return sock.sendMessage(jid, { text: `${header}\n\n${textOf(src.message)}`, mentions });
  }
  if (k.kind === "other") {
    return sock.sendMessage(jid, { text: header, mentions });
  }
  if (Number(k.node?.fileLength || 0) > MAX_MEDIA_BYTES) {
    return sock.sendMessage(jid, { text: `${header}\n\n_Media terlalu besar untuk dikirim ulang._`, mentions });
  }
  let buf;
  try {
    const { downloadMediaMessage } = require("@whiskeysockets/baileys");
    buf = await downloadMediaMessage(src, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
  } catch (err) {
    bot?.log?.(`Media tidak bisa diunduh: ${err.message}`, "warn");
    return sock.sendMessage(jid, { text: `${header}\n\n_Media tidak dapat dipulihkan._`, mentions });
  }
  const mime = k.node.mimetype;
  switch (k.kind) {
    case "image":
      return sock.sendMessage(jid, { image: buf, caption: header, mentions });
    case "video":
      return sock.sendMessage(jid, { video: buf, caption: header, mentions });
    case "document":
      return sock.sendMessage(jid, { document: buf, mimetype: mime, fileName: k.node.fileName || "file", caption: header, mentions });
    case "audio":
      await sock.sendMessage(jid, { text: header, mentions });
      return sock.sendMessage(jid, { audio: buf, mimetype: mime, ptt: !!k.node.ptt });
    case "sticker":
      await sock.sendMessage(jid, { text: header, mentions });
      return sock.sendMessage(jid, { sticker: buf });
    default:
      return sock.sendMessage(jid, { text: header, mentions });
  }
}

// ---------- antidelete ----------
async function handleRevoke({ sock, uid, jid, m, bot }) {
  const targetId = m.message.protocolMessage.key?.id;
  const orig = targetId && cache.get(`${jid}|${targetId}`);
  if (!orig) return;
  cache.delete(`${jid}|${targetId}`);

  const inner = unwrap(orig.msg);
  const k = kindOf(inner);
  const tpl = U.getMess(uid).antidelete || DEFAULT_ANTIDELETE;
  const header = fill(tpl, { sender: `@${orig.sender}`, type: TYPE_LABEL[k.kind] || TYPE_LABEL.other, time: wibTime(orig.ts) });
  const mentions = [orig.senderJid];
  try {
    await sendRecovered(sock, jid, { key: orig.key, message: inner }, k, header, mentions, bot);
  } catch (err) {
    bot?.log?.(`Antidelete gagal mengirim ulang: ${err.message}`, "warn");
  }
}

// ---------- antiviewonce ----------
async function relayViewOnce({ sock, uid, jid, m, bot }) {
  const inner = viewOnceOf(m.message);
  if (!inner) return;
  const k = kindOf(inner);
  if (k.kind === "other") return;
  const senderJid = m.key.participant || m.key.remoteJid || jid;
  const tpl = DEFAULT_VIEWONCE;
  const header = fill(tpl, { sender: `@${phoneOf(senderJid)}`, type: TYPE_LABEL[k.kind] || TYPE_LABEL.other, time: wibTime(Date.now()) });
  try {
    await sendRecovered(sock, jid, { key: m.key, message: inner }, k, header, [senderJid], bot);
  } catch (err) {
    bot?.log?.(`Antiviewonce gagal mengirim ulang: ${err.message}`, "warn");
  }
}

// Dipanggil dari handler untuk setiap pesan grup, sebelum pemeriksaan teks.
// Mencatat pesan untuk antidelete, membalas penghapusan, dan mengirim ulang view once.
async function observe({ sock, uid, jid, m, bot }) {
  const antidelete = isOn(uid, jid, "antidelete");
  const antiviewonce = isOn(uid, jid, "antiviewonce");
  if (!antidelete && !antiviewonce) return;

  const proto = m.message?.protocolMessage;
  if (proto && proto.type === REVOKE) {
    if (antidelete) await handleRevoke({ sock, uid, jid, m, bot });
    return;
  }
  if (antidelete) {
    remember(jid, m);
    pruneCache();
  }
  if (antiviewonce && !m.key?.fromMe) await relayViewOnce({ sock, uid, jid, m, bot });
}

// ---------- antibot ----------
// Dipanggil dari handler setelah isOwner diketahui. Mengembalikan true bila bot lain dikeluarkan.
async function checkAntibot({ sock, uid, jid, m, isOwner, fromMe, bot }) {
  if (fromMe || isOwner || !isOn(uid, jid, "antibot")) return false;
  const id = m.key?.id || "";
  if (!id.startsWith(BOT_ID_PREFIX)) return false;

  const senderJid = m.key.participant || m.key.remoteJid;
  if (!senderJid) return false;
  const sender = phoneOf(senderJid);
  const info = await adminsOf(sock, jid).catch(() => null);
  if (!info || info.admins.has(sender) || !info.botAdmin) return false;

  try {
    await sock.sendMessage(jid, { text: `Bot lain terdeteksi (@${sender}) dan dikeluarkan dari grup.`, mentions: [senderJid] });
    await sock.groupParticipantsUpdate(jid, [senderJid], "remove");
  } catch (err) {
    bot?.log?.(`Antibot gagal mengeluarkan ${sender}: ${err.message}`, "warn");
  }
  return true;
}

// ---------- antiswgroup dan antimentionsw ----------
// Dua fitur dengan toggle dan pengaturan terpisah. Keduanya memakai aturan yang sama.
// nodes: nama pesan Baileys yang dicek untuk tiap fitur. Diperiksa setelah pembungkus ephemeral dibuka.
const SW_FEATURES = {
  antiswgroup: {
    label: "Antiswgroup", title: "ANTIGROUPSW", usage: "antigroupsw",
    desc: "Mengaktifkan atau menonaktifkan fitur anti status group (status yang dibuat dari profil grup) di grup",
    aliases: "antiswgroup, antiswgrup, antigroupstatus, antistatusgroup",
    nodes: ["groupStatusMessage", "groupStatusMessageV2"],
  },
  antimentionsw: {
    label: "Antimentionsw", title: "ANTIMENTIONSW", usage: "antimentionsw",
    desc: "Mengaktifkan anti mention status WhatsApp di group dengan mode & type",
    aliases: "antitaggroup, antimentionswgroup",
    nodes: ["groupStatusMentionMessage"],
  },
};

// Apakah pesan termasuk jenis yang dipantau fitur ini.
function isSwMessage(msg, feat) {
  const inner = unwrap(msg);
  return SW_FEATURES[feat].nodes.some((k) => !!inner[k]);
}

// Bantuan aturan: enable|disable [mode] [type]. Mode dan type memakai angka.
function swHelp(prefix, feat) {
  const f = SW_FEATURES[feat];
  return `${f.title}\n${f.desc}\n\n` +
    `Penggunaan: ${prefix}${f.usage} enable|disable [mode] [type]\n\n` +
    `Contoh:\n- ${prefix}${f.usage} enable\n- ${prefix}${f.usage} enable 2 1\n- ${prefix}${f.usage} disable\n\n` +
    `Mode (pilih salah satu):\n1 = kick\n2 = warn\n3 = delete\n\n` +
    `Type (pilih salah satu):\n1 = ignoreAdmin\n2 = ignorePrem\n3 = ignoreAdminAndPrem\n4 = allParticipant\n\n` +
    `Aliases: ${f.aliases}`;
}

async function runSw({ sock, jid, uid, feat, args, say, prefix }) {
  const g = group(uid, jid);
  const f = SW_FEATURES[feat];
  const [cmd, modeArg, typeArg] = args.map((x) => String(x).toLowerCase());
  if (!["enable", "disable"].includes(cmd)) return say(swHelp(prefix, feat));
  if (cmd === "disable") {
    g[feat] = false;
    save(uid);
    return say(`${f.label} dimatikan.`);
  }
  if (modeArg !== undefined && !SW_MODES[modeArg]) return say("Mode tidak dikenal. Pilih 1 (kick), 2 (warn), atau 3 (delete).");
  if (typeArg !== undefined && !SW_TYPES[typeArg]) return say("Type tidak dikenal. Pilih 1 sampai 4.");
  g[feat] = true;
  g[`${feat}Mode`] = Number(modeArg || 3);
  g[`${feat}Type`] = Number(typeArg || 1);
  save(uid);
  let note = "";
  const info = await adminsOf(sock, jid).catch(() => null);
  if (info && !info.botAdmin) note = "\nJadikan bot admin grup supaya bisa menghapus atau mengeluarkan anggota.";
  return say("Success!");
}

// Menerapkan satu fitur (antiswgroup atau antimentionsw) pada pesan status yang men-tag grup.
async function applySw(feat, { sock, uid, jid, m, premium, bot }) {
  const g = peek(uid, jid);
  const mode = g[`${feat}Mode`] || 3;
  const type = g[`${feat}Type`] || 1;
  const senderJid = m.key.participant || m.key.remoteJid;
  if (!senderJid) return false;
  const sender = phoneOf(senderJid);
  const info = await adminsOf(sock, jid).catch(() => null);
  if (!info || !info.botAdmin) return false;

  // ignoreAdmin (1) dan ignoreAdminAndPrem (3) melewati admin; ignorePrem (2) dan ignoreAdminAndPrem (3) melewati premium.
  const isAdm = info.admins.has(sender);
  if ((type === 1 || type === 3) && isAdm) return false;
  if ((type === 2 || type === 3) && premium) return false;

  try {
    await sock.sendMessage(jid, { delete: m.key });
    if (mode === 3) return true;
    if (mode === 1) {
      await sock.sendMessage(jid, { text: `@${sender} dikeluarkan karena men-tag grup lewat status.`, mentions: [senderJid] });
      await sock.groupParticipantsUpdate(jid, [senderJid], "remove");
    } else {
      await sock.sendMessage(jid, { text: `@${sender} tidak boleh men-tag grup ini lewat status. Pesan dihapus.`, mentions: [senderJid] });
    }
  } catch (err) {
    bot?.log?.(`${SW_FEATURES[feat].label} gagal menangani ${sender}: ${err.message}`, "warn");
  }
  return true;
}

// Dipanggil dari handler untuk pesan grup dari anggota biasa. Mengembalikan true bila pesan ditangani.
async function checkAntiSwGroup({ sock, uid, jid, m, isOwner, fromMe, premium, bot }) {
  if (fromMe || isOwner || !m.message) return false;
  for (const feat of Object.keys(SW_FEATURES)) {
    if (!isOn(uid, jid, feat) || !isSwMessage(m.message, feat)) continue;
    if (await applySw(feat, { sock, uid, jid, m, premium, bot })) return true;
  }
  return false;
}

module.exports = { ACTIONS, run, observe, checkAntibot, checkAntiSwGroup };
