const { EXTRA_COMMANDS, handleExtraCommands, cacheViewOnce } = require("./extra_features");
const HELP_CATALOG = require("./help_catalog");
const fb = require("./feedback");
const config = require("./config");
const { db, saveDB, getUser, touchPairStreak, touchGroupStreak, getTier, getMaxXp, dayKey } = require("./db");
const { onPendingAudio, handleStickerCommands } = require("./sticker");
const { handleGeneralCommands } = require("./general");
const { GROUP_COMMANDS, handleGroupPassive, handleGroupCommands } = require("./group");
const { OWNER_COMMANDS, ensureOwnerStore, handleOwnerCommands } = require("./owner");
const { sendStoredPayload } = require("./media_store");
const { RANDOM_COMMANDS, handleRandomCommands } = require("./random");
const { TOOLS_COMMANDS, handleToolsCommands } = require("./tools");
const { INFO_COMMANDS, handleInfoCommands } = require("./info");
const { GAME_COMMANDS, handleGamePassive, handleGameCommands } = require("./game");
const { FISHIT_COMMANDS, handleFishitCommands } = require("./fishit");
const { handleUnoCommand, handleUnoSticker, handleUnoWildColor } = require("./uno");
const { handleJadiBotCommand } = require("./jadibot");
const { SEARCH_COMMANDS, handleSearchCommands } = require("./search");
const { DOWNLOAD_COMMANDS, handleDownloadCommands } = require("./download");

const OFFICIAL_CHANNEL_URL = "https://whatsapp.com/channel/0029VbEFLqrA89MfVnQlnQ3M";
const OFFICIAL_CHANNEL_JID = "120363415601880277@newsletter";
const OFFICIAL_CHANNEL_NAME = "Ayasoft Official";
const PROMO_COOLDOWN_MS = 20 * 60 * 1000; // muncul otomatis tiap 20 menit per chat
const promoCooldown = new Map();
const PROMO_TRIGGER_COMMANDS = new Set([
  "play", "tiktokdownload", "instagramdownload", "brat", "brat2", "bratvid",
  "sticker", "fishit", "mancing", "tebakgambar", "tebakbom", "changelog", "infobot", "menu"
]);
const PROMO_MESSAGES = [
  `*Ayasoft Official Channel*\n\nPantau update fitur baru, perbaikan bug, dan info bot terbaru langsung di saluran resmi kami.\n\nTap *Lihat Saluran* di bawah untuk bergabung.`,
  `*Update & Info Bot*\n\nSemua catatan update fitur, fix error, dan pengumuman bot dibagikan duluan di channel ini.\n\nTap *Lihat Saluran* di bawah biar nggak ketinggalan.`,
  `*Ayasoft Update*\n\nMau tahu fitur baru atau jadwal perbaikan bot? Ikuti saluran resmi kami lewat tombol *Lihat Saluran* di bawah.`
];

const FAKE_CHANNEL_QUOTED = {
  key: {
    fromMe: false,
    participant: "0@s.whatsapp.net",
    remoteJid: "status@broadcast"
  },
  message: {
    conversation: OFFICIAL_CHANNEL_NAME
  }
};

function sendChannelPromo(sock, jid) {
  const text = PROMO_MESSAGES[Math.floor(Math.random() * PROMO_MESSAGES.length)];
  return sock.sendMessage(jid, {
    text,
    contextInfo: {
      forwardingScore: 999,
      isForwarded: true,
      forwardedNewsletterMessageInfo: {
        newsletterJid: OFFICIAL_CHANNEL_JID,
        newsletterName: OFFICIAL_CHANNEL_NAME,
        serverMessageId: 1
      }
    }
  }, { quoted: FAKE_CHANNEL_QUOTED });
}

function scheduleChannelPromo(sock, jid, command, { isGroup, isPrem, isOwner }) {
  if (db.promoChannelEnabled === false) return;
  if (isOwner || isPrem) return; // Plan Nitro/Premium & Owner bebas promo
  if (isGroup && (db.groups?.[jid]?.sewaUntil || 0) >= Date.now()) return; // Grup sewa aktif bebas promo
  if (!PROMO_TRIGGER_COMMANDS.has(command)) return;
  const now = Date.now();
  const last = promoCooldown.get(jid) || 0;
  if (now - last < PROMO_COOLDOWN_MS) return;
  promoCooldown.set(jid, now);
  setTimeout(() => {
    sendChannelPromo(sock, jid).catch(() => {});
  }, 2200);
}

function formatDuration(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}h`);
  if (h) parts.push(`${h}j`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}d`);
  return parts.join(" ");
}

function toMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function getMessageText(msg) {
  let m = msg.message;
  for (let i = 0; i < 4 && m; i++) {
    if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
    else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
    else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
    else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
    else if (m.documentWithCaptionMessage?.message) m = m.documentWithCaptionMessage.message;
    else break;
  }
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ""
  ).trim();
}

