// AyaSoft Command Pack: alias-routing ke handler inti + implementasi langsung untuk Tools, Random, Info, & Textmaker.
const pkg = require("../package.json");

const ALIAS_TO_CORE = {
  openai: "ai",
  nexara: "ai",
  autonexara: "autoai",
  aiimg: "aiimage",
  editimg: "aiedit",
  toanime: "ghibli",
  jadianime: "ghibli",
  voicejapan: "aivoice",
  facebook: "fb",
  igdl: "ig",
  igreel: "ig",
  igstory: "ig",
  igtv: "ig",
  tiktoknowm: "tiktok",
  tiktokwm: "tiktok",
  tiktokmusic: "tiktok",
  tiktokslidevideo: "tiktok",
  ytmp3: "youtube",
  ytmp4: "youtube",
  quickchat: "qc",
  removebackground: "removebg",
  upscale: "enhance",
  bratvideo: "bratgif",
  telestick: "stickertele",
  semojimix: "emojimix",
  imagetopdf: "doc2pdf",
  cekidff: "ffstalk",
  cekidml: "mlstalk",
  infogempa: "gempa",
  quotesanime: "animequote",
  randommeme: "meme",
  linkgc: "linkgroup",
  leavegc: "leave",
  setdescgc: "setdesc",
  setpp: "setppbot",
  promotedetector: "promotedetect",
  demotedetector: "demotedetect",
  cekpremium: "cekprem",
  listpremium: "listprem",
  antigroupsw: "antiswgroup",
  antilinkchannel: "antilinkch",
  autotype: "autotyping",
  claimwibusoftredeem: "claimayasoftredeem",
};

const TEXTMAKER_STYLES = {
  avangers: ["#0f172a", "#3b82f6", "#f8fafc"],
  batman: ["#09090b", "#facc15", "#fef08a"],
  bear: ["#271c19", "#d97706", "#fef3c7"],
  bisnissign: ["#0f172a", "#38bdf8", "#e0f2fe"],
  blackpink: ["#09090b", "#f472b6", "#fce7f3"],
  blankpink: ["#09090b", "#f472b6", "#fce7f3"],
  bokeh: ["#1e1b4b", "#a855f7", "#f5d0fe"],
  cartoon: ["#1e3a8a", "#fbbf24", "#ffffff"],
  cloud: ["#0284c7", "#7dd3fc", "#ffffff"],
  colorneon: ["#09090b", "#22d3ee", "#f472b6"],
  deadpool: ["#18181b", "#ef4444", "#ffffff"],
  digitalglitch: ["#020617", "#06b6d4", "#f43f5e"],
  dropwater: ["#0c4a6e", "#38bdf8", "#e0f2fe"],
  fflogo: ["#18181b", "#f97316", "#fef08a"],
  firework: ["#0f172a", "#f59e0b", "#fde68a"],
  glitch: ["#09090b", "#22d3ee", "#ec4899"],
  glow: ["#0f172a", "#6366f1", "#e0e7ff"],
  graffiti: ["#18181b", "#10b981", "#fef08a"],
  greenneon: ["#052e16", "#22c55e", "#dcfce7"],
  halloween: ["#1c1917", "#f97316", "#ffedd5"],
  holo: ["#1e1b4b", "#38bdf8", "#f0abfc"],
  lightglow: ["#0f172a", "#60a5fa", "#ffffff"],
  magma: ["#1c1917", "#ef4444", "#fde047"],
  marvel: ["#7f1d1d", "#ef4444", "#ffffff"],
  narutologo: ["#18181b", "#fb923c", "#fef08a"],
  neon: ["#09090b", "#818cf8", "#e0e7ff"],
  neonlight: ["#09090b", "#38bdf8", "#f0f9ff"],
  pencil: ["#f8fafc", "#334155", "#0f172a"],
  phlogo: ["#09090b", "#f59e0b", "#ffffff"],
  pubglogo: ["#18181b", "#eab308", "#fef9c3"],
  sand: ["#78350f", "#f59e0b", "#fef3c7"],
  sky: ["#0369a1", "#38bdf8", "#ffffff"],
  spacetext: ["#020617", "#8b5cf6", "#e0e7ff"],
  thor: ["#0f172a", "#38bdf8", "#bae6fd"],
  thunder: ["#0f172a", "#facc15", "#ffffff"],
  watercolor: ["#312e81", "#ec4899", "#fce7f3"],
  wetglass: ["#0f172a", "#67e8f9", "#ecfeff"],
  window: ["#1e293b", "#94a3b8", "#f8fafc"],
  wolf: ["#09090b", "#64748b", "#f1f5f9"],
};

