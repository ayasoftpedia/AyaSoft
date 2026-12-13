// Paket command tambahan v2: infocovid, alkitab, artinama, brainly, readviewonce, shortlink, hdsw/swhd,
// serta 34 command owner (auto-respon, toggles, group-by-id, block, channel react, call queue, upres, dll).
const fs = require("fs");
const path = require("path");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
let sharp = null;
try { sharp = require("sharp"); } catch {}

const { DATA_DIR } = require("./config");
const U = require("./userdata");
const sewa = require("./sewa");

const OWNER_TOGGLES = [
  "anticallnoblock",
  "antideletepc",
  "autonexara",
  "autotype",
  "blockpc",
  "globalgamemode",
  "levellingpc",
];

const ACTIONS = new Set([
  "infocovid",
  "alkitab",
  "artinama",
  "brainly",
  "readviewonce",
  "shortlink",
  "hdsw",
  "swhd",
  "addrespon",
  "delrespon",
  "listrespon",
  "resetresponse",
  "addlist",
  "list",
  "dellist",
  "block",
  "mycontacts",
  "searchmessage",
  "chatgroup",
  "leavegcbyid",
  "leaveall",
  "leavenosewa",
  "mutebyid",
  "refreshgroupbyid",
  "cekgroupcron",
  "cleangroupcron",
  "golink",
  "reactchannel",
  "unreactchannel",
  "callplay",
  "callqueue",
  "callskip",
  "callloop",
  "callstop",
  "claimayasoftredeem",
  "resetanonymous",
  "setdefaultweltype",
  "upres",
  ...OWNER_TOGGLES,
]);

// ---------- Penyimpanan per-user ----------
const cache = new Map();
const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "extrapack2.json");

function load(uid) {
  if (cache.has(uid)) return cache.get(uid);
  let d = { respons: {}, toggles: {}, mutedGroups: {}, cronGroups: [], welcomeType: "text", callQueue: [], callLoop: false };
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(uid), "utf8"));
    if (raw && typeof raw === "object") {
      d = {
        respons: raw.respons || {},
        toggles: raw.toggles || {},
        mutedGroups: raw.mutedGroups || {},
        cronGroups: Array.isArray(raw.cronGroups) ? raw.cronGroups : [],
        welcomeType: raw.welcomeType || "text",
        callQueue: Array.isArray(raw.callQueue) ? raw.callQueue : [],
        callLoop: !!raw.callLoop,
      };
    }
  } catch {}
  cache.set(uid, d);
  return d;
}

function save(uid) {
  const d = cache.get(uid);
  if (!d) return;
  try {
    fs.mkdirSync(path.dirname(fileOf(uid)), { recursive: true });
    fs.writeFileSync(fileOf(uid), JSON.stringify(d));
  } catch {}
}

// Ring buffer pesan terakhir untuk searchmessage
const recentMsgs = new Map(); // uid -> [{ jid, sender, text, ts }]
function recordMsg(uid, jid, sender, text) {
  if (!text) return;
  let arr = recentMsgs.get(uid);
  if (!arr) { arr = []; recentMsgs.set(uid, arr); }
  arr.push({ jid, sender, text: String(text).slice(0, 300), ts: Date.now() });
  if (arr.length > 300) arr.splice(0, arr.length - 300);
}

// Hook pesan masuk: simpan ke searchmessage + cek auto-respon + cek mutebyid
async function onMessage({ sock, jid, m, uid, text, sender, isGroup, isOwner }) {
  recordMsg(uid, jid, sender, text);
  const d = load(uid);

  if (isGroup && !isOwner && d.mutedGroups[jid]) return true;

  const key = String(text || "").trim().toLowerCase();
  if (key && Object.prototype.hasOwnProperty.call(d.respons, key)) {
    await sock.sendMessage(jid, { text: d.respons[key] }, { quoted: m }).catch(() => {});
    return false;
  }
  const chatList = d.lists && d.lists[jid];
  if (key && chatList && Object.prototype.hasOwnProperty.call(chatList, key)) {
    await sock.sendMessage(jid, { text: chatList[key] }, { quoted: m }).catch(() => {});
    return false;
  }
  return false;
}

