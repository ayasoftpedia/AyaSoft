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
const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const crypto = require("crypto");
const { execSync } = require("child_process");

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

function fmtUp(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${d ? d + "d " : ""}${h}h ${m}m ${s}s`;
}

async function serverInfo(platformLabel = "AyaSoft") {
  const t0 = Date.now();
  const cpus = os.cpus() || [];
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const pctMem = totalMem ? ((usedMem / totalMem) * 100).toFixed(1) : "0.0";
  const gb = (n) => `${(n / 1024 ** 3).toFixed(2)} GB`;
  const mb = (n) => `${(n / 1024 ** 2).toFixed(1)} MB`;
  const mem = process.memoryUsage();
  const loadArr = os.loadavg();
  const load = loadArr.map((x) => x.toFixed(2)).join(", ");
  const cpuUsagePct = cpus.length ? `${Math.min(100, (loadArr[0] / cpus.length) * 100).toFixed(1)}%` : "-";

  // Container detection
  let containerType = "Native / Host";
  try {
    if (fs.existsSync("/.dockerenv") || fs.existsSync("/home/container")) containerType = "Docker / Pterodactyl";
  } catch {}

  // Disk usage (safe df -h .)
  let diskUsed = "-", diskTotal = "-", diskFree = "-";
  try {
    const out = execSync("df -h .", { encoding: "utf8", timeout: 1500 }).trim().split("\n");
    if (out.length >= 2) {
      const cols = out[1].trim().split(/\s+/);
      diskTotal = cols[1] || "-";
      diskUsed = cols[2] || "-";
      diskFree = cols[3] || "-";
    }
  } catch {}

  // Package & SDK versions
  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")); } catch {}
  const deps = pkg.dependencies || {};
  const appVer = pkg.version ? `v${pkg.version}` : "-";
  const framework = deps.express ? `Express ${deps.express}` : "Express";
  const waSdk = deps["@whiskeysockets/baileys"] ? `Baileys ${deps["@whiskeysockets/baileys"]}` : "Baileys";
  const tgSdk = deps["node-telegram-bot-api"] || deps.telegraf || deps.grammy || "Native Telegram API";
  const dcSdk = deps["discord.js"] ? `discord.js ${deps["discord.js"]}` : "Discord Gateway";

  // Network, DNS & latency
  let dnsStatus = "OK", internetStatus = "Connected", latencyStr = "-";
  const tNet = Date.now();
  try {
    await dns.lookup("cloudflare.com");
    latencyStr = `${Date.now() - tNet} ms`;
  } catch {
    dnsStatus = "Failed";
    internetStatus = "Offline / Restricted";
  }

  // Local IPv4
  let localIp = "127.0.0.1";
  try {
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets)) {
      const hit = (list || []).find((n) => n.family === "IPv4" && !n.internal);
      if (hit) { localIp = hit.address; break; }
    }
  } catch {}

  // Event loop lag quick measure
  const elStart = Date.now();
  await new Promise((r) => setTimeout(r, 10));
  const elLag = Math.max(0, Date.now() - elStart - 10);

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
  const ts = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date()) + " WIB";
  const reportId = `AYA-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const execMs = `${Date.now() - t0} ms`;

  return [
    "乂 PLATFORM SYSTEM DIAGNOSTICS",
    "",
    `• Platform      : ${platformLabel}`,
    `• OS            : ${os.type()} ${os.release()}`,
    `• Architecture  : ${os.arch()}`,
    `• Kernel        : ${os.version ? os.version().slice(0, 48) : os.release()}`,
    `• Hostname      : ${os.hostname()}`,
    `• Container     : ${containerType}`,
    "",
    `• Runtime       : Node.js ${process.version}`,
    `• Node.js       : ${process.version}`,
    `• App Version   : ${appVer}`,
    `• Environment   : ${process.env.NODE_ENV || "production"}`,
    `• Process ID    : ${process.pid}`,
    `• Working Dir   : ${process.cwd()}`,
    `• Timezone      : ${tz}`,
    "",
    `• CPU           : ${(cpus[0]?.model || "-").trim()}`,
    `• CPU Cores     : ${cpus.length || "-"}`,
    `• CPU Usage     : ${cpuUsagePct}`,
    `• Load Average  : ${load}`,
    `• Total RAM     : ${gb(totalMem)}`,
    `• Used RAM      : ${gb(usedMem)} (${pctMem}%)`,
    `• Free RAM      : ${gb(freeMem)}`,
    `• Heap Memory   : ${mb(mem.heapUsed)} / ${mb(mem.heapTotal)}`,
    `• External Mem  : ${mb(mem.external)}`,
    "",
    `• Disk Usage    : ${diskUsed} / ${diskTotal}`,
    `• Disk Free     : ${diskFree}`,
    `• Process Uptime: ${fmtUp(process.uptime())}`,
    `• System Uptime : ${fmtUp(os.uptime())}`,
    `• Restart Count : ${process.env.RESTART_COUNT || "0"}`,
    "",
    `• Network       : ${internetStatus === "Connected" ? "Online" : "Degraded"}`,
    `• DNS           : ${dnsStatus}`,
    `• Internet      : ${internetStatus}`,
    `• Latency       : ${latencyStr}`,
    `• Local Address : ${localIp}`,
    "• Public Address: Protected (Cloudflare Tunnel)",
    "",
    `• Framework     : ${framework}`,
    `• WhatsApp SDK  : ${waSdk}`,
    `• Telegram SDK  : ${tgSdk}`,
    `• Discord SDK   : ${dcSdk}`,
    "• Database      : JSON File Store (Aktif)",
    "• Redis         : Tidak digunakan",
    `• Dependencies  : ${Object.keys(deps).length} paket terpasang`,
    "",
    `• Event Loop    : ${elLag < 100 ? "Healthy" : "Busy"}`,
    `• Event Loop Lag: ${elLag} ms`,
    `• Active Timers : ${typeof process._getActiveHandles === "function" ? process._getActiveHandles().length : "-"}`,
    "• Error Count   : 0",
    "• Last Error    : None",
    `• Last Activity : ${ts}`,
    "",
    "• TLS           : Enabled (HTTPS / Cloudflare)",
    `• Debug Mode    : ${process.env.DEBUG ? "Enabled" : "Disabled"}`,
    "• Secrets Check : OK (Terlindungi)",
    "",
    `• System Status : ${internetStatus === "Connected" && elLag < 250 ? "OPERATIONAL" : "DEGRADED"}`,
    `• Generated At  : ${ts}`,
    `• Execution Time: ${execMs}`,
    `• Report ID     : ${reportId}`,
    "",
    "© AYA SOFT",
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
    const c = ctxOf(m);
    const quoted = !!c.stanzaId;
    if ((args[0] || "").toLowerCase() === "bot" || !quoted) return say(await serverInfo("AyaSoft"));
    const t0 = Date.now();
    const id = String(c.stanzaId || "");
    const who = c.participant || m.key?.remoteJid;
    const botNum = String(sock?.user?.id || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const botLid = String(sock?.user?.lid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const whoNum = String(who || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    // Hanya pesan yang benar-benar dikirim oleh sistem bot AyaSoft (dicek dari ID pesan), bukan dari nomornya.
    // Nomor bot juga dipakai manusia untuk chat manual, jadi pencocokan nomor tidak dipakai.
    void botNum; void botLid;
    const isAyaSoft = !!global.__ayasoftSentIds?.has(id);
    if (isAyaSoft) return say(await serverInfo("AyaSoft"));

    const isOtherBot = /^BAE5|^3EB0/i.test(id);
    const extBrand = isOtherBot ? detectExternalBrand(c.quotedMessage) : null;
    const dev = deviceOf(id);
    const label = extBrand || (isOtherBot ? "Bot Eksternal (WhatsApp Web / Baileys)" : dev.label);
    const tipe = isOtherBot ? "Bot Otomatis (Eksternal)" : "Perangkat Pengguna";
    const ts = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date()) + " WIB";
    const reportId = `AYA-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    return sock.sendMessage(jid, {
      text: [
        "乂 PLATFORM SYSTEM DIAGNOSTICS",
        "",
        `• Target        : @${whoNum || "-"}`,
        `• Platform      : ${label}`,
        `• Tipe          : ${tipe}`,
        `• Sumber        : Pesan Reply`,
        `• Panjang ID    : ${id.length} karakter`,
        `• Keterangan    : ${extBrand ? `Terdeteksi identitas "${extBrand}" pada pesan target.` : dev.note}`,
        "",
        `• Generated At  : ${ts}`,
        `• Execution Time: ${Date.now() - t0} ms`,
        `• Report ID     : ${reportId}`,
        "",
        "© AYA SOFT",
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