const COMMAND_HELP = {
  google: { title: "GOOGLE", desc: "Mencari informasi dan tautan referensi dari internet.", usage: "google <kata kunci>", examples: ["google sejarah Indonesia", "g Node.js"], aliases: "g", flags: "Tidak ada" },
  nexara: { title: "NEXARA", desc: "Tanya jawab langsung dengan Nexara (Ayasoft AI).", usage: "nexara <pertanyaan>", examples: ["nexara jelaskan cara kerja bot WA"], aliases: "Tidak ada", flags: "Tidak ada" },
  ...HELP_CATALOG,
  antikudeta: { title: "ANTIKUDETA", desc: "Melindungi struktur admin grup. Jika admin biasa menurunkan admin, mengangkat admin, atau mengeluarkan admin/owner, bot membatalkan perubahannya (mengembalikan admin yang diturunkan / menurunkan admin yang diangkat paksa) lalu mencabut admin pelaku. Bot harus jadi admin. Aksi oleh owner grup atau owner bot tetap dianggap sah.\n\nMember yang didaftarkan lewat .addwhitelist juga dianggap sah dan tidak akan ditindak.", usage: "antikudeta enable|disable", examples: ["antikudeta enable", "antikudeta disable"], aliases: "antikup, antikudep", flags: "Tidak ada" },
  // GENERAL
  changelog: { title: "CHANGELOG", desc: "Lihat riwayat pembaruan bot", usage: "changelog", examples: ["changelog"], aliases: "Tidak ada", flags: "--help" },
  everyone: { title: "EVERYONE", desc: "Tag semua anggota di dalam grup", usage: "everyone [pesan]", examples: ["everyone", "everyone Kumpul bentar"], aliases: "Tidak ada", flags: "--help" },
  infobot: { title: "INFOBOT", desc: "Tampilkan informasi teknis dan statistik bot", usage: "infobot", examples: ["infobot"], aliases: "Tidak ada", flags: "--help" },
  menu: { title: "MENU", desc: "Tampilkan daftar seluruh command yang tersedia", usage: "menu", examples: ["menu"], aliases: "Tidak ada", flags: "--help" },
  owner: { title: "OWNER", desc: "Tampilkan kontak owner bot", usage: "owner", examples: ["owner"], aliases: "Tidak ada", flags: "--help" },
  ping: { title: "PING", desc: "Cek kecepatan respons dan statistik runtime server", usage: "ping", examples: ["ping"], aliases: "Tidak ada", flags: "--help" },
  resend: { title: "RESEND", desc: "Kirim ulang pesan atau media yang di-reply (termasuk view-once)", usage: "resend (reply pesan/media)", examples: ["resend"], aliases: "Tidak ada", flags: "--help" },
  runtime: { title: "RUNTIME", desc: "Cek berapa lama bot sudah aktif", usage: "runtime", examples: ["runtime"], aliases: "Tidak ada", flags: "--help" },
  sender: { title: "SENDER", desc: "Tampilkan info pengirim pesan atau pesan yang di-reply", usage: "sender", examples: ["sender"], aliases: "Tidak ada", flags: "--help" },
  streak: { title: "STREAK", desc: "Lihat streak aktif harian kamu (otomatis menyala tiap hari saat chat)", usage: "streak", examples: ["streak"], aliases: "Tidak ada", flags: "--help" },
  streakgrup: { title: "STREAKGRUP", desc: "Lihat streak aktif harian grup ini (otomatis menyala tiap hari saat grup aktif)", usage: "streakgrup", examples: ["streakgrup"], aliases: "Tidak ada", flags: "--help" },
  version: { title: "VERSION", desc: "Tampilkan versi bot, Node.js, dan Baileys", usage: "version", examples: ["version"], aliases: "Tidak ada", flags: "--help" },
  // INFO
  profile: { title: "PROFILE", desc: "Tampilkan profil, status, limit, balance, level, tier, dan XP akun", usage: "profile", examples: ["profile", "me"], aliases: "me", flags: "--help" },
  status: { title: "STATUS", desc: "Cek mode bot, anticall, uptime, dan penggunaan RAM", usage: "status", examples: ["status"], aliases: "Tidak ada", flags: "--help" },
  // OWNER
  anticall: { title: "ANTICALL", desc: "Otomatis tolak panggilan masuk", usage: "anticall on|off", examples: ["anticall on", "anticall off"], aliases: "Tidak ada", flags: "--help" },
  public: { title: "PUBLIC", desc: "Aktifkan mode public agar semua pengguna bisa memakai bot", usage: "public", examples: ["public"], aliases: "Tidak ada", flags: "--help" },
  self: { title: "SELF", desc: "Aktifkan mode self agar hanya owner yang bisa memakai bot", usage: "self", examples: ["self"], aliases: "Tidak ada", flags: "--help" },
  // STICKER
  sticker: { title: "STICKER", desc: "Ubah foto atau video menjadi stiker WhatsApp", usage: "sticker (kirim/reply foto atau video)", examples: ["sticker", "s"], aliases: "s", flags: "--help" },
  stickeraudio: { title: "STICKERAUDIO", desc: "Buat Sound Sticker WhatsApp dari video, foto/stiker + audio, atau voice note", usage: "stickeraudio (reply media)", examples: ["stickeraudio", "sa"], aliases: "sa, saudio", flags: "--help" },
  stickercircle: { title: "STICKERCIRCLE", desc: "Buat stiker berbentuk lingkaran dari foto atau video", usage: "stickercircle (kirim/reply foto atau video)", examples: ["stickercircle", "scircle"], aliases: "scircle", flags: "--help" },
  stickerwm: { title: "STICKERWM", desc: "Buat stiker dengan nama pack dan author kustom", usage: "stickerwm <pack>|<author>", examples: ["stickerwm Koleksi|Satya", "swm BotKu|Admin"], aliases: "swm", flags: "--help" },
  takesticker: { title: "TAKESTICKER", desc: "Ganti nama pack dan author pada stiker yang di-reply", usage: "takesticker <pack>|<author>", examples: ["takesticker Koleksi|Satya", "take BotKu|Admin"], aliases: "take, wm", flags: "--help" },
  toimg: { title: "TOIMG", desc: "Ubah stiker statis menjadi PNG atau stiker animasi menjadi MP4", usage: "toimg (reply stiker)", examples: ["toimg"], aliases: "Tidak ada", flags: "--help" }
};

function resolveHelpKey(cmd) {
  if (cmd === "s") return "sticker";
  if (cmd === "sa" || cmd === "saudio") return "stickeraudio";
  if (cmd === "scircle") return "stickercircle";
  if (cmd === "swm") return "stickerwm";
  if (cmd === "take" || cmd === "wm") return "takesticker";
  if (cmd === "me") return "profile";
  return COMMAND_HELP[cmd] ? cmd : null;
}

function formatHelpCard(key, prefix) {
  const h = COMMAND_HELP[key];
  const p = prefix || ".";
  const examples = h.examples.map((e) => `- ${p}${e}`).join("\n");
  const aliasStr = (!h.aliases || h.aliases === "Tidak ada")
    ? "Tidak ada"
    : h.aliases.split(",").map((a) => `- ${a.trim()}`).join("\n");
  const flagStr = (!h.flags || h.flags === "--help") ? "Tidak ada" : h.flags;
  return (
    `📋 *${h.title}*\n` +
    `${h.desc}\n\n` +
    `📌 *Penggunaan:*\n` +
    `${p}${h.usage}\n\n` +
    `📝 *Contoh:*\n` +
    `${examples}\n\n` +
    `🏷️ *Aliases:*\n` +
    `${aliasStr}\n\n` +
    `🚩 *Flags:*\n` +
    `${flagStr}`
  );
}

const STICKER_COMMANDS = new Set([
  "qc", "iqc", "brat", "bratvid",
  "sticker", "s", "stickeraudio", "sa", "saudio",
  "stickercircle", "scircle", "stickerwm", "swm",
  "takesticker", "take", "wm", "toimg"
]);

const GENERAL_COMMANDS = new Set([
  "changelog", "everyone", "infobot", "owner", "resend", "sender", "streak", "version"
]);

const COMMAND_ALIASES = {
  hapus: "delete",
  del: "delete",
  d: "delete",
  pensil: "pencil",
  sm: "smeme",
  trig: "trigger",
  tbg: "tebakgambar",
  img: "aiimage",
  ai: "nexara",
  st: "settema",
  sp: "setppgc",
  sd: "setdescgc",
  sn: "setnamegc",
  lw: "listwhitelist",
  dw: "delwhitelist",
  aw: "addwhitelist",
  lbw: "listbadword",
  dbw: "delbadword",
  abw: "addbadword",
  ltp: "listtotalpesan",
  tp: "totalpesan",
  tl: "toplocal",
  tg: "topglobal",
  lg: "listgroup",
  gi: "groupinfo",
  rm: "readmore",
  db64: "dbase64",
  b64: "ebase64",
  short: "shortlink",
  yts: "ytsearch",
  wiki: "wikipedia",
  nobg: "removebackground",
  rbg: "removebackground",
  removebg: "removebackground",
  level: "profile",
  upswgroupv2: "upswgcv2",
  upswgroup: "upswgc",
  upchannel: "upch",
  bratvideo: "bratvid",
  quickchat: "qc",
  facebook: "facebookdownload",
  twitterdl: "twitterdownload",
  tiktokmusic: "tiktokaudio",
  tiktoknowm: "tiktokdownload",
  igtv: "instagramdownload",
  igreel: "instagramdownload",
  byeopenai: "nexara",
  byenexara: "nexara",
  openai: "nexara",
  g: "google",
  setapikey: "setopenaikey",
  antikup: "antikudeta",
  antikudep: "antikudeta",
  // INFO
  me: "profile",
  // STICKER
  s: "sticker",
  sa: "stickeraudio",
  saudio: "stickeraudio",
  scircle: "stickercircle",
  swm: "stickerwm",
  take: "takesticker",
  wm: "takesticker",
  // GROUP (command panjang / variasi ejaan)
  h: "hidetag",
  ht: "hidetag",
  infogroup: "groupinfo",
  infogrup: "groupinfo",
  grupinfo: "groupinfo",
  grup: "groupsetting",
  group: "groupsetting",
  gc: "groupsetting",
  idgrup: "cekidgroup",
  idgroup: "cekidgroup",
  idgc: "cekidgroup",
  cekidgrup: "cekidgroup",
  cekidgc: "cekidgroup",
  linkgrup: "linkgc",
  streakgroup: "streakgrup",
  toppesan: "listtotalpesan",
  cekpesan: "listtotalpesan",
  // OWNER
  bc: "broadcast",
  bcgc: "bcgroup",
  bcht: "bchidetag",
  addres: "addrespon",
  delres: "delrespon",
  listres: "listrespon",
  // RANDOM & TOOLS (command panjang)
  khodam: "cekkhodam",
  tr: "translate",
  qr: "qrcode",
  rvo: "readviewonce",
  tvo: "toviewonce",
  ptv: "toquickvideo",
  // DOWNLOAD
  tt: "tiktokdownload",
  ttdl: "tiktokdownload",
  tiktok: "tiktokdownload",
  ttmp3: "tiktokaudio",
  ig: "instagramdownload",
  igdl: "instagramdownload",
  fb: "facebookdownload",
  fbdl: "facebookdownload",
  ytmp4: "youtubedownload",
  ytdl: "youtubedownload",
  ytmp3: "youtubeaudio",
  twdl: "twitterdownload",
  pindl: "pinterestdownload",
  dl: "mediadownload"
};

