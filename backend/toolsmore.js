// Tools teks ringan (tanpa API dan tanpa library tambahan):
//  enc / dec           : teks <-> biner (01001000 ...)
//  ebase64 / dbase64   : encode / decode Base64
//  ehex / dhex         : encode / decode heksadesimal
//  halah heleh hilih holoh huluh : ganti semua vokal dengan a / e / i / o / u
//  readmore            : sisipkan "baca selengkapnya": readmore teks awal|teks tersembunyi
//  font                : ubah teks ke berbagai gaya huruf; font <nomor> <teks> untuk satu gaya
//  cekplatform         : perangkat pengirim pesan (Android/iOS/Web/Desktop), perkiraan dari pola ID pesan.
//                        Reply pesan orang lain untuk mengecek perangkatnya. "cekplatform bot" = info server bot.
// Teks diambil dari argumen, atau dari pesan yang di-reply kalau argumen kosong.
const os = require("os");

const ACTIONS = new Set([
  "enc", "dec", "ebase64", "dbase64", "ehex", "dhex",
  "halah", "heleh", "hilih", "holoh", "huluh",
  "readmore", "font", "cekplatform",
]);

const MAX_IN = 3000;
const ctxOf = (m) => m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
function inputText(m, args) {
  const direct = args.join(" ").trim();
  if (direct) return direct;
  const q = ctxOf(m).quotedMessage || {};
  return (q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || "").trim();
}

// ---------- font ----------
function blockMap(A, a, d) {
  return (ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(A + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(a + c - 97);
    if (d !== undefined && c >= 48 && c <= 57) return String.fromCodePoint(d + c - 48);
    return ch;
  };
}
const SMALL = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ";
const FONTS = [
  ["Bold", blockMap(0x1D5D4, 0x1D5EE, 0x1D7EC)],
  ["Italic", blockMap(0x1D608, 0x1D622)],
  ["Bold Italic", blockMap(0x1D468, 0x1D482)],
  ["Serif Bold", blockMap(0x1D400, 0x1D41A, 0x1D7CE)],
  ["Script", blockMap(0x1D4D0, 0x1D4EA)],
  ["Fraktur", blockMap(0x1D56C, 0x1D586)],
  ["Sans", blockMap(0x1D5A0, 0x1D5BA, 0x1D7E2)],
  ["Monospace", blockMap(0x1D670, 0x1D68A, 0x1D7F6)],
  ["Fullwidth", (ch) => { const c = ch.codePointAt(0); return c >= 33 && c <= 126 ? String.fromCodePoint(c + 0xFEE0) : ch; }],
  ["Bubble", (ch) => { const c = ch.codePointAt(0); if (c >= 65 && c <= 90) return String.fromCodePoint(0x24B6 + c - 65); if (c >= 97 && c <= 122) return String.fromCodePoint(0x24D0 + c - 97); if (c >= 49 && c <= 57) return String.fromCodePoint(0x2460 + c - 49); if (c === 48) return "⓪"; return ch; }],
  ["Small Caps", (ch) => { const c = ch.toLowerCase().codePointAt(0); return c >= 97 && c <= 122 ? SMALL[c - 97] : ch; }],
  ["Coret", (ch) => (ch === " " ? ch : ch + "\u0336")],
  ["Garis Bawah", (ch) => (ch === " " ? ch : ch + "\u0332")],
];
const applyFont = (f, text) => [...text].map(f).join("");

// Perkiraan perangkat dari pola ID pesan (kebiasaan tiap klien WhatsApp membuat ID).
function deviceOf(id) {
  id = String(id || "");
  if (/^BAE5/.test(id)) return { label: "Bot (Baileys)", note: "ID berawalan BAE5 lazim dipakai bot berbasis Baileys." };
  if (/^3EB0/.test(id) && (id.length === 22 || id.length === 40)) return { label: "WhatsApp Web / bot", note: "ID berawalan 3EB0 dipakai WhatsApp Web dan banyak bot." };
  if (/^3A.{18}$/.test(id)) return { label: "iOS (iPhone)", note: "ID 20 karakter berawalan 3A khas WhatsApp iOS." };
  if (/^3E.{20}$/.test(id)) return { label: "WhatsApp Web", note: "ID 22 karakter berawalan 3E khas WhatsApp Web." };
  if (/^(.{21}|.{32})$/.test(id)) return { label: "Android", note: "ID 21 atau 32 karakter khas WhatsApp Android." };
  if (/^(3F|.{18}$)/.test(id)) return { label: "Desktop (Windows/Mac)", note: "Pola ID khas aplikasi WhatsApp Desktop." };
  return { label: "Tidak diketahui", note: "Pola ID tidak cocok dengan perangkat yang dikenal." };
}

function serverInfo() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const pctMem = ((usedMem / totalMem) * 100).toFixed(1);
  const gb = (n) => (n / 1024 ** 3).toFixed(2);
  const mb = (n) => (n / 1024 ** 2).toFixed(1);
  const mem = process.memoryUsage();
  const up = process.uptime();
  const d = Math.floor(up / 86400);
  const h = Math.floor((up % 86400) / 3600);
  const mn = Math.floor((up % 3600) / 60);
  const s = Math.floor(up % 60);
  const load = os.loadavg().map((x) => x.toFixed(2)).join(", ");
  return [
    "╭──「 *AYASOFT SERVER INFO* 」",
    "│ • Platform  : *AyaSoft*",
    `│ • Hostname  : ${os.hostname()}`,
    `│ • OS        : ${os.type()} ${os.release()} (${os.arch()})`,
    `│ • CPU       : ${(cpus[0]?.model || "-").trim()} (${cpus.length} Core)`,
    `│ • Load Avg  : ${load}`,
    `│ • RAM       : ${gb(usedMem)} / ${gb(totalMem)} GB (${pctMem}%)`,
    `│ • Heap/RSS  : ${mb(mem.heapUsed)} MB / ${mb(mem.rss)} MB`,
    `│ • Runtime   : Node.js ${process.version}`,
    `│ • Uptime    : ${d ? d + "h " : ""}${h}j ${mn}m ${s}d`,
    "╰───────────────────────",
  ].join("\n");
}

