// Generator Fake Free Fire Lobby / Profile Card lokal menggunakan sharp.
// Jika folder backend/assets/fakeff/ berisi file gambar (.jpg/.png/.webp),
// otomatis memilih template (random atau ?template=1..N) lalu menempelkan nickname
// di atas foto lobby FF asli. Jika folder kosong, fallback ke kartu SVG bawaan.

const fs = require("fs");
const path = require("path");

const TEMPLATES_DIR = path.join(__dirname, "assets", "fakeff");
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const W = 1280;
const H = 720;
const FONT = "'Segoe UI',Roboto,'Liberation Sans','DejaVu Sans',Arial,sans-serif";

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

function listTemplates() {
  try {
    if (!fs.existsSync(TEMPLATES_DIR)) return [];
    return fs
      .readdirSync(TEMPLATES_DIR)
      .filter((f) => IMAGE_EXT.test(f))
      .sort()
      .map((f) => path.join(TEMPLATES_DIR, f));
  } catch {
    return [];
  }
}

function buildNameOverlaySvg({ width, height, name, guild, level }) {
  const cleanName = String(name || "AYA•PRO").trim().slice(0, 22) || "AYA•PRO";
  const cleanGuild = String(guild || "").trim().slice(0, 24);
  const cleanLevel = level ? Math.min(100, Math.max(1, parseInt(level, 10) || 76)) : null;

  const fontSize = Math.max(22, Math.round(width * 0.032));
  const subSize = Math.max(14, Math.round(width * 0.017));
  const boxW = Math.min(Math.round(width * 0.56), Math.max(Math.round(width * 0.28), Math.round(cleanName.length * fontSize * 0.72 + 72)));
  const boxH = cleanGuild || cleanLevel ? Math.round(fontSize * 2.25) : Math.round(fontSize * 1.65);
  const bx = Math.round((width - boxW) / 2);
  const by = Math.round(height * 0.78 - boxH / 2);

  const subText = [cleanLevel ? `Lv.${cleanLevel}` : "", cleanGuild].filter(Boolean).join("  •  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <filter id="ffSh" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.75"/>
    </filter>
  </defs>
  <style>text { font-family: ${FONT}; }</style>
  <g filter="url(#ffSh)">
    <rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="10" fill="#0b0f19" fill-opacity="0.78" stroke="#fbbf24" stroke-opacity="0.85" stroke-width="2"/>
    <text x="${Math.round(width / 2)}" y="${by + Math.round(fontSize * 1.12)}" font-size="${fontSize}" font-weight="900" fill="#ffffff" text-anchor="middle" letter-spacing="1">${esc(cleanName)}</text>
    ${subText ? `<text x="${Math.round(width / 2)}" y="${by + Math.round(fontSize * 1.85)}" font-size="${subSize}" font-weight="700" fill="#fbbf24" text-anchor="middle">${esc(subText)}</text>` : ""}
  </g>
</svg>`;
}

function buildFakeFfSvg({ name, guild, level, rank, likes, diamonds, gold } = {}) {
  const cleanName = String(name || "AYA•PRO").trim().slice(0, 20) || "AYA•PRO";
  const cleanGuild = String(guild || "AYASOFT ESPORTS").trim().slice(0, 22);
  const cleanLevel = Math.min(100, Math.max(1, parseInt(level, 10) || 76));
  const cleanRank = String(rank || "GRANDMASTER").trim().slice(0, 18).toUpperCase();
  const cleanLikes = String(likes || "19.8K").trim().slice(0, 10);
  const cleanDiamonds = String(diamonds || "99,999").trim().slice(0, 12);
  const cleanGold = String(gold || "850,420").trim().slice(0, 12);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="ffBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0f19"/>
      <stop offset="45%" stop-color="#1a120b"/>
      <stop offset="100%" stop-color="#2a1608"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="48%" r="48%">
      <stop offset="0%" stop-color="#f97316" stop-opacity="0.32"/>
      <stop offset="60%" stop-color="#ea580c" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="goldBtn" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#fbbf24"/>
    </linearGradient>
    <linearGradient id="rankBadge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ef4444"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
    <filter id="sh" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#000000" flood-opacity="0.55"/>
    </filter>
  </defs>
  <style>text { font-family: ${FONT}; }</style>
  <rect width="${W}" height="${H}" fill="url(#ffBg)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <g filter="url(#sh)">
    <rect x="28" y="24" width="380" height="86" rx="10" fill="#111827" fill-opacity="0.88" stroke="#f59e0b" stroke-opacity="0.55" stroke-width="1.5"/>
    <rect x="38" y="34" width="66" height="66" rx="8" fill="url(#rankBadge)"/>
    <text x="71" y="76" font-size="30" font-weight="800" fill="#ffffff" text-anchor="middle">FF</text>
    <text x="118" y="60" font-size="23" font-weight="800" fill="#ffffff">${esc(cleanName)}</text>
    <text x="118" y="88" font-size="16" font-weight="600" fill="#fbbf24">Lv.${cleanLevel}  •  ${esc(cleanGuild)}</text>
  </g>
  <g filter="url(#sh)">
    <rect x="850" y="28" width="185" height="44" rx="8" fill="#111827" fill-opacity="0.88" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
    <circle cx="876" cy="50" r="10" fill="#fbbf24"/>
    <text x="896" y="57" font-size="19" font-weight="700" fill="#fef3c7">${esc(cleanGold)}</text>
    <rect x="1050" y="28" width="198" height="44" rx="8" fill="#111827" fill-opacity="0.88" stroke="rgba(56,189,248,0.4)" stroke-width="1"/>
    <polygon points="1076,38 1088,50 1076,62 1064,50" fill="#38bdf8"/>
    <text x="1098" y="57" font-size="19" font-weight="700" fill="#e0f2fe">${esc(cleanDiamonds)}</text>
  </g>
  <g filter="url(#sh)">
    <polygon points="640,145 770,220 770,370 640,445 510,370 510,220" fill="#111827" fill-opacity="0.72" stroke="#f59e0b" stroke-width="3"/>
    <text x="640" y="285" font-size="68" font-weight="900" fill="url(#goldBtn)" text-anchor="middle" letter-spacing="4">BOOYAH</text>
    <text x="640" y="338" font-size="22" font-weight="700" fill="#e5e7eb" text-anchor="middle" letter-spacing="3">${esc(cleanRank)}</text>
    <rect x="555" y="356" width="170" height="32" rx="16" fill="url(#rankBadge)"/>
    <text x="640" y="378" font-size="16" font-weight="800" fill="#ffffff" text-anchor="middle">👍 ${esc(cleanLikes)} LIKES</text>
  </g>
  <g filter="url(#sh)">
    <rect x="420" y="485" width="440" height="72" rx="12" fill="#0f172a" fill-opacity="0.92" stroke="#fbbf24" stroke-width="2"/>
    <text x="640" y="531" font-size="34" font-weight="900" fill="#ffffff" text-anchor="middle" letter-spacing="1.5">${esc(cleanName)}</text>
  </g>
  <g filter="url(#sh)">
    <rect x="930" y="555" width="320" height="46" rx="8" fill="#111827" fill-opacity="0.9" stroke="rgba(255,255,255,0.15)" stroke-width="1"/>
    <text x="1090" y="584" font-size="18" font-weight="700" fill="#fbbf24" text-anchor="middle">BR-RANKED  •  SQUAD</text>
    <rect x="930" y="614" width="320" height="76" rx="10" fill="url(#goldBtn)"/>
    <text x="1090" y="663" font-size="34" font-weight="900" fill="#111827" text-anchor="middle" letter-spacing="3">START</text>
  </g>
</svg>`;
}

async function renderFakeFf(opts = {}) {
  const sharp = require("sharp");
  const templates = listTemplates();

  if (templates.length > 0) {
    const idx = opts.template
      ? Math.max(0, Math.min(templates.length - 1, (parseInt(opts.template, 10) || 1) - 1))
      : Math.floor(Math.random() * templates.length);
    const tplPath = templates[idx];
    const base = sharp(tplPath);
    const meta = await base.metadata();
    const width = meta.width || W;
    const height = meta.height || H;
    const overlaySvg = buildNameOverlaySvg({
      width,
      height,
      name: opts.name,
      guild: opts.guild,
      level: opts.level,
    });
    return base
      .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
      .png()
      .toBuffer();
  }

  const svg = buildFakeFfSvg(opts);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { renderFakeFf, buildFakeFfSvg, listTemplates, TEMPLATES_DIR };