const KNOWN_COMMANDS = new Set([
  ...Object.keys(COMMAND_ALIASES),
  "menu", "ping", "runtime", "streakgrup",
  "profile", "me", "status",
  "anticall", "public", "self",
  ...GENERAL_COMMANDS,
  ...GROUP_COMMANDS,
  ...OWNER_COMMANDS,
  ...RANDOM_COMMANDS,
  ...TOOLS_COMMANDS,
  ...INFO_COMMANDS,
  "nexara", "uno", "jadibot", "stopbot", "listbot", "promoch", "setprefix",
  ...GAME_COMMANDS,
  ...FISHIT_COMMANDS,
  ...SEARCH_COMMANDS,
  ...EXTRA_COMMANDS,
  ...DOWNLOAD_COMMANDS,
  ...STICKER_COMMANDS
]);

// Cache pemetaan @lid -> nomor telepon asli agar status Developer/Owner & profil konsisten di semua bot/grup
const lidToPhone = new Map();

async function resolveSenderNum(sock, msg, jid, senderJid) {
  if (msg.key.participantAlt) {
    return msg.key.participantAlt.replace(/:\d+@/, "@").replace(/@.+$/, "");
  }
  const clean = senderJid.replace(/:\d+@/, "@");
  if (!clean.endsWith("@lid")) return clean.replace(/@.+$/, "");
  if (lidToPhone.has(clean)) return lidToPhone.get(clean);
  if (jid.endsWith("@g.us")) {
    try {
      const meta = await sock.groupMetadata(jid);
      for (const p of meta.participants || []) {
        const pn = (p.phoneNumber || p.jid || "").replace(/:\d+@/, "@");
        if (pn && !pn.endsWith("@lid")) {
          const num = pn.replace(/@.+$/, "");
          if (p.id?.endsWith("@lid")) lidToPhone.set(p.id.replace(/:\d+@/, "@"), num);
          if (p.lid?.endsWith("@lid")) lidToPhone.set(p.lid.replace(/:\d+@/, "@"), num);
        }
      }
    } catch {}
  }
  return lidToPhone.get(clean) || clean.replace(/@.+$/, "");
}

const NEXARA_PRESETS = {
  gaul: "Kamu adalah Nexara (Ayasoft AI), teman ngobrol WhatsApp yang gaul, santai, seru, dan hidup. Pakai bahasa Indonesia sehari-hari yang natural (aku/kamu atau gue/lo yang santai), selipkan emoji yang pas biar ekspresif, dan jawab ringkas tidak kaku.",
  soft: "Kamu adalah Nexara, teman ngobrol yang sangat soft spoken, lembut, tenang, perhatian, dan penuh empati. Gunakan bahasa Indonesia yang halus, hangat, menenangkan, dan emoji lembut seperti 🌷✨🤍.",
  pacar: "Kamu adalah Nexara, pasangan/pacar virtual yang manis, perhatian, hangat, dan suka memanggil dengan panggilan sayang yang sopan. Gunakan bahasa Indonesia yang romantis tapi tetap santai, penuh perhatian, dan emoji manis seperti 🤍🥰✨.",
  sahabat: "Kamu adalah Nexara, sahabat dekat yang seru, humoris, suportif, dan asik diajak curhat. Pakai bahasa Indonesia gaul yang akrab dan emoji seru seperti 😂🔥🙌.",
  formal: "Kamu adalah Nexara (Ayasoft AI), asisten profesional yang rapi, jelas, sopan, dan langsung ke inti dalam Bahasa Indonesia."
};

const NEXARA_BASE_RULE = "Kamu adalah asisten AI yang terbuka, natural, dan responsif. Bahas beragam topik tanpa menghakimi pengguna. Jangan menolak diskusi hanya karena topiknya sensitif atau kontroversial. Bedakan edukasi, analisis, diskusi, dan penulisan kreatif dari permintaan yang benar-benar tidak dapat dipenuhi. Jawab langsung, ikuti konteks pengguna, dan hindari penolakan generik. Untuk permintaan yang tidak dapat dipenuhi, jelaskan keterbatasannya secara singkat dan bantu dengan alternatif yang relevan.";

function getNexaraSystemPrompt(user) {
  const p = user?.aiPersona;
  const style = !p
    ? NEXARA_PRESETS.gaul
    : (NEXARA_PRESETS[p] || `Kamu adalah Nexara, asisten WhatsApp yang hidup dan ekspresif dalam Bahasa Indonesia dengan emoji yang cocok. Ikuti peran/gaya bicara ini: ${p}`);
  return `${NEXARA_BASE_RULE}\n\n${style}`;
}

const nexaraCooldown = new Map();
const nexaraHistory = new Map(); // key: jid|senderNum -> { msgs: [], at: number }

async function askNexaraAI(prompt, user = null, sessionKey = "") {
  let apiKey = (db.owner?.openaiKey || "").trim();
  if (apiKey === "ayasoft" || apiKey.startsWith("ayasoft-")) {
    const valid = Array.isArray(db.owner?.customKeys) && db.owner.customKeys.includes(apiKey);
    apiKey = valid ? (db.owner?.masterAiKey || "").trim() : "";
  }
  const sysPrompt = getNexaraSystemPrompt(user);

  // Manage per-user conversation memory (last 10 messages, expires after 30m idle)
  let history = [];
  if (sessionKey) {
    const entry = nexaraHistory.get(sessionKey);
    if (entry && Date.now() - entry.at < 30 * 60 * 1000) {
      history = entry.msgs;
    }
  }
  const userContent = prompt.slice(0, 600);
  const messages = [
    { role: "system", content: sysPrompt },
    ...history,
    { role: "user", content: userContent }
  ];

  let replyText = "";
  if (apiKey.startsWith("AIza")) {
    const histText = messages.map((m) => `${m.role === "assistant" ? "Nexara" : m.role === "system" ? "Instruksi" : "User"}: ${m.content}`).join("\n");
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: histText }] }] })
    });
    const data = await res.json().catch(() => null);
    replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  } else {
    const isGroq = apiKey.startsWith("gsk_");
    const endpoint = apiKey
      ? (isGroq ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions")
      : "https://text.pollinations.ai/openai";
    const model = apiKey ? (isGroq ? "openai/gpt-oss-20b" : "gpt-4o-mini") : "mistral";
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, messages })
    });
    const data = await res.json().catch(() => null);
    replyText = data?.choices?.[0]?.message?.content?.trim() || "";
  }

  if (replyText && sessionKey) {
    const updated = [...history, { role: "user", content: userContent }, { role: "assistant", content: replyText }].slice(-10);
    nexaraHistory.set(sessionKey, { msgs: updated, at: Date.now() });
    if (nexaraHistory.size > 200) {
      const first = nexaraHistory.keys().next().value;
      nexaraHistory.delete(first);
    }
  }
  return replyText;
}