function detectExternalBrand(q) {
  if (!q || typeof q !== "object") return null;
  const ctx = q.extendedTextMessage?.contextInfo || q.imageMessage?.contextInfo || q.videoMessage?.contextInfo || {};
  const ad = ctx.externalAdReply || {};
  const blob = [
    q.conversation,
    q.extendedTextMessage?.text,
    q.extendedTextMessage?.title,
    q.extendedTextMessage?.matchedText,
    q.imageMessage?.caption,
    q.videoMessage?.caption,
    q.buttonsMessage?.contentText,
    q.buttonsMessage?.footerText,
    q.templateMessage?.hydratedTemplate?.hydratedContentText,
    q.templateMessage?.hydratedTemplate?.hydratedFooterText,
    ad.title,
    ad.body,
    ad.sourceUrl,
  ].filter(Boolean).join(" ");

  if (!blob) return null;
  const known = [
    [/\bwibusoft\b/i, "Wibusoft"],
    [/\bpanelpedia\b/i, "PanelPedia"],
    [/\bnexara\b/i, "Nexara"],
    [/\bayasoft\b/i, "AyaSoft"],
    [/\bbotcahx\b/i, "Botcahx"],
    [/\bnaruya\b/i, "Naruya"],
    [/\belaina\b/i, "Elaina"],
  ];
  for (const [re, label] of known) {
    if (re.test(blob)) return label;
  }
  const urlMatch = blob.match(/https?:\/\/(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
  if (urlMatch) {
    const host = urlMatch[1].toLowerCase();
    if (!/(whatsapp\.com|wa\.me|youtube\.com|youtu\.be|tiktok\.com|instagram\.com|google\.com|github\.com)/i.test(host)) {
      const brand = host.split(".")[0];
      return `${brand.charAt(0).toUpperCase() + brand.slice(1)} (${host})`;
    }
  }
  return null;
}

async function run({ sock, jid, m, name, args, say, prefix }) {
  const p = prefix || ".";

  if (name === "cekplatform") {
    if ((args[0] || "").toLowerCase() === "bot") return say(serverInfo());
    const c = ctxOf(m);
    const quoted = !!c.stanzaId;
    const id = String(quoted ? c.stanzaId : m.key?.id || "");
    const who = quoted ? c.participant : m.key?.participant || m.key?.remoteJid;
    const botNum = String(sock?.user?.id || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const whoNum = String(who || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const isAyaSoft = !!(global.__ayasoftSentIds?.has(id) || (whoNum && (whoNum === botNum || global.__ayasoftBotPhones?.has(whoNum))));
    const isOtherBot = !isAyaSoft && /^BAE5|^3EB0/i.test(id);
    const extBrand = isOtherBot && quoted ? detectExternalBrand(c.quotedMessage) : null;
    const d = isAyaSoft
      ? { label: "AyaSoft" }
      : isOtherBot
        ? { label: extBrand || "WhatsApp Web / Bot (Baileys)" }
        : deviceOf(id);
    return sock.sendMessage(jid, {
      text: [
        "╭──「 *PLATFORM CHECKER* 」",
        `│ • Target    : @${whoNum || "-"}`,
        `│ • Platform  : *${d.label}*`,
        `│ • Sumber    : ${quoted ? "Pesan Reply" : "Pesan Langsung"}`,
        "╰───────────────────────",
      ].join("\n"),
      mentions: who ? [who] : [],
    }, { quoted: m });
  }

  if (name === "font") {
    // font <nomor> <teks>  |  font <teks>
    let n = null, rest = args;
    if (/^\d{1,2}$/.test(args[0] || "") && args.length > 1) { n = parseInt(args[0], 10); rest = args.slice(1); }
    const text = inputText(m, rest);
    if (!text) return say(`Tulis teks atau reply pesan.\nContoh: ${p}font halo dunia\nPilih satu gaya: ${p}font 2 halo dunia`);
    if (text.length > 300) return say("Teks maksimal 300 karakter untuk font.");
    if (n) {
      if (n < 1 || n > FONTS.length) return say(`Nomor gaya 1-${FONTS.length}.`);
      return say(applyFont(FONTS[n - 1][1], text));
    }
    return say(`*FONT* (pakai ${p}font <nomor> <teks> untuk satu gaya)\n\n${FONTS.map(([label, f], i) => `${i + 1}. ${label}\n${applyFont(f, text)}`).join("\n\n")}`);
  }

  if (name === "readmore") {
    const text = inputText(m, args);
    const [a, ...b] = text.split("|");
    if (!text || !b.length) return say(`Pisahkan bagian awal dan bagian tersembunyi dengan tanda |.\nContoh: ${p}readmore Judul|Isi panjang yang disembunyikan`);
    return sock.sendMessage(jid, { text: `${a.trim()}${"\u200E".repeat(4001)}${b.join("|").trim()}` }, { quoted: m });
  }

  // sisanya butuh teks masukan
  const text = inputText(m, args);
  if (!text) return say(`Tulis teks atau reply pesan.\nContoh: ${p}${name} halo dunia`);
  if (text.length > MAX_IN) return say(`Teks terlalu panjang (maksimal ${MAX_IN} karakter).`);

  switch (name) {
    case "enc":
      return say([...Buffer.from(text, "utf8")].map((b) => b.toString(2).padStart(8, "0")).join(" "));
    case "dec": {
      const bits = text.replace(/[^01]/g, "");
      if (!bits.length || bits.length % 8 !== 0 || /[^01\s]/.test(text)) return say("Format biner tidak valid. Pakai kelompok 8 digit 0/1, contoh: 01001000 01101001");
      return say(Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))).toString("utf8"));
    }
    case "ebase64":
      return say(Buffer.from(text, "utf8").toString("base64"));
    case "dbase64": {
      const clean = text.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) return say("Teks bukan Base64 yang valid.");
      return say(Buffer.from(clean.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    }
    case "ehex":
      return say(Buffer.from(text, "utf8").toString("hex"));
    case "dhex": {
      const clean = text.replace(/\s+/g, "").replace(/^0x/i, "");
      if (!clean || clean.length % 2 || /[^0-9a-f]/i.test(clean)) return say("Teks bukan heksadesimal yang valid (jumlah digit harus genap).");
      return say(Buffer.from(clean, "hex").toString("utf8"));
    }
    case "halah": case "heleh": case "hilih": case "holoh": case "huluh": {
      const v = name[1]; // halah -> a, heleh -> e, dst.
      return say(text.replace(/[aiueoAIUEO]/g, (c) => (c === c.toUpperCase() ? v.toUpperCase() : v)));
    }
    default:
      return;
  }
}

module.exports = { ACTIONS, run, _internal: { deviceOf } };