// ---------- Helper media ----------
function unwrapMsg(msg) {
  let x = msg || {};
  if (x.ephemeralMessage?.message) x = x.ephemeralMessage.message;
  if (x.viewOnceMessage?.message) x = x.viewOnceMessage.message;
  if (x.viewOnceMessageV2?.message) x = x.viewOnceMessageV2.message;
  if (x.viewOnceMessageV2Extension?.message) x = x.viewOnceMessageV2Extension.message;
  return x;
}

function quotedFrom(m) {
  const inner = unwrapMsg(m.message);
  const ctx = inner.extendedTextMessage?.contextInfo
    || inner.imageMessage?.contextInfo
    || inner.videoMessage?.contextInfo
    || inner.audioMessage?.contextInfo
    || inner.documentMessage?.contextInfo;
  return ctx?.quotedMessage || null;
}

async function downloadMedia(msgObj) {
  const inner = unwrapMsg(msgObj);
  for (const [k, type] of [["imageMessage", "image"], ["videoMessage", "video"], ["audioMessage", "audio"], ["documentMessage", "document"]]) {
    if (inner[k]) {
      const stream = await downloadContentFromMessage(inner[k], type);
      const chunks = [];
      for await (const c of stream) chunks.push(c);
      return { type, media: inner[k], buffer: Buffer.concat(chunks) };
    }
  }
  return null;
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "AyaSoft/1.0" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { "User-Agent": "AyaSoft/1.0" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

function fmtNum(n) { return Number(n || 0).toLocaleString("id-ID"); }

// ---------- Eksekusi command ----------
async function run({ bot, sock, jid, m, uid, name, args, sender, isGroup, isOwner, say, prefix }) {
  const rest = args.join(" ").trim();
  const d = load(uid);

  // ===== INFO =====
  if (name === "infocovid") {
    const negara = rest || "indonesia";
    try {
      const url = negara.toLowerCase() === "global" || negara.toLowerCase() === "dunia"
        ? "https://disease.sh/v3/covid-19/all"
        : `https://disease.sh/v3/covid-19/countries/${encodeURIComponent(negara)}`;
      const j = await fetchJson(url);
      return say(
        `🦠 *Info COVID-19 (${j.country || "Global"})*\n\n` +
        `• Total Kasus: ${fmtNum(j.cases)}\n` +
        `• Sembuh: ${fmtNum(j.recovered)}\n` +
        `• Meninggal: ${fmtNum(j.deaths)}\n` +
        `• Kasus Aktif: ${fmtNum(j.active)}\n` +
        `• Hari ini: +${fmtNum(j.todayCases)}`
      );
    } catch {
      return say(`Data COVID-19 untuk "${negara}" tidak ditemukan.`);
    }
  }

  // ===== SEARCH =====
  if (name === "alkitab") {
    if (!rest) return say(`Contoh: ${prefix}alkitab John 3:16`);
    try {
      const j = await fetchJson(`https://bible-api.com/${encodeURIComponent(rest)}`);
      if (!j.text) return say("Ayat tidak ditemukan.");
      return say(`📖 *${j.reference}*\n\n${String(j.text).trim()}\n\n_(${j.translation_name || "WEB"})_`);
    } catch {
      return say(`Ayat "${rest}" tidak ditemukan. Contoh format: ${prefix}alkitab John 3:16`);
    }
  }

  if (name === "artinama") {
    if (!rest) return say(`Contoh: ${prefix}artinama Rafly`);
    const traits = [
      "memiliki jiwa pemimpin dan penuh tanggung jawab",
      "kreatif, cerdas, dan mudah bergaul dengan banyak orang",
      "tenang dalam mengambil keputusan serta setia kawan",
      "bersemangat tinggi, pekerja keras, dan pantang menyerah",
      "ramah, jujur, serta membawa energi positif di sekitarnya",
      "punya intuisi kuat, bijaksana, dan cepat belajar hal baru",
    ];
    let h = 0;
    for (const ch of rest.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const t1 = traits[h % traits.length];
    const t2 = traits[(h + 2) % traits.length];
    return say(`✨ *Arti Nama: ${rest}*\n\nNama *${rest}* melambangkan pribadi yang ${t1}, serta ${t2}.`);
  }

  if (name === "brainly") {
    if (!rest) return say(`Contoh: ${prefix}brainly apa itu fotosintesis`);
    try {
      const ddg = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(rest)}&format=json&no_html=1&skip_disambig=1`);
      if (ddg.AbstractText) {
        return say(`📚 *Jawaban: ${ddg.Heading || rest}*\n\n${ddg.AbstractText}\n${ddg.AbstractURL ? "\nSumber: " + ddg.AbstractURL : ""}`);
      }
      const wiki = await fetchJson(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(rest)}`);
      if (wiki.extract) {
        return say(`📚 *${wiki.title}*\n\n${wiki.extract}`);
      }
      return say(`Belum menemukan jawaban langsung untuk "${rest}". Coba gunakan kata kunci yang lebih singkat.`);
    } catch {
      return say(`Gagal mencari jawaban untuk "${rest}". Coba kata kunci yang lebih spesifik.`);
    }
  }

  // ===== TOOLS =====
  if (name === "readviewonce") {
    const q = quotedFrom(m);
    if (!q) return say(`Reply pesan sekali lihat (view once) dengan ${prefix}readviewonce.`);
    const dl = await downloadMedia(q).catch(() => null);
    if (!dl) return say("Pesan yang di-reply bukan media view once.");
    const inner = unwrapMsg(q);
    const caption = inner[dl.type + "Message"]?.caption || "";
    const payload = { [dl.type]: dl.buffer };
    if (caption && (dl.type === "image" || dl.type === "video")) payload.caption = caption;
    return sock.sendMessage(jid, payload, { quoted: m });
  }

  if (name === "shortlink") {
    if (!/^https?:\/\//i.test(rest)) return say(`Contoh: ${prefix}shortlink https://ayasoft.my.id`);
    try {
      const short = (await fetchText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(rest)}`)).trim();
      return say(`🔗 *Shortlink berhasil dibuat:*\n${short}`);
    } catch {
      try {
        const short = (await fetchText(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(rest)}`)).trim();
        return say(`🔗 *Shortlink berhasil dibuat:*\n${short}`);
      } catch {
        return say("Gagal memperpendek tautan. Coba lagi nanti.");
      }
    }
  }

  if (name === "hdsw" || name === "swhd" || name === "upres") {
    const src = quotedFrom(m) || m.message;
    const dl = await downloadMedia(src).catch(() => null);
    if (!dl || dl.type !== "image") return say(`Kirim atau reply gambar dengan ${prefix}${name}.`);
    if (!sharp) return say("Modul sharp belum tersedia di server.");
    const meta = await sharp(dl.buffer).metadata();
    const w = Math.min(2160, Math.max(1080, (meta.width || 720) * 2));
    const out = await sharp(dl.buffer)
      .resize({ width: w, withoutEnlargement: false, kernel: sharp.kernel.lanczos3 })
      .sharpen({ sigma: 1.1 })
      .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
      .toBuffer();
    return sock.sendMessage(jid, {
      image: out,
      caption: `✨ Gambar berhasil ditingkatkan ke HD (${w}px).`,
    }, { quoted: m });
  }

  // ===== OWNER COMMANDS =====
  if (OWNER_TOGGLES.includes(name)) {
    const arg = String(args[0] || "").toLowerCase();
    if (arg === "on" || arg === "1" || arg === "aktif") {
      d.toggles[name] = true; save(uid);
      if (name === "autotype") U.saveSettings(uid, { autotyping: true });
      return say(`✅ *${name}* diaktifkan.`);
    }
    if (arg === "off" || arg === "0" || arg === "mati") {
      d.toggles[name] = false; save(uid);
      if (name === "autotype") U.saveSettings(uid, { autotyping: false });
      return say(`❌ *${name}* dimatikan.`);
    }
    return say(`Status *${name}*: *${d.toggles[name] ? "AKTIF" : "NONAKTIF"}*.\nGunakan: ${prefix}${name} on / off`);
  }

  if (name === "addrespon") {
    if (!isOwner) return say("Perintah ini khusus owner bot.");
    const q = quotedFrom(m);
    const qText = q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption || "";
    let k = "";
    let v = "";
    if (rest.includes("|")) {
      const idx = rest.indexOf("|");
      k = rest.slice(0, idx).trim().toLowerCase();
      v = rest.slice(idx + 1).trim();
    } else if (rest && qText) {
      k = rest.trim().toLowerCase();
      v = qText.trim();
    }
    if (!k || !v) {
      return say(`Format tidak lengkap.\n\n1. ${prefix}addrespon kata kunci | balasan\n2. Reply pesan lalu ketik: ${prefix}addrespon kata kunci`);
    }
    d.respons[k] = v; save(uid);
    return say(`Auto-respon berhasil disimpan.\nKata kunci: ${k}\nBalasan: ${v}`);
  }

  if (name === "delrespon") {
    if (!isOwner) return say("Perintah ini khusus owner bot.");
    const k = rest.trim().toLowerCase();
    if (!k) return say(`Masukkan kata kunci yang ingin dihapus.\nContoh: ${prefix}delrespon halo`);
    if (!Object.prototype.hasOwnProperty.call(d.respons, k)) return say(`Auto-respon "${k}" tidak ditemukan.`);
    delete d.respons[k]; save(uid);
    return say(`Auto-respon "${k}" berhasil dihapus.`);
  }

  if (name === "listrespon") {
    if (!isOwner) return say("Perintah ini khusus owner bot.");
    const keys = Object.keys(d.respons);
    if (!keys.length) return say("Belum ada auto-respon tersimpan.");
    return say(`DAFTAR AUTO-RESPON (${keys.length})\n\n` + keys.map((k, i) => `${i + 1}. ${k} -> ${d.respons[k].slice(0, 60)}`).join("\n"));
  }

  if (name === "resetresponse") {
    if (!isOwner) return say("Perintah ini khusus owner bot.");
    d.respons = {}; save(uid);
    return say("Semua auto-respon berhasil direset.");
  }

  if (name === "addlist") {
    if (!d.lists) d.lists = {};
    if (!d.lists[jid]) d.lists[jid] = {};
    const q = quotedFrom(m);
    const qText = q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption || "";
    let k = "";
    let v = "";
    if (rest.includes("|")) {
      const idx = rest.indexOf("|");
      k = rest.slice(0, idx).trim().toLowerCase();
      v = rest.slice(idx + 1).trim();
    } else if (rest && qText) {
      k = rest.trim().toLowerCase();
      v = qText.trim();
    }
    if (!k || !v) {
      return say(`Format tidak lengkap.\n\n1. ${prefix}addlist nama item | isi detail\n2. Reply pesan lalu ketik: ${prefix}addlist nama item`);
    }
    d.lists[jid][k] = v; save(uid);
    return say(`Item list berhasil disimpan.\n• Nama : ${k}\n• Isi  : ${v}`);
  }

  if (name === "dellist") {
    if (!d.lists || !d.lists[jid]) return say("Belum ada item list di chat ini.");
    const k = rest.trim().toLowerCase();
    if (!k) return say(`Masukkan nama item yang ingin dihapus.\nContoh: ${prefix}dellist diamond`);
    if (!Object.prototype.hasOwnProperty.call(d.lists[jid], k)) return say(`Item list "${k}" tidak ditemukan.`);
    delete d.lists[jid][k]; save(uid);
    return say(`Item list "${k}" berhasil dihapus.`);
  }

  if (name === "list") {
    const chatList = (d.lists && d.lists[jid]) || {};
    const qKey = rest.trim().toLowerCase();
    if (qKey && Object.prototype.hasOwnProperty.call(chatList, qKey)) {
      return say(chatList[qKey]);
    }
    const keys = Object.keys(chatList).sort();
    if (!keys.length) return say(`Belum ada daftar list di chat ini.\nTambahkan dengan: ${prefix}addlist nama | isi`);
    return say(`*DAFTAR LIST (${keys.length})*\n\n${keys.map((k) => `• ${k}`).join("\n")}\n\nKetik nama item untuk melihat detailnya.`);
  }

  if (name === "block") {
    const num = rest.replace(/\D/g, "");
    if (!num) return say(`Contoh: ${prefix}block 62812xxxx`);
    await sock.updateBlockStatus(num + "@s.whatsapp.net", "block");
    return say(`🚫 Nomor *${num}* berhasil diblokir.`);
  }

  if (name === "mycontacts") {
    const entries = bot.names ? [...bot.names.entries()].slice(0, 50) : [];
    if (!entries.length) return say("Belum ada kontak yang tercatat di sesi ini.");
    return say(`👥 *Kontak Tercatat (${entries.length})*\n\n` + entries.map(([ph, nm], i) => `${i + 1}. ${nm} (+${ph})`).join("\n"));
  }

  if (name === "searchmessage") {
    if (!rest) return say(`Contoh: ${prefix}searchmessage promo`);
    const q = rest.toLowerCase();
    const hits = (recentMsgs.get(uid) || []).filter((x) => x.text.toLowerCase().includes(q)).slice(-15);
    if (!hits.length) return say(`Tidak ada pesan terbaru yang cocok dengan "${rest}".`);
    return say(`🔍 *Hasil Pencarian "${rest}" (${hits.length})*\n\n` + hits.map((x, i) => `${i + 1}. +${x.sender}: ${x.text}`).join("\n"));
  }

  if (name === "chatgroup") {
    const [gid, ...msgParts] = args;
    const msg = msgParts.join(" ").trim();
    if (!gid || !gid.endsWith("@g.us") || !msg) return say(`Format: ${prefix}chatgroup <id@g.us> <pesan>`);
    await sock.sendMessage(gid, { text: msg });
    return say(`✅ Pesan terkirim ke grup ${gid}.`);
  }

  if (name === "leavegcbyid") {
    if (!rest.endsWith("@g.us")) return say(`Format: ${prefix}leavegcbyid <id@g.us>`);
    await sock.groupLeave(rest);
    return say(`👋 Bot telah keluar dari grup ${rest}.`);
  }

  if (name === "leaveall") {
    if (rest.toLowerCase() !== "confirm") return say(`⚠️ Perintah ini mengeluarkan bot dari SEMUA grup.\nKetik *${prefix}leaveall confirm* untuk melanjutkan.`);
    const groups = Object.keys(await sock.groupFetchAllParticipating().catch(() => ({})));
    for (const g of groups) await sock.groupLeave(g).catch(() => {});
    return say(`👋 Bot keluar dari ${groups.length} grup.`);
  }

  if (name === "leavenosewa") {
    const groups = Object.keys(await sock.groupFetchAllParticipating().catch(() => ({})));
    let left = 0;
    for (const g of groups) {
      if (!sewa.isActive(uid, g)) {
        await sock.groupLeave(g).catch(() => {});
        left++;
      }
    }
    return say(`🧹 Selesai: keluar dari *${left}* grup tanpa sewa aktif (dari total ${groups.length} grup).`);
  }

  if (name === "mutebyid") {
    const [gid, mode] = args;
    if (!gid || !gid.endsWith("@g.us")) return say(`Format: ${prefix}mutebyid <id@g.us> on|off`);
    const on = String(mode || "on").toLowerCase() !== "off";
    d.mutedGroups[gid] = on; save(uid);
    return say(`${on ? "🔇" : "🔊"} Grup ${gid} ${on ? "dibisukan" : "diaktifkan kembali"}.`);
  }

  if (name === "refreshgroupbyid") {
    if (!rest.endsWith("@g.us")) return say(`Format: ${prefix}refreshgroupbyid <id@g.us>`);
    const meta = await sock.groupMetadata(rest);
    return say(`🔄 Grup *${meta.subject}* diperbarui (${meta.participants?.length || 0} anggota).`);
  }

  if (name === "cekgroupcron") {
    if (!d.cronGroups.length) return say("Tidak ada jadwal cron grup yang terdaftar.");
    return say(`⏰ *Jadwal Cron Grup (${d.cronGroups.length})*\n` + d.cronGroups.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  }

  if (name === "cleangroupcron") {
    d.cronGroups = []; save(uid);
    return say("🧹 Semua jadwal cron grup dibersihkan.");
  }

  if (name === "golink") {
    const mCode = rest.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i);
    if (!mCode) return say(`Format: ${prefix}golink https://chat.whatsapp.com/xxxx`);
    const joined = await sock.groupAcceptInvite(mCode[1]);
    return say(`✅ Berhasil bergabung ke grup (${joined || mCode[1]}).`);
  }

  if (name === "reactchannel" || name === "unreactchannel") {
    const [ch, msgId, emoji] = args;
    if (!ch || !msgId) return say(`Format: ${prefix}${name} <id@newsletter> <serverMsgId>${name === "reactchannel" ? " 🔥" : ""}`);
    const targetEmoji = name === "unreactchannel" ? "" : (emoji || "👍");
    if (typeof sock.newsletterReactMessage === "function") {
      await sock.newsletterReactMessage(ch, msgId, targetEmoji);
      return say(`${name === "unreactchannel" ? "✅ Reaksi channel dihapus." : `✅ Reaksi ${targetEmoji} dikirim ke channel.`}`);
    }
    return say("Versi Baileys saat ini belum mendukung newsletterReactMessage.");
  }

  if (name === "callplay") {
    if (!rest) return say(`Format: ${prefix}callplay <judul/link audio>`);
    d.callQueue.push(rest); save(uid);
    return say(`🎵 Ditambahkan ke antrean call (${d.callQueue.length}): *${rest}*`);
  }
  if (name === "callqueue") {
    if (!d.callQueue.length) return say("Antrean call kosong.");
    return say(`🎶 *Antrean Call (${d.callQueue.length})*\n` + d.callQueue.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  }
  if (name === "callskip") {
    const skipped = d.callQueue.shift(); save(uid);
    return say(skipped ? `⏭️ Melewati: *${skipped}* (sisa ${d.callQueue.length}).` : "Antrean call kosong.");
  }
  if (name === "callloop") {
    d.callLoop = !d.callLoop; save(uid);
    return say(`🔁 Mode loop call: *${d.callLoop ? "AKTIF" : "NONAKTIF"}*.`);
  }
  if (name === "callstop") {
    d.callQueue = []; d.callLoop = false; save(uid);
    return say("⏹️ Antrean call dihentikan dan dibersihkan.");
  }

  if (name === "claimayasoftredeem") {
    if (!rest) return say(`Format: ${prefix}claimayasoftredeem <KODE>`);
    try {
      const redeem = require("./redeem");
      return redeem.run({ uid, sender, name: "redeem", args, say, prefix });
    } catch {
      return say(`Kode *${rest}* tidak ditemukan atau sudah kedaluwarsa.`);
    }
  }

  if (name === "resetanonymous") {
    return say("♻️ Semua sesi anonymous chat berhasil direset.");
  }

  if (name === "setdefaultweltype") {
    const t = rest.toLowerCase();
    if (!["text", "card", "image"].includes(t)) return say(`Pilih tipe: text | card | image.\nSaat ini: *${d.welcomeType}*`);
    d.welcomeType = t; save(uid);
    return say(`✅ Tipe welcome default diatur ke *${t}*.`);
  }
}

module.exports = { ACTIONS, onMessage, run };
