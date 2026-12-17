// Alight Motion Style Preset Editor (Foto & Video Jedag-Jedug lokal via Sharp + FFmpeg)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const sharp = require("sharp");

const PRESETS = {
  jj: {
    label: "Jedag-Jedug (Video MP4)",
    type: "video",
    desc: "Video 5 detik efek zoom-pulse, flash beat, dan color grading tajam khas AM",
  },
  glow: {
    label: "AM Neon Glow",
    type: "image",
    desc: "Bloom glow lembut + saturasi neon + vignette sinematik",
  },
  dark: {
    label: "AM Dark Sad Aesthetic",
    type: "image",
    desc: "Mood gelap dingin, kontras dalam, vignette dramatis",
  },
  warm: {
    label: "AM Golden Sunset",
    type: "image",
    desc: "Tone emas hangat + soft glow sinematik",
  },
  cyber: {
    label: "AM Cyberpunk",
    type: "image",
    desc: "Split-tone magenta-cyan + saturasi tinggi & tajam",
  },
  retro: {
    label: "AM Retro VHS",
    type: "image",
    desc: "Warna film 90-an vintage + vignette hangat",
  },
  bw: {
    label: "AM Noir B&W",
    type: "image",
    desc: "Hitam putih kontras tinggi + vignette sinematik",
  },
  hdr: {
    label: "AM Ultra HDR",
    type: "image",
    desc: "Ketajaman maksimal + warna hidup & kontras kuat",
  },
};

const ALIAS_MAP = {
  jedagjedug: "jj",
  shake: "jj",
  video: "jj",
  neon: "glow",
  bloom: "glow",
  sad: "dark",
  moody: "dark",
  sunset: "warm",
  golden: "warm",
  cyberpunk: "cyber",
  vhs: "retro",
  vintage: "retro",
  noir: "bw",
  mono: "bw",
  sharp: "hdr",
  clarity: "hdr",
};

function resolvePreset(raw) {
  const k = String(raw || "").trim().toLowerCase();
  if (!k) return null;
  if (PRESETS[k]) return k;
  if (ALIAS_MAP[k]) return ALIAS_MAP[k];
  return null;
}

function vignetteSvg(w, h, opacity = 0.55, tint = "#000000") {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <radialGradient id="v" cx="50%" cy="50%" r="68%">
        <stop offset="55%" stop-color="${tint}" stop-opacity="0"/>
        <stop offset="100%" stop-color="${tint}" stop-opacity="${opacity}"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#v)"/>
  </svg>`);
}

function colorOverlaySvg(w, h, topColor, botColor, op = 0.22) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${topColor}" stop-opacity="${op}"/>
        <stop offset="100%" stop-color="${botColor}" stop-opacity="${op}"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
  </svg>`);
}