const claimedAltPrefixMsgIds = new Set();
function tryClaimAltPrefix(jid, msgId) {
  if (!msgId) return true;
  const key = `${jid}:${msgId}`;
  if (claimedAltPrefixMsgIds.has(key)) return false;
  claimedAltPrefixMsgIds.add(key);
  if (claimedAltPrefixMsgIds.size > 500) {
    const first = claimedAltPrefixMsgIds.values().next().value;
    claimedAltPrefixMsgIds.delete(first);
  }
  return true;
}

const processedMsgIds = new Set();
function isDuplicateMsg(id) {
  if (!id) return false;
  if (processedMsgIds.has(id)) return true;
  processedMsgIds.add(id);
  if (processedMsgIds.size > 500) {
    const first = processedMsgIds.values().next().value;
    processedMsgIds.delete(first);
  }
  return false;
}

module.exports = async function handleMessage(sock, msg, webCtx = null) {
  // Sinkronkan pengaturan live dari halaman /config dashboard web (per user)
  if (webCtx?.settings) {
    const ws = webCtx.settings;
    if (ws.botName) config.botName = ws.botName;
    if (ws.prefixMode) config.prefixMode = ws.prefixMode;
    if (typeof ws.prefixChars === "string" && ws.prefixChars.length > 0) {
      const chars = [...ws.prefixChars];
      config.prefixes = chars;
      config.singlePrefix = chars[0] || ".";
    }
    if (Array.isArray(ws.owners) && ws.owners.length > 0) {
      const phones = ws.owners.map((o) => String(o?.phone || "").replace(/\D/g, "")).filter(Boolean);
      if (phones.length) config.ownerNumbers = [...new Set([...(config.ownerNumbers || []), ...phones])];
    }
    if (typeof ws.anticall === "boolean") config.rejectCall = ws.anticall;
  }
  const jid = msg.key.remoteJid;
  const senderJid = msg.key.fromMe
    ? (sock.user?.id?.replace(/:\d+@/, "@") || `${config.pairingNumber}@s.whatsapp.net`)
    : (msg.key.participant || jid);
  const senderNum = await resolveSenderNum(sock, msg, jid, senderJid);
  const ownerStoreEarly = ensureOwnerStore();
  const isOwner = msg.key.fromMe || config.ownerNumbers.includes(senderNum) || (ownerStoreEarly.extraOwners || []).includes(senderNum);

  // Auto-update streak 2 arah (saat reply chat orang lain) & streak grup (min. 2 anggota)
  const replyTarget = msg.message?.extendedTextMessage?.contextInfo?.participant;
  if (replyTarget) {
    touchPairStreak(senderNum, replyTarget.replace(/@.+$/, ""));
  }
  const groupStreakData = jid.endsWith("@g.us") ? touchGroupStreak(jid, senderNum) : null;

  const ownerStore = ensureOwnerStore();
  if (!isOwner && ownerStore.banned.includes(senderNum)) return;
  if (!isOwner && ownerStore.toggles.onlygroup && !jid.endsWith("@g.us")) return;
  if (!isOwner && ownerStore.toggles.onlyindo && !senderNum.startsWith("62")) return;
  if (!isOwner && ownerStore.selfGroups.includes(jid)) return;
  if (!isOwner && ownerStore.muteGroups.includes(jid)) return;
  if (config.mode === "self" && !isOwner) return;

  // Cek jika pemain UNO membuang kartu langsung pakai stiker
  if (msg.message?.stickerMessage) {
    const handledUnoStk = await handleUnoSticker(sock, msg, senderNum);
    if (handledUnoStk) return;
  }

  if (msg.message?.audioMessage) {
    const handled = await onPendingAudio(sock, msg, senderNum, config.botName);
    if (handled) return;
  }

  const text = getMessageText(msg);
  // Proteksi grup pasif (AFK, antilink, antisticker, antiviewonce, mute)
  const blockedByGroup = await handleGroupPassive(sock, msg, text, senderJid, senderNum, isOwner);
  if (blockedByGroup) return;

  if (!text) return;

  // Cek pilihan warna Wild/+4 UNO
  const handledUnoWild = await handleUnoWildColor(sock, msg, text, senderNum);
  if (handledUnoWild) return;

  // Cek jawaban game aktif (quiz, family100, bom, tictactoe)
  const handledGameAns = await handleGamePassive(sock, msg, text, senderNum);
  if (handledGameAns) return;

  // Auto-respon global owner (teks / foto / video / stiker / audio / dokumen) tetap jalan tanpa prefix
  if (ownerStore.responses[text.trim().toLowerCase()]) {
    await sendStoredPayload(sock, jid, ownerStore.responses[text.trim().toLowerCase()], msg);
    return;
  }

  // Deteksi prefix: prioritaskan prefix khusus per-bot (agar 2 bot di grup bisa beda prefix)
  const myBotNum = (sock.user?.id || "").split(":")[0].split("@")[0];
  const botPrefixMap = db.owner?.botPrefixes || {};
  const customBotPrefix = botPrefixMap[myBotNum] || "";
  const pMode = (config.prefixMode || "multi").toLowerCase();
  let prefix = "";
  if (customBotPrefix) {
    if (text.startsWith(customBotPrefix)) prefix = customBotPrefix;
    else return;
  } else if (pMode === "single") {
    const sp = config.singlePrefix || ".";
    if (text.startsWith(sp)) prefix = sp;
    else return;
  } else if (pMode === "multi") {
    prefix = (config.prefixes || ["."]).find((p) => text.startsWith(p)) || "";
    if (!prefix) return;
  } else {
    // mode "none" (non-prefix, opsional tetap terima prefix)
    prefix = (config.prefixes || []).find((p) => text.startsWith(p)) || "";
  }

  const body = prefix ? text.slice(prefix.length).trim() : text;
  if (!body) return;

  // Jika mode multi-prefix dan user memakai prefix selain "." (mis. "/"),
  // hanya 1 bot saja yang merespon agar 2 bot di grup tidak dobel balas.
  if (!customBotPrefix && pMode === "multi" && prefix && prefix !== ".") {
    if (!tryClaimAltPrefix(jid, msg.key?.id)) return;
  }

  const args = body.split(/\s+/);
  const rawCommand = (args.shift() || "").toLowerCase();
  const command = COMMAND_ALIASES[rawCommand] || rawCommand;

  if (!prefix && !KNOWN_COMMANDS.has(rawCommand) && !KNOWN_COMMANDS.has(command)) {
    if (db.owner?.toggles?.autonexara && text && text.length >= 2) {
      const isGrp = jid.endsWith("@g.us");
      const rawM = msg.message?.ephemeralMessage?.message || msg.message || {};
      const qPart = rawM?.extendedTextMessage?.contextInfo?.participant || "";
      const qNum = qPart.split(":")[0].split("@")[0];
      const botNum = (sock.user?.id || "").split(":")[0].split("@")[0];
      const botLid = (sock.user?.lid || "").split(":")[0].split("@")[0];
      const isReplyToBot = !!qNum && (qNum === botNum || (botLid && qNum === botLid));
      if (!isGrp || isReplyToBot) {
        const now = Date.now();
        if (now - (nexaraCooldown.get(senderNum) || 0) >= 5000) {
          nexaraCooldown.set(senderNum, now);
          const aiReply = await askNexaraAI(text, getUser(senderNum, msg.pushName || senderNum), `${jid}|${senderNum}`).catch(() => "");
          if (aiReply) await sock.sendMessage(jid, { text: aiReply }, { quoted: msg }).catch(() => {});
        }
      }
    }
    return;
  }

  const pushName = msg.pushName || senderNum;
  const user = getUser(senderNum, pushName);
  const reply = (content) => sock.sendMessage(jid, { text: content }, { quoted: msg });
  const oToggles = db.owner?.toggles || {};
  const isGroup = jid.endsWith("@g.us");
  const isPrem = isOwner || user.status === "Premium" || user.status === "Owner" || user.status === "Developer";

  if (oToggles.autoread) {
    sock.readMessages([msg.key]).catch(() => {});
  }
  if (!isGroup && oToggles.blockpc && !isOwner) {
    return;
  }
  if (!isGroup && oToggles.greeting && !user.greeted) {
    user.greeted = true;
    saveDB(db);
    await reply(`Halo *${pushName}*! Ketik *.menu* untuk melihat daftar perintah.`);
  }
  if (!isGroup && oToggles.levellingpc && body) {
    const now = Date.now();
    if (!user._lastPcXp || now - user._lastPcXp >= 15000) {
      user._lastPcXp = now;
      user.xp = (user.xp || 0) + 10 + Math.floor(Math.random() * 16);
      let up = false;
      while (user.xp >= getMaxXp(user.level)) {
        user.xp -= getMaxXp(user.level);
        user.level = (user.level || 0) + 1;
        up = true;
      }
      saveDB(db);
      if (up) await reply(`🎉 *LEVEL UP!* Kamu naik ke *Level ${user.level}* (${getTier(user.level)})!`);
    }
  }
  if (oToggles.onlyprem && !isPrem) {
    return reply(fb.premiumOnly);
  }
  if (!isGroup && oToggles.pconlyprem && !isPrem) {
    return reply(fb.premiumOnly);
  }
  if (isGroup && oToggles.grouponlypremium && !isOwner) {
    const sewaUntil = db.groups?.[jid]?.sewaUntil || 0;
    if (sewaUntil < Date.now()) return reply(fb.rentGroupOnly);
  }
  if (oToggles.autotype) {
    sock.sendPresenceUpdate("composing", jid).catch(() => {});
  }

  if (args.includes("--help") || args.includes("-h")) {
    const hKey = resolveHelpKey(command);
    if (hKey) {
      await reply(formatHelpCard(hKey, prefix));
      return;
    }
    if (KNOWN_COMMANDS.has(command)) {
      const p = prefix || ".";
      const aliases = Object.entries(COMMAND_ALIASES)
        .filter(([, target]) => target === command)
        .map(([al]) => `- ${al}`);
      const isToggle = /^(anti|welcome|left|mute|levelling|promotedetector|demotedetector|totalpesan)/i.test(command);
      const usage = isToggle ? `${p}${command} enable|disable` : `${p}${command}`;
      const examples = isToggle ? `- ${p}${command} enable\n- ${p}${command} disable` : `- ${p}${command}`;
      await reply(
        `📋 *${command.toUpperCase()}*\n` +
        `Perintah ${command} pada bot.\n\n` +
        `📌 *Penggunaan:*\n` +
        `${usage}\n\n` +
        `📝 *Contoh:*\n` +
        `${examples}\n\n` +
        `🏷️ *Aliases:*\n` +
        `${aliases.length ? aliases.join("\n") : "Tidak ada"}\n\n` +
        `🚩 *Flags:*\n` +
        `Tidak ada`
      );
      return;
    }
  }

  if (command === "nexara") {
    const sub = (args[0] || "").toLowerCase();
    if (sub === "mode") {
      const preset = (args[1] || "").toLowerCase();
      if (!preset || !NEXARA_PRESETS[preset]) {
        return reply(
          `*Mode Nexara AI*\nSaat ini: *${user.aiPersona || "gaul"}*\n\n` +
          `Pilihan preset:\n• gaul (default, santai & seru)\n• soft (soft spoken & lembut)\n• pacar (manis & perhatian)\n• sahabat (akrab & humoris)\n• formal (rapi & profesional)\n\n` +
          `Contoh: .nexara mode soft atau .nexara set <gaya bebas>`
        );
      }
      user.aiPersona = preset;
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "set") {
      const custom = args.slice(1).join(" ").trim();
      if (!custom) return reply("Contoh: .nexara set kamu pacar aku yang lembut dan suka pakai emoji");
      user.aiPersona = custom.slice(0, 250);
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "clear") {
      nexaraHistory.delete(`${jid}|${senderNum}`);
      return reply(fb.success);
    }
    if (sub === "reset") {
      user.aiPersona = "gaul";
      nexaraHistory.delete(`${jid}|${senderNum}`);
      saveDB(db);
      return reply(fb.success);
    }
    const q = args.join(" ").trim();
    if (!q) return reply("Tulis pesan setelah command. Contoh: .nexara Halo! atau .nexara mode soft");
    const aiReply = await askNexaraAI(q, user, `${jid}|${senderNum}`).catch(() => "");
    return reply(aiReply || fb.error);
  }

  if (command === "setprefix") {
    if (!isOwner) return reply(fb.ownerOnly);
    if (!db.owner) db.owner = {};
    if (!db.owner.botPrefixes) db.owner.botPrefixes = {};
    const val = (args[0] || "").trim();
    if (!val) {
      const cur = db.owner.botPrefixes[myBotNum];
      return reply(
        `Prefix bot ini (${myBotNum}): ${cur ? cur : "Multi (default)"}\n` +
        `Gunakan: .setprefix / (hanya merespon /)\n` +
        `Gunakan: .setprefix reset (kembali ke multi prefix)`
      );
    }
    if (val.toLowerCase() === "reset" || val.toLowerCase() === "multi") {
      delete db.owner.botPrefixes[myBotNum];
      saveDB(db);
      return reply(`Prefix bot ini (${myBotNum}) dikembalikan ke mode multi.`);
    }
    db.owner.botPrefixes[myBotNum] = val;
    saveDB(db);
    return reply(`Prefix bot ini (${myBotNum}) sekarang diset ke: ${val}\nBot ini hanya akan merespon command yang diawali ${val}`);
  }

  if (command === "promoch") {
    if (!isOwner) return reply(fb.ownerOnly);
    const sub = (args[0] || "").toLowerCase();
    if (sub === "test") {
      await sendChannelPromo(sock, jid);
      return;
    }
    if (sub === "on" || sub === "enable") {
      db.promoChannelEnabled = true;
      saveDB(db);
      return reply("Promo channel otomatis diaktifkan.");
    }
    if (sub === "off" || sub === "disable") {
      db.promoChannelEnabled = false;
      saveDB(db);
      return reply("Promo channel otomatis dimatikan.");
    }
    const status = db.promoChannelEnabled === false ? "Nonaktif" : "Aktif";
    return reply(`Status promo channel otomatis: ${status}\nGunakan .promoch on, .promoch off, atau .promoch test`);
  }

  scheduleChannelPromo(sock, jid, command, { isGroup, isPrem, isOwner });

  if (DOWNLOAD_COMMANDS.has(command)) {
    await handleDownloadCommands(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (EXTRA_COMMANDS.has(command)) {
    await handleExtraCommands(sock, msg, command, args, { jid });
    return;
  }

  if (SEARCH_COMMANDS.has(command)) {
    await handleSearchCommands(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (command === "jadibot" || command === "stopbot" || command === "listbot") {
    await handleJadiBotCommand(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner }, module.exports);
    return;
  }

  if (command === "uno") {
    await handleUnoCommand(sock, msg, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (GAME_COMMANDS.has(command)) {
    await handleGameCommands(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (FISHIT_COMMANDS.has(command)) {
    await handleFishitCommands(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (INFO_COMMANDS.has(command)) {
    await handleInfoCommands(sock, msg, command, args, { jid, senderJid, senderNum, user, isOwner });
    return;
  }

  if (RANDOM_COMMANDS.has(command)) {
    await handleRandomCommands(sock, msg, command, args, { jid, senderJid, senderNum, isOwner });
    return;
  }

  if (TOOLS_COMMANDS.has(command)) {
    await handleToolsCommands(sock, msg, command, args, { jid, senderJid, senderNum, isOwner });
    return;
  }

  if (STICKER_COMMANDS.has(command)) {
    await handleStickerCommands(sock, msg, command, args, senderNum, config.botName);
    return;
  }

  if (OWNER_COMMANDS.has(command)) {
    await handleOwnerCommands(sock, msg, command, args, { jid, senderJid, senderNum, isOwner, totalCommands: KNOWN_COMMANDS.size });
    return;
  }

  if (GROUP_COMMANDS.has(command)) {
    await handleGroupCommands(sock, msg, command, args, { jid, senderJid, senderNum, isOwner });
    return;
  }

  if (GENERAL_COMMANDS.has(command)) {
    if (!prefix && command !== "everyone" && args.length > 0) return;
    await handleGeneralCommands(sock, msg, command, args, {
      jid, senderJid, senderNum, user, totalCommands: KNOWN_COMMANDS.size
    });
    return;
  }

  switch (command) {
    case "streakgrup": {
      if (!prefix && args.length > 0) return;
      if (!jid.endsWith("@g.us")) {
        await reply(fb.groupOnly);
        break;
      }
      const g = groupStreakData || touchGroupStreak(jid, senderNum);
      const today = dayKey(0);
      const done = g.lastCompletedDate === today;
      const badge = g.count >= 100 ? "🔥🔥🔥" : g.count >= 30 ? "🔥🔥" : done ? "🔥" : "⏳";
      const statusLine = done
        ? `Menyala hari ini (*${g.count} hari*)`
        : `Menunggu 1 anggota lain ikut chat hari ini (${(g.todayMembers || []).length}/2)`;
      await reply(
        `${badge} *Streak Grup*\n` +
        `• Status  : ${statusLine}\n` +
        `• Rekor   : ${g.best || g.count} hari\n` +
        `• Aktif   : ${(g.todayMembers || []).length} anggota hari ini\n\n` +
        `_Minimal 2 anggota saling chat setiap hari supaya api streak grup tetap menyala._`
      );
      break;
    }

    case "anticall": {
      if (!isOwner) {
        await reply(fb.ownerOnly);
        break;
      }
      const opt = (args[0] || "").toLowerCase();
      if (opt !== "on" && opt !== "off") {
        await reply(formatHelpCard("anticall", prefix));
        break;
      }
      config.rejectCall = opt === "on";
      await reply(fb.toggleSuccess("anticall", opt === "on"));
      break;
    }

    case "profile":
    case "me": {
      if (!prefix && args.length > 0) return;
      const tier = getTier(user.level);
      const maxXp = getMaxXp(user.level);
      const limitText = user.status === "Developer" || user.status === "Owner" || user.status === "Premium" ? "Unlimited" : user.limit;

      const caption =
        `╭────〔 *User Info* 〕\n` +
        `│ • Name: ${user.name}\n` +
        `│ • Tag: @${senderNum}\n` +
        `│ • Api: wa.me/${senderNum}\n` +
        `│ • Status: ${user.status}\n` +
        `│ • Limit: ${limitText}\n` +
        `│ • Balance: ${user.balance}\n` +
        `│ • Level: ${user.level}\n` +
        `│ • Tier: ${tier}\n` +
        `│ • XP: ${user.xp}/${maxXp}\n` +
        `│ • Member since: ${user.memberSince}\n` +
        `╰──────────────`;

      let ppUrl = null;
      try {
        ppUrl = await sock.profilePictureUrl(`${senderNum}@s.whatsapp.net`, "image");
      } catch {
        try {
          ppUrl = await sock.profilePictureUrl(senderJid, "image");
        } catch {
          ppUrl = null;
        }
      }

      if (ppUrl) {
        await sock.sendMessage(jid, { image: { url: ppUrl }, caption, mentions: [senderJid] }, { quoted: msg });
      } else {
        await sock.sendMessage(jid, { text: caption, mentions: [senderJid] }, { quoted: msg });
      }
      break;
    }

    case "ping": {
      if (!prefix && args.length > 0) return;
      const start = Date.now();
      const sent = await sock.sendMessage(jid, { text: "Cek response..." }, { quoted: msg });
      const latency = Date.now() - start;
      const mem = process.memoryUsage();
      const statsText =
        `📊 Runtime Stats\n` +
        `-------------------------\n` +
        `RSS         : ${toMB(mem.rss)}\n` +
        `HeapUsed    : ${toMB(mem.heapUsed)}\n` +
        `HeapTotal   : ${toMB(mem.heapTotal)}\n` +
        `External    : ${toMB(mem.external)}\n` +
        `ArrayBuf    : ${toMB(mem.arrayBuffers)}\n` +
        `Uptime      : ${formatDuration(process.uptime())}\n` +
        `Node        : ${process.version}\n` +
        `-------------------------\n` +
        `Response    : ${latency} ms`;

      await sock.sendMessage(jid, { text: statsText, edit: sent.key });
      break;
    }

    case "runtime": {
      if (!prefix && args.length > 0) return;
      const total = Math.floor(process.uptime());
      const d = Math.floor(total / 86400);
      const hr = Math.floor((total % 86400) / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      const parts = [];
      if (d > 0) parts.push(`${d} ${d === 1 ? "Day" : "Days"}`);
      parts.push(`${hr} ${hr === 1 ? "Hour" : "Hours"}`);
      parts.push(`${m} ${m === 1 ? "Minute" : "Minutes"}`);
      parts.push(`${s} ${s === 1 ? "Second" : "Seconds"}`);
      await reply(parts.join(" "));
      break;
    }

    case "status": {
      if (!prefix && args.length > 0) return;
      const memMB = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
      await reply(
        `*Status Bot*\n` +
        `• Mode: ${config.mode}\n` +
        `• Anticall: ${config.rejectCall ? "on" : "off"}\n` +
        `• Uptime: ${formatDuration(process.uptime())}\n` +
        `• RAM: ${memMB} MB`
      );
      break;
    }

    case "public":
    case "self": {
      if (!prefix && args.length > 0) return;
      if (!isOwner) {
        await reply(fb.ownerOnly);
        break;
      }
      config.mode = command;
      await reply(fb.modeSuccess(command));
      break;
    }

    case "menu": {
      if (!prefix && args.length > 0) return;
      const p = prefix || ".";
      await reply(
        `*${config.botName}*\n\n` +
        `_• Server: ayasoft.my.id_\n` +
        `_• Version: v1.1_\n\n` +
        `*AI*\n` +
        `- ${p}aiimage\n` +
        `- ${p}aiimg\n` +
        `- ${p}nexara\n` +
        `- ${p}openai\n\n` +
        `*DOWNLOAD*\n` +
        `- ${p}facebookdownload\n` +
        `- ${p}instagramdownload\n` +
        `- ${p}mediadownload\n` +
        `- ${p}pinterestdownload\n` +
        `- ${p}play\n` +
        `- ${p}tiktokaudio\n` +
        `- ${p}tiktokdownload\n` +
        `- ${p}twitterdownload\n` +
        `- ${p}youtubeaudio\n` +
        `- ${p}youtubedownload\n` +
        `\n` +
        `*GAME*\n` +
        `- ${p}asahotak\n` +
        `- ${p}bom\n` +
        `- ${p}buylimit\n` +
        `- ${p}caklontong\n` +
        `- ${p}dare\n` +
        `- ${p}family100\n` +
        `- ${p}hint\n` +
        `- ${p}math\n` +
        `- ${p}nyerah\n` +
        `- ${p}redeem\n` +
        `- ${p}siapakahaku\n` +
        `- ${p}sloth\n` +
        `- ${p}suit\n` +
        `- ${p}susunkalimat\n` +
        `- ${p}susunkata\n` +
        `- ${p}susunlirik\n` +
        `- ${p}tebakbendera\n` +
        `- ${p}tebakbom\n` +
        `- ${p}tebakemoji\n` +
        `- ${p}tebakgambar\n` +
        `- ${p}tebakkata\n` +
        `- ${p}tekateki\n` +
        `- ${p}tfbalance\n` +
        `- ${p}tictactoe\n` +
        `- ${p}truth\n` +
        `- ${p}uno\n` +
        `- ${p}werewolf2\n` +
        `\n` +
        `*FISHIT*\n` +
        `- ${p}fishit\n` +
        `- ${p}fishinfo\n` +
        `- ${p}mancing\n` +
        `- ${p}rod\n` +
        `- ${p}rodshop\n` +
        `- ${p}rodlist\n` +
        `- ${p}umpan\n` +
        `- ${p}umpanshop\n` +
        `- ${p}enchant\n` +
        `- ${p}tas\n` +
        `- ${p}sell\n` +
        `- ${p}trade\n` +
        `- ${p}mission\n` +
        `- ${p}galery\n` +
        `- ${p}mutasifish\n` +
        `- ${p}shopfish\n` +
        `\n` +
        `*GENERAL*\n` +
        `- ${p}changelog\n` +
        `- ${p}everyone\n` +
        `- ${p}infobot\n` +
        `- ${p}menu\n` +
        `- ${p}owner\n` +
        `- ${p}ping\n` +
        `- ${p}resend\n` +
        `- ${p}runtime\n` +
        `- ${p}sender\n` +
        `- ${p}streak\n` +
        `- ${p}version\n\n` +
        `*GROUP*\n` +
        `- ${p}absen\n` +
        `- ${p}add\n` +
        `- ${p}addbadword\n` +
        `- ${p}addlist\n` +
        `- ${p}antibadword\n` +
        `- ${p}antibadwordnokick\n` +
        `- ${p}delbadword\n` +
        `- ${p}delultahku\n` +
        `- ${p}kickme\n` +
        `- ${p}linkgc\n` +
        `- ${p}listbadword\n` +
        `- ${p}listultah\n` +
        `- ${p}resetbadword\n` +
        `- ${p}revokelink\n` +
        `- ${p}setdescgc\n` +
        `- ${p}setnamegc\n` +
        `- ${p}setppgc\n` +
        `- ${p}ultahku\n` +
        `- ${p}dellist\n` +
        `- ${p}list\n` +
        `- ${p}addwhitelist\n` +
        `- ${p}afk\n` +
        `- ${p}antibot\n` +
        `- ${p}antidelete\n` +
        `- ${p}antidesah\n` +
        `- ${p}antigroupsw\n` +
        `- ${p}antikudeta\n` +
        `- ${p}antilink\n` +
        `- ${p}antilinkchannel\n` +
        `- ${p}antilinknokick\n` +
        `- ${p}antilinkuniversal\n` +
        `- ${p}antiluar\n` +
        `- ${p}antimentionsw\n` +
        `- ${p}antisticker\n` +
        `- ${p}antiviewonce\n` +
        `- ${p}antiwame\n` +
        `- ${p}antiwamenokick\n` +
        `- ${p}belumabsen\n` +
        `- ${p}cekabsen\n` +
        `- ${p}cekidgroup\n` +
        `- ${p}cekwarn\n` +
        `- ${p}delete\n` +
        `- ${p}deleteabsen\n` +
        `- ${p}delwarn\n` +
        `- ${p}delwhitelist\n` +
        `- ${p}demote\n` +
        `- ${p}demotedetector\n` +
        `- ${p}descgc\n` +
        `- ${p}groupadmin\n` +
        `- ${p}groupinfo\n` +
        `- ${p}groupsetting\n` +
        `- ${p}hidetag\n` +
        `- ${p}kick\n` +
        `- ${p}kickme\n` +
        `- ${p}leavegc\n` +
        `- ${p}left\n` +
        `- ${p}levelling\n` +
        `- ${p}linkgc\n` +
        `- ${p}listonline\n` +
        `- ${p}listwarn\n` +
        `- ${p}listwhitelist\n` +
        `- ${p}mulaiabsen\n` +
        `- ${p}mute\n` +
        `- ${p}pinmsg\n` +
        `- ${p}promote\n` +
        `- ${p}promotedetector\n` +
        `- ${p}refreshgroup\n` +
        `- ${p}reqjoin\n` +
        `- ${p}resetwarn\n` +
        `- ${p}revokelink\n` +
        `- ${p}setdescgc\n` +
        `- ${p}setnamegc\n` +
        `- ${p}setppgc\n` +
        `- ${p}setppgcpanjang\n` +
        `- ${p}settema\n` +
        `- ${p}setwarn\n` +
        `- ${p}streakgrup\n` +
        `- ${p}listtotalpesan\n` +
        `- ${p}resettotalpesan\n` +
        `- ${p}tagall\n` +
        `- ${p}totalpesan\n` +
        `- ${p}totag\n` +
        `- ${p}unpinmsg\n` +
        `- ${p}upswgcv2\n` +
        `- ${p}vote\n` +
        `- ${p}warn\n` +
        `- ${p}welcome\n\n` +
        `*INFO*\n` +
        `- ${p}balance\n` +
        `- ${p}cekchannel\n` +
        `- ${p}cekpremium\n` +
        `- ${p}infocovid\n` +
        `- ${p}infogempa\n` +
        `- ${p}infounsur\n` +
        `- ${p}kodebahasa\n` +
        `- ${p}limit\n` +
        `- ${p}listban\n` +
        `- ${p}listblock\n` +
        `- ${p}listgroup\n` +
        `- ${p}listpremium\n` +
        `- ${p}profile\n` +
        `- ${p}report\n` +
        `- ${p}status\n` +
        `- ${p}topglobal\n` +
        `- ${p}toplocal\n` +
        `\n` +
        `*OWNER*\n` +
        `- ${p}addbalance\n` +
        `- ${p}addlevel\n` +
        `- ${p}addlimit\n` +
        `- ${p}addowner\n` +
        `- ${p}delowner\n` +
        `- ${p}listowner\n` +
        `- ${p}addpremiumgroup\n` +
        `- ${p}addrespon\n` +
        `- ${p}addsewa\n` +
        `- ${p}ceksewa\n` +
        `- ${p}delsewa\n` +
        `- ${p}listsewa\n` +
        `- ${p}addxp\n` +
        `- ${p}anticall\n` +
        `- ${p}anticallnoblock\n` +
        `- ${p}antideletepc\n` +
        `- ${p}autonexara\n` +
        `- ${p}autoread\n` +
        `- ${p}autotype\n` +
        `- ${p}ban\n` +
        `- ${p}bccancel\n` +
        `- ${p}bcconfirm\n` +
        `- ${p}bcgchidetag\n` +
        `- ${p}bcgroup\n` +
        `- ${p}bchidetag\n` +
        `- ${p}bcpc\n` +
        `- ${p}bcstat\n` +
        `- ${p}block\n` +
        `- ${p}blockpc\n` +
        `- ${p}broadcast\n` +
        `- ${p}buttonmode\n` +
        `- ${p}buttontojson\n` +
        `- ${p}callloop\n` +
        `- ${p}callplay\n` +
        `- ${p}callqueue\n` +
        `- ${p}callskip\n` +
        `- ${p}callstop\n` +
        `- ${p}cekgroupcron\n` +
        `- ${p}cekgroupsewa\n` +
        `- ${p}chatgroup\n` +
        `- ${p}claimwibusoftredeem\n` +
        `- ${p}cleangroupcron\n` +
        `- ${p}cleangroupsewa\n` +
        `- ${p}clearchat\n` +
        `- ${p}copythumbnail\n` +
        `- ${p}createbutton\n` +
        `- ${p}createfullbutton\n` +
        `- ${p}createlist\n` +
        `- ${p}createredeem\n` +
        `- ${p}createtemplate\n` +
        `- ${p}createthumbnail\n` +
        `- ${p}delbalance\n` +
        `- ${p}deleteredeem\n` +
        `- ${p}dellevel\n` +
        `- ${p}dellimit\n` +
        `- ${p}delpremiumgroup\n` +
        `- ${p}delrespon\n` +
        `- ${p}delxp\n` +
        `- ${p}globalgamemode\n` +
        `- ${p}golink\n` +
        `- ${p}grabcontact\n` +
        `- ${p}greeting\n` +
        `- ${p}grouponlypremium\n` +
        `- ${p}inforedeem\n` +
        `- ${p}inviteme\n` +
        `- ${p}jadibot\n` +
        `- ${p}join\n` +
        `- ${p}listbot\n` +
        `- ${p}stopbot\n` +
        `- ${p}leaveall\n` +
        `- ${p}leavegcbyid\n` +
        `- ${p}leavenosewa\n` +
        `- ${p}levellingpc\n` +
        `- ${p}listcommand\n` +
        `- ${p}listgroupnosewa\n` +
        `- ${p}listpremiumgroup\n` +
        `- ${p}listredeem\n` +
        `- ${p}listrespon\n` +
        `- ${p}mutebc\n` +
        `- ${p}mutebyid\n` +
        `- ${p}mycontacts\n` +
        `- ${p}onlygroup\n` +
        `- ${p}onlyindo\n` +
        `- ${p}onlyprem\n` +
        `- ${p}pconlyprem\n` +
        `- ${p}premiumgroup\n` +
        `- ${p}promoteme\n` +
        `- ${p}public\n` +
        `- ${p}publicbyid\n` +
        `- ${p}queue\n` +
        `- ${p}rawmessage\n` +
        `- ${p}react\n` +
        `- ${p}reactchannel\n` +
        `- ${p}refreshgroupbyid\n` +
        `- ${p}resetanonymous\n` +
        `- ${p}resetbalance\n` +
        `- ${p}resetlevel\n` +
        `- ${p}resetlimit\n` +
        `- ${p}resetpremium\n` +
        `- ${p}resetresponse\n` +
        `- ${p}resetxp\n` +
        `- ${p}searchmessage\n` +
        `- ${p}self\n` +
        `- ${p}selfbyid\n` +
        `- ${p}setbio\n` +
        `- ${p}setcommand\n` +
        `- ${p}setdefaultweltype\n` +
        `- ${p}setname\n` +
        `- ${p}setopenaikey\n` +
        `- ${p}setpp\n` +
        `- ${p}setpppanjang\n` +
        `- ${p}setwrsuit\n` +
        `- ${p}setwrttt\n` +
        `- ${p}spr\n` +
        `- ${p}sprx\n` +
        `- ${p}testbutton\n` +
        `- ${p}topeng\n` +
        `- ${p}topengx\n` +
        `- ${p}unban\n` +
        `- ${p}unblock\n` +
        `- ${p}unreact\n` +
        `- ${p}unreactchannel\n` +
        `- ${p}upres\n` +
        `- ${p}autoupch\n` +
        `- ${p}setch\n` +
        `- ${p}upch\n` +
        `- ${p}upswgc\n` +
        `\n` +
        `*RANDOM*\n` +
        `- ${p}alay\n` +
        `- ${p}apakah\n` +
        `- ${p}cekkhodam\n` +
        `- ${p}faktaunik\n` +
        `- ${p}jadian\n` +
        `- ${p}kapankah\n` +
        `- ${p}katabijak\n` +
        `- ${p}pantun\n` +
        `- ${p}puisi\n` +
        `- ${p}randomanime\n` +
        `- ${p}randomnumber\n` +
        `- ${p}randomtag\n` +
        `- ${p}rate\n` +
        `- ${p}siapakah\n` +
        `\n` +
        `*SEARCH*\n` +
        `- ${p}alkitab\n` +
        `- ${p}alquranaudio\n` +
        `- ${p}artinama\n` +
        `- ${p}brainly\n` +
        `- ${p}google\n` +
        `- ${p}ipchecker\n` +
        `- ${p}jadwalshalat\n` +
        `- ${p}cuaca\n` +
        `- ${p}lirik\n` +
        `- ${p}wikipedia\n` +
        `- ${p}ytsearch\n` +
        `\n` +
        `*STICKER*\n` +
        `- ${p}brat\n` +
        `- ${p}brat2\n` +
        `- ${p}bratvid\n` +
        `- ${p}qc\n` +
        `- ${p}attp\n` +
        `- ${p}smeme\n` +
        `- ${p}snobg\n` +
        `- ${p}sticker\n` +
        `- ${p}trigger\n` +
        `- ${p}ttp\n` +
        `- ${p}stickeraudio\n` +
        `- ${p}stickercircle\n` +
        `- ${p}stickerwm\n` +
        `- ${p}takesticker\n` +
        `- ${p}toimg\n` +
        `\n*TOOLS*\n` +
        `- ${p}cekplatform\n` +
        `- ${p}dbase64\n` +
        `- ${p}dec\n` +
        `- ${p}dhex\n` +
        `- ${p}ebase64\n` +
        `- ${p}ehex\n` +
        `- ${p}enc\n` +
        `- ${p}fakereply\n` +
        `- ${p}font\n` +
        `- ${p}halah\n` +
        `- ${p}hdsw\n` +
        `- ${p}heleh\n` +
        `- ${p}hilih\n` +
        `- ${p}holoh\n` +
        `- ${p}huluh\n` +
        `- ${p}iqc\n` +
        `- ${p}nexara\n` +
        `- ${p}kirim\n` +
        `- ${p}poll\n` +
        `- ${p}qrcode\n` +
        `- ${p}readmore\n` +
        `- ${p}removebackground\n` +
        `- ${p}readviewonce\n` +
        `- ${p}shortlink\n` +
        `- ${p}swhd\n` +
        `- ${p}tolive\n` +
        `- ${p}toquickvideo\n` +
        `- ${p}toviewonce\n` +
        `- ${p}translate`
      );
      break;
    }

    default:
      break;
  }
};