const DIRECT_ACTIONS = new Set([
  ...Object.keys(TEXTMAKER_STYLES),
  "ebase64", "dbase64", "ehex", "dhex", "enc", "dec",
  "halah", "heleh", "hilih", "holoh", "huluh",
  "readmore", "font", "reverse",
  "alay", "apakah", "kapankah", "siapakah", "rate", "randomnumber",
  "cekkhodam", "faktaunik", "katabijak", "pantun", "puisi",
  "version", "sender", "status", "kodebahasa", "settema", "antiluar", "antidesah",
]);

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const escXml = (s) => String(s || "").replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));

function toBoldFont(str) {
  const out = [];
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp >= 65 && cp <= 90) out.push(String.fromCodePoint(0x1D5D4 + (cp - 65)));
    else if (cp >= 97 && cp <= 122) out.push(String.fromCodePoint(0x1D5EE + (cp - 97)));
    else if (cp >= 48 && cp <= 57) out.push(String.fromCodePoint(0x1D7EC + (cp - 48)));
    else out.push(ch);
  }
  return out.join("");
}

async function renderTextmaker(name, text, sock, jid, m, say) {
  const [bg, acc, fg] = TEXTMAKER_STYLES[name];
  const label = String(text || "").trim().slice(0, 36);
  if (!label) return say(`Contoh penggunaan: *${name} AyaSoft*`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="420" viewBox="0 0 900 420">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="${acc}" stop-opacity="0.35"/>
      </linearGradient>
    </defs>
    <rect width="900" height="420" rx="28" fill="${bg}"/>
    <rect width="900" height="420" rx="28" fill="url(#g)"/>
    <rect x="24" y="24" width="852" height="372" rx="20" fill="none" stroke="${acc}" stroke-width="4" stroke-opacity="0.65"/>
    <text x="450" y="225" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="68" font-weight="800" fill="${fg}">${escXml(label)}</text>
    <text x="450" y="365" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="600" fill="${acc}" opacity="0.85">${escXml(name.toUpperCase())} • AYASOFT</text>
  </svg>`;
  try {
    const sharp = require("sharp");
    const buf = await sharp(Buffer.from(svg)).png().toBuffer();
    return sock.sendMessage(jid, { image: buf, caption: `*${name.toUpperCase()}*: ${label}` }, { quoted: m });
  } catch {
    return say(`*${name.toUpperCase()}*\n${toBoldFont(label)}`);
  }
}

async function run({ sock, jid, m, name, args, text, sender, prefix, say }) {
  if (TEXTMAKER_STYLES[name]) {
    return renderTextmaker(name, text, sock, jid, m, say);
  }
  const arg = String(text || "").trim();
  switch (name) {
    case "ebase64":
    case "enc":
      if (!arg) return say(`Contoh: *${prefix}${name} halo dunia*`);
      return say(Buffer.from(arg, "utf8").toString("base64"));
    case "dbase64":
    case "dec":
      if (!arg) return say(`Contoh: *${prefix}${name} aGFsbyBkdW5pYQ==*`);
      return say(Buffer.from(arg, "base64").toString("utf8"));
    case "ehex":
      if (!arg) return say(`Contoh: *${prefix}${name} halo*`);
      return say(Buffer.from(arg, "utf8").toString("hex"));
    case "dhex":
      if (!arg) return say(`Contoh: *${prefix}${name} 68616c6f*`);
      return say(Buffer.from(arg.replace(/\s+/g, ""), "hex").toString("utf8"));
    case "halah": return say(arg ? arg.replace(/[aiueo]/g, "a").replace(/[AIUEO]/g, "A") : `Contoh: *${prefix}halah halo apa kabar*`);
    case "heleh": return say(arg ? arg.replace(/[aiueo]/g, "e").replace(/[AIUEO]/g, "E") : `Contoh: *${prefix}heleh halo apa kabar*`);
    case "hilih": return say(arg ? arg.replace(/[aiueo]/g, "i").replace(/[AIUEO]/g, "I") : `Contoh: *${prefix}hilih halo apa kabar*`);
    case "holoh": return say(arg ? arg.replace(/[aiueo]/g, "o").replace(/[AIUEO]/g, "O") : `Contoh: *${prefix}holoh halo apa kabar*`);
    case "huluh": return say(arg ? arg.replace(/[aiueo]/g, "u").replace(/[AIUEO]/g, "U") : `Contoh: *${prefix}huluh halo apa kabar*`);
    case "reverse":
      if (!arg) return say(`Contoh: *${prefix}reverse AyaSoft*`);
      return say([...arg].reverse().join(""));
    case "readmore": {
      const [a, b] = arg.split("|");
      if (!a || !b) return say(`Contoh: *${prefix}readmore Teks depan | Teks tersembunyi*`);
      return say(a.trim() + String.fromCharCode(8206).repeat(4001) + b.trim());
    }
    case "font":
      if (!arg) return say(`Contoh: *${prefix}font AyaSoft*`);
      return say(toBoldFont(arg));
    case "alay":
      if (!arg) return say(`Contoh: *${prefix}alay halo guys*`);
      return say(arg.replace(/[aAeEiIoOsS]/g, (c) => ({ a: "4", A: "4", e: "3", E: "3", i: "1", I: "1", o: "0", O: "0", s: "5", S: "5" }[c] || c)));
    case "apakah":
      if (!arg) return say(`Contoh: *${prefix}apakah aku ganteng?*`);
      return say(`*Pertanyaan:* ${arg}\n*Jawaban:* ${pick(["Iya banget!", "Kayaknya iya.", "Bisa jadi.", "Hmm, ragu sih.", "Tidak.", "Mustahil."])}`);
    case "kapankah":
      if (!arg) return say(`Contoh: *${prefix}kapankah aku kaya?*`);
      return say(`*Pertanyaan:* ${arg}\n*Jawaban:* ${Math.floor(Math.random() * 11) + 1} ${pick(["hari lagi", "minggu lagi", "bulan lagi", "tahun lagi"])}`);
    case "siapakah":
      if (!arg) return say(`Contoh: *${prefix}siapakah yang paling rajin?*`);
      return say(`*Pertanyaan:* ${arg}\n*Jawaban:* ${pick(["Kamu sendiri!", "Admin grup ini.", "Orang yang terakhir chat.", "Rahasia dong."])}`);
    case "rate":
      if (!arg) return say(`Contoh: *${prefix}rate ketampananku*`);
      return say(`*Rate ${arg}:* ${Math.floor(Math.random() * 101)}/100`);
    case "randomnumber": {
      const max = Math.max(2, parseInt(args[0], 10) || 100);
      return say(`🎲 Angka acak (1–${max}): *${Math.floor(Math.random() * max) + 1}*`);
    }
    case "cekkhodam": {
      const target = arg || (m.pushName || "Kamu");
      const list = ["Harimau Putih", "Naga Emas", "Macan Kumbang", "Kucing Oren", "Kulkas 2 Pintu", "Tutup Panci", "Garuda Sakti", "Elang Hitam", "Kuda Terbang", "Raja Singa"];
      return say(`*CEK KHODAM*\n• Nama: ${target}\n• Khodam: *${pick(list)}*`);
    }
    case "faktaunik":
      return say("💡 " + pick([
        "Madu asli tidak pernah basi meski disimpan ribuan tahun.",
        "Gurita memiliki tiga jantung dan darah berwarna biru.",
        "Sidik jari koala sangat mirip dengan sidik jari manusia.",
        "Pisang secara botani termasuk buah beri, sedangkan stroberi bukan.",
      ]));
    case "katabijak":
      return say("✨ " + pick([
        "Jangan menunggu sempurna untuk memulai; mulailah untuk menjadi lebih baik.",
        "Konsistensi kecil setiap hari mengalahkan semangat besar yang hanya sesaat.",
        "Kesalahan adalah bukti bahwa kamu sedang mencoba.",
      ]));
    case "pantun":
      return say(pick([
        "Jalan-jalan ke Kota Baru,\nJangan lupa membeli duku.\nKalau kamu sedang ragu,\nCoba dulu baru tahu.",
        "Minum kopi di pagi hari,\nSambil melihat awan berlari.\nTetap semangat jalani hari,\nRezeki datang menghampiri.",
      ]));
    case "puisi":
      return say("Di balik sunyi malam yang tenang,\nBintang menjaga doa yang datang.\nLangkah kecil terus berjalan,\nMenjemput esok penuh harapan.");
    case "version":
      return say(`*AyaSoft Bot*\n• Versi: *v${pkg.version || "2.5.0"}*`);
    case "sender":
      return say(`• Nomor pengirim: *${sender || "-"}*\n• JID: \`${jid}\``);
    case "status":
      return say(`*STATUS BOT*\n• Status: *Online*\n• Versi: *v${pkg.version || "2.5.0"}*\n• Uptime Server: *${Math.floor(process.uptime() / 60)} menit*`);
    case "kodebahasa":
      return say("*KODE BAHASA*\n• `id` Indonesia\n• `en` English\n• `ja` Japanese\n• `ko` Korean\n• `ar` Arabic\n• `zh` Chinese\n• `ms` Melayu\n• `es` Español\n• `fr` Français\n• `de` Deutsch");
    case "settema": {
      const fs = require("fs");
      const path = require("path");
      const { DATA_DIR } = require("./config");
      const file = path.join(DATA_DIR, "group-themes.json");
      let store = {};
      try { store = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      const hasImg = !!(m.message?.imageMessage || m.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage);
      if (!arg && !hasImg) {
        return say(`*SET TEMA GRUP*\n• \`${prefix}settema pink\` / \`${prefix}settema #1e293b\`\n• \`${prefix}settema preset royal-blue\`\n• \`${prefix}settema hitam bubble emerald\`\n• Reply foto dengan \`${prefix}settema\` untuk wallpaper\n• \`${prefix}settema reset\` untuk kembali ke bawaan`);
      }
      if (arg.toLowerCase() === "reset") {
        delete store[jid];
        try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {}
        return say("Success!");
      }
      const theme = { updatedAt: Date.now(), wallpaper: hasImg };
      if (/^preset\s+/i.test(arg)) {
        theme.bubble = arg.replace(/^preset\s+/i, "").trim().toLowerCase();
      } else if (/\bbubble\s+/i.test(arg)) {
        const [col, bub] = arg.split(/\bbubble\s+/i);
        theme.color = col.trim().toLowerCase();
        theme.bubble = bub.trim().toLowerCase();
      } else if (arg) {
        theme.color = arg.trim().toLowerCase();
      }
      store[jid] = theme;
      try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {}
      return say("Success!");
    }
    case "antiluar": {
      const fs = require("fs");
      const path = require("path");
      const { DATA_DIR } = require("./config");
      const file = path.join(DATA_DIR, "group-antiluar.json");
      let store = {};
      try { store = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      const cur = store[jid] || { on: false, codes: ["62", "60", "65"] };
      const sub = (args[0] || "").toLowerCase();
      if (!sub) {
        return say(`*ANTILUAR*\n• Status : *${cur.on ? "Aktif" : "Nonaktif"}*\n• Kode negara diizinkan : \`${cur.codes.join(", ")}\`\n\nPakai:\n• \`${prefix}antiluar enable\` / \`disable\`\n• \`${prefix}antiluar set 62 60 1\`\n• \`${prefix}antiluar reset\``);
      }
      if (sub === "on" || sub === "enable") {
        cur.on = true;
      } else if (sub === "off" || sub === "disable") {
        cur.on = false;
      } else if (sub === "reset") {
        cur.codes = ["62", "60", "65"];
      } else if (sub === "set") {
        const codes = args.slice(1).map((x) => x.replace(/\D/g, "")).filter((x) => x.length >= 1 && x.length <= 4);
        if (!codes.length) return say(`Contoh: *${prefix}antiluar set 62 60 1*`);
        cur.codes = [...new Set(codes)];
      } else {
        return say(`Gunakan: \`${prefix}antiluar enable|disable|set <kode>|reset\``);
      }
      store[jid] = cur;
      try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {}
      return say("Success!");
    }
    case "antidesah": {
      const fs = require("fs");
      const path = require("path");
      const { DATA_DIR } = require("./config");
      const file = path.join(DATA_DIR, "group-antidesah.json");
      let store = {};
      try { store = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      const sub = (args[0] || "").toLowerCase();
      if (!sub) return say(`*ANTIDESAH*\n• Status : *${store[jid] ? "Aktif" : "Nonaktif"}*\n• Pakai : \`${prefix}antidesah on\` / \`off\``);
      if (sub === "on" || sub === "enable") store[jid] = true;
      else if (sub === "off" || sub === "disable") store[jid] = false;
      else return say(`Pakai: \`${prefix}antidesah on\` atau \`${prefix}antidesah off\``);
      try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {}
      return say("Success!");
    }
  }
}

module.exports = { ALIAS_TO_CORE, DIRECT_ACTIONS, run };
