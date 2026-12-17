// Generator stiker/gambar Quoted Chat (QC) lokal menggunakan sharp (SVG -> PNG/WebP).
// Dipakai oleh REST API (/api/qc & /api/maker/qc) dan command bot (.qc).

const SIZE = 512;
const MAX_TEXT = 240;
const FONT = "-apple-system,'SF Pro Text','Segoe UI',Roboto,'Liberation Sans','DejaVu Sans',sans-serif";

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

function defaultTime() {
  return new Date()
    .toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
    .replace(".", ":");
}

function wrapText(text, maxChars) {
  const out = [];
  for (const para of String(text).split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let cur = "";
    for (const w of words) {
      if (w.length > maxChars) {
        if (cur) {
          out.push(cur);
          cur = "";
        }
        for (let i = 0; i < w.length; i += maxChars) out.push(w.slice(i, i + maxChars));
        continue;
      }
      const next = cur ? `${cur} ${w}` : w;
      if (next.length > maxChars && cur) {
        out.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    }
    if (cur) out.push(cur);
  }
  return out.length ? out : [""];
}

function resolveColors(colorInput) {
  const raw = String(colorInput || "dark").trim().toLowerCase();
  if (raw === "white" || raw === "light" || raw === "#ffffff" || raw === "#fff") {
    return { bubble: "#FFFFFF", text: "#0F172A", name: "#2563EB", time: "#64748B", border: "rgba(15,23,42,0.08)" };
  }
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return { bubble: raw, text: "#F8FAFC", name: "#38BDF8", time: "rgba(248,250,252,0.6)", border: "rgba(255,255,255,0.08)" };
  }
  // Default dark mode ala QC Telegram/WhatsApp
  return { bubble: "#1B1429", text: "#F8FAFC", name: "#38BDF8", time: "rgba(248,250,252,0.55)", border: "rgba(255,255,255,0.08)" };
}

async function fetchAvatarDataUri(avatarUrl) {
  if (!avatarUrl) return "";
  if (String(avatarUrl).startsWith("data:image/")) return avatarUrl;
  if (!/^https?:\/\//i.test(String(avatarUrl))) return "";
  try {
    const r = await fetch(avatarUrl, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return "";
    const ct = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    if (!ct.startsWith("image/")) return "";
    const b64 = Buffer.from(await r.arrayBuffer()).toString("base64");
    return `data:${ct};base64,${b64}`;
  } catch {
    return "";
  }
}

function formatPhone(raw) {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("62") && digits.length >= 10) {
    return `+62 ${digits.slice(2, 5)}-${digits.slice(5, 9)}-${digits.slice(9)}`;
  }
  return `+${digits}`;
}

function buildQcSvg({ text, name, number, avatarDataUri, color, nameColor, time } = {}) {
  const cleanText = String(text || "").trim().slice(0, MAX_TEXT);
  const cleanName = String(name || "User").trim().slice(0, 22) || "User";
  const cleanNumber = String(number || "").trim().slice(0, 22);
  const cleanTime = String(time || defaultTime()).trim().slice(0, 10) || defaultTime();
  const palette = resolveColors(color);
  const finalNameColor = /^#[0-9a-f]{6}$/i.test(String(nameColor || "")) ? nameColor : palette.name;

  const lines = wrapText(cleanText, 24).slice(0, 9);
  const lineH = 34;
  const headerChars = cleanName.length + (cleanNumber ? cleanNumber.length + 3 : 2);
  const maxLineLen = Math.max(headerChars, ...lines.map((l) => l.length), 8);
  const bW = Math.min(396, Math.max(240, Math.round(maxLineLen * 13.5 + 58)));
  const bH = Math.max(114, 78 + lines.length * lineH);
  const bx = 98;
  const by = Math.max(24, Math.floor((SIZE - bH) / 2));

  const initial = esc((cleanName.replace(/^~/, "")[0] || "U").toUpperCase());
  const textRows = lines
    .map(
      (line, i) =>
        `<text x="${bx + 22}" y="${by + 70 + i * lineH}" font-size="24" fill="${palette.text}">${esc(line)}</text>`
    )
    .join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <clipPath id="avClip">
      <circle cx="48" cy="${by + 36}" r="32"/>
    </clipPath>
    <filter id="qcShadow" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.32"/>
    </filter>
  </defs>
  <style>text { font-family: ${FONT}; }</style>

  <!-- Avatar -->
  ${
    avatarDataUri
      ? `<image href="${avatarDataUri}" x="16" y="${by + 4}" width="64" height="64" clip-path="url(#avClip)" preserveAspectRatio="xMidYMid slice"/>`
      : `<circle cx="48" cy="${by + 36}" r="32" fill="#6366F1"/><text x="48" y="${by + 46}" text-anchor="middle" font-size="28" font-weight="700" fill="#FFFFFF">${initial}</text>`
  }

  <!-- Bubble & Tail -->
  <g filter="url(#qcShadow)">
    <path d="M${bx + 8} ${by + 16} L${bx - 12} ${by + 25} L${bx + 8} ${by + 38} Z" fill="${palette.bubble}"/>
    <rect x="${bx}" y="${by}" width="${bW}" height="${bH}" rx="22" fill="${palette.bubble}" stroke="${palette.border}" stroke-width="1"/>
  </g>

  <!-- Sender Name & Phone Number -->
  <text x="${bx + 22}" y="${by + 34}" font-size="20" font-weight="700" fill="${finalNameColor}">${esc(cleanName)}</text>
  ${cleanNumber ? `<text x="${bx + bW - 18}" y="${by + 33}" font-size="15" fill="${palette.time}" text-anchor="end">${esc(cleanNumber)}</text>` : ""}

  <!-- Message Text -->
  ${textRows}

  <!-- Timestamp -->
  <text x="${bx + bW - 18}" y="${by + bH - 14}" font-size="16" fill="${palette.time}" text-anchor="end">${esc(cleanTime)}</text>
</svg>`;
}

async function renderQc(opts = {}) {
  const text = String(opts.text || opts.message || "").trim();
  if (!text) throw new Error('Parameter "text" wajib diisi.');
  const sharp = require("sharp");
  const avatarDataUri = opts.avatarDataUri || (await fetchAvatarDataUri(opts.avatar));
  const svg = buildQcSvg({
    text,
    name: opts.name,
    number: opts.number || opts.phone,
    avatarDataUri,
    color: opts.color || opts.bg,
    nameColor: opts.nameColor,
    time: opts.time,
  });
  const format = String(opts.format || "png").toLowerCase();
  const img = sharp(Buffer.from(svg));
  return format === "webp" ? img.webp({ quality: 90 }).toBuffer() : img.png().toBuffer();
}

module.exports = { renderQc, buildQcSvg, formatPhone, MAX_TEXT };