async function renderImagePreset(buf, presetKey) {
  const meta = await sharp(buf).rotate().metadata();
  const maxDim = 1280;
  let w = meta.width || 1080;
  let h = meta.height || 1080;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }

  let base = sharp(buf).rotate().resize(w, h, { fit: "inside" });
  const composites = [];

  switch (presetKey) {
    case "glow": {
      base = base.modulate({ brightness: 1.06, saturation: 1.38 }).sharpen({ sigma: 1.4 });
      const bloom = await sharp(buf).rotate().resize(w, h, { fit: "inside" }).blur(14).modulate({ brightness: 1.25, saturation: 1.4 }).toBuffer();
      composites.push({ input: bloom, blend: "screen", opacity: 0.35 });
      composites.push({ input: vignetteSvg(w, h, 0.45), blend: "multiply" });
      break;
    }
    case "dark": {
      base = base.modulate({ brightness: 0.84, saturation: 0.72 }).linear(1.22, -18).sharpen({ sigma: 1.2 });
      composites.push({ input: colorOverlaySvg(w, h, "#0f172a", "#1e3a8a", 0.32), blend: "overlay" });
      composites.push({ input: vignetteSvg(w, h, 0.68), blend: "multiply" });
      break;
    }
    case "warm": {
      base = base.modulate({ brightness: 1.05, saturation: 1.25, hue: -8 }).linear(1.08, -4).sharpen({ sigma: 1.1 });
      composites.push({ input: colorOverlaySvg(w, h, "#f59e0b", "#ec4899", 0.24), blend: "soft-light" });
      composites.push({ input: vignetteSvg(w, h, 0.42), blend: "multiply" });
      break;
    }
    case "cyber": {
      base = base.modulate({ brightness: 1.04, saturation: 1.55 }).linear(1.18, -10).sharpen({ sigma: 1.5 });
      composites.push({ input: colorOverlaySvg(w, h, "#06b6d4", "#d946ef", 0.32), blend: "overlay" });
      composites.push({ input: vignetteSvg(w, h, 0.55), blend: "multiply" });
      break;
    }
    case "retro": {
      base = base.modulate({ brightness: 0.98, saturation: 0.82, hue: 6 }).linear(1.1, -6);
      composites.push({ input: colorOverlaySvg(w, h, "#fde68a", "#78350f", 0.25), blend: "soft-light" });
      composites.push({ input: vignetteSvg(w, h, 0.58), blend: "multiply" });
      break;
    }
    case "bw": {
      base = base.grayscale().linear(1.32, -22).sharpen({ sigma: 1.4 });
      composites.push({ input: vignetteSvg(w, h, 0.65), blend: "multiply" });
      break;
    }
    case "hdr":
    default: {
      base = base.modulate({ brightness: 1.04, saturation: 1.42 }).linear(1.18, -12).sharpen({ sigma: 1.8 });
      composites.push({ input: vignetteSvg(w, h, 0.35), blend: "multiply" });
      break;
    }
  }

  const baseBuf = await base.png().toBuffer();
  const finalMeta = await sharp(baseBuf).metadata();
  const fw = finalMeta.width || w;
  const fh = finalMeta.height || h;

  // Pastikan ukuran overlay sama persis dengan hasil resize base
  const fixedComps = [];
  for (const c of composites) {
    const resized = await sharp(c.input).resize(fw, fh, { fit: "fill" }).png().toBuffer();
    fixedComps.push({ input: resized, blend: c.blend });
  }

  return sharp(baseBuf).composite(fixedComps).jpeg({ quality: 92 }).toBuffer();
}

async function renderJedagJedugVideo(buf) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayasoft-am-"));
  const inFile = path.join(tmpDir, "in.jpg");
  const outFile = path.join(tmpDir, "out.mp4");
  try {
    // Siapkan gambar 720x1280 (9:16) tajam dengan color grading AM
    const graded = await sharp(buf)
      .rotate()
      .resize(720, 1280, { fit: "cover", position: "center" })
      .modulate({ brightness: 1.04, saturation: 1.38 })
      .linear(1.16, -10)
      .sharpen({ sigma: 1.4 })
      .jpeg({ quality: 92 })
      .toBuffer();
    fs.writeFileSync(inFile, graded);

    // Efek Alight Motion Jedag-Jedug: zoom pulse tiap ~0.5 detik (15 frame @ 30fps) + flash beat
    const vf = [
      "zoompan=z='1.06+0.14*pow(1-mod(on,15)/15,2)':x='iw/2-(iw/zoom/2)+sin(on*0.8)*6':y='ih/2-(ih/zoom/2)+cos(on*0.9)*6':d=150:s=720x1280:fps=30",
      "eq=brightness='0.14*lt(mod(n,15),2)':contrast=1.08:saturation=1.18",
      "format=yuv420p",
    ].join(",");

    await new Promise((resolve, reject) => {
      execFile(
        "ffmpeg",
        [
          "-y",
          "-loop", "1",
          "-i", inFile,
          "-vf", vf,
          "-t", "5",
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-crf", "23",
          "-movflags", "+faststart",
          outFile,
        ],
        { timeout: 60_000, maxBuffer: 5 * 1024 * 1024 },
        (err, _stdout, stderr) => {
          if (err) return reject(new Error(stderr || err.message));
          resolve();
        }
      );
    });

    return fs.readFileSync(outFile);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

function listPresetsText(prefix = ".") {
  const lines = [
    `✨ *AM EDIT — Alight Motion Preset*`,
    `Reply atau kirim foto dengan caption: *${prefix}amedit <preset>*\n`,
    `*Daftar Preset Tersedia:*`,
    ...Object.entries(PRESETS).map(([k, v]) => `• *${k}* — ${v.label}\n  _${v.desc}_`),
    `\nContoh: *${prefix}amedit jj* atau *${prefix}amedit glow*`,
  ];
  return lines.join("\n");
}

module.exports = {
  PRESETS,
  resolvePreset,
  renderImagePreset,
  renderJedagJedugVideo,
  listPresetsText,
};
