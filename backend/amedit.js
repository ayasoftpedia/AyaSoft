// Alight Motion Viral Preset Editor (12s Beat-Synced Video MP4 + HD Photo Presets via Sharp + FFmpeg)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const sharp = require("sharp");

const PRESETS = {
  jj: {
    label: "Viral Jedag-Jedug 128 BPM (12s MP4)",
    type: "video",
    mode: "jj",
    desc: "Intro slow-mo -> flash drop -> zoom punch + RGB split + shake + beat 128 BPM (12 detik)",
  },
  phonk: {
    label: "Phonk / Dark Sigma Edit (12s MP4)",
    type: "video",
    mode: "phonk",
    desc: "Dark high-contrast + heavy shake + RGB glitch + deep bass beat (12 detik)",
  },
  velocity: {
    label: "Velocity Glow Smooth (12s MP4)",
    type: "video",
    mode: "velocity",
    desc: "Neon bloom glow + smooth velocity pulse + flash transisi + beat (12 detik)",
  },
  sad: {
    label: "Sad / Galau Cinematic (12s MP4)",
    type: "video",
    mode: "sad",
    desc: "Moody blue-dark slow zoom sinematik + vignette halus + ambient pulse (12 detik)",
  },
  glow: {
    label: "AM Neon Glow (Foto)",
    type: "image",
    desc: "Bloom glow lembut + saturasi neon + vignette sinematik",
  },
  dark: {
    label: "AM Dark Aesthetic (Foto)",
    type: "image",
    desc: "Mood gelap dingin, kontras dalam, vignette dramatis",
  },
  warm: {
    label: "AM Golden Sunset (Foto)",
    type: "image",
    desc: "Tone emas hangat + soft glow sinematik",
  },
  cyber: {
    label: "AM Cyberpunk (Foto)",
    type: "image",
    desc: "Split-tone magenta-cyan + saturasi tinggi & tajam",
  },
  retro: {
    label: "AM Retro VHS (Foto)",
    type: "image",
    desc: "Warna film 90-an vintage + vignette hangat",
  },
  bw: {
    label: "AM Noir B&W (Foto)",
    type: "image",
    desc: "Hitam putih kontras tinggi + vignette sinematik",
  },
  hdr: {
    label: "AM Ultra HDR (Foto)",
    type: "image",
    desc: "Ketajaman maksimal + warna hidup & kontras kuat",
  },
};

const ALIAS_MAP = {
  jedagjedug: "jj",
  viral: "jj",
  shake: "jj",
  video: "jj",
  sigma: "phonk",
  drift: "phonk",
  velo: "velocity",
  smooth: "velocity",
  galau: "sad",
  moody: "sad",
  neon: "glow",
  bloom: "glow",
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
        <stop offset="52%" stop-color="${tint}" stop-opacity="0"/>
        <stop offset="100%" stop-color="${tint}" stop-opacity="${opacity}"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#v)"/>
  </svg>`);
}

function colorOverlaySvg(w, h, topColor, botColor, op = 0.24) {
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
      composites.push({ input: bloom, blend: "screen" });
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

  const fixedComps = [];
  for (const c of composites) {
    const resized = await sharp(c.input).resize(fw, fh, { fit: "fill" }).png().toBuffer();
    fixedComps.push({ input: resized, blend: c.blend });
  }

  return sharp(baseBuf).composite(fixedComps).jpeg({ quality: 92 }).toBuffer();
}

async function prepareBaseFrame(buf, mode) {
  const W = 720, H = 1280;
  let img = sharp(buf).rotate().resize(W, H, { fit: "cover", position: "center" });
  const comps = [];

  if (mode === "phonk") {
    img = img.modulate({ brightness: 0.86, saturation: 0.78 }).linear(1.34, -26).sharpen({ sigma: 1.8 });
    comps.push({ input: colorOverlaySvg(W, H, "#312e81", "#be123c", 0.28), blend: "overlay" });
    comps.push({ input: vignetteSvg(W, H, 0.72), blend: "multiply" });
  } else if (mode === "velocity") {
    img = img.modulate({ brightness: 1.06, saturation: 1.45 }).linear(1.12, -8).sharpen({ sigma: 1.4 });
    const bloom = await sharp(buf).rotate().resize(W, H, { fit: "cover", position: "center" }).blur(16).modulate({ brightness: 1.25, saturation: 1.5 }).toBuffer();
    comps.push({ input: bloom, blend: "screen" });
    comps.push({ input: colorOverlaySvg(W, H, "#6366f1", "#ec4899", 0.22), blend: "soft-light" });
    comps.push({ input: vignetteSvg(W, H, 0.48), blend: "multiply" });
  } else if (mode === "sad") {
    img = img.modulate({ brightness: 0.84, saturation: 0.62 }).linear(1.18, -14).sharpen({ sigma: 1.1 });
    comps.push({ input: colorOverlaySvg(W, H, "#0f172a", "#1d4ed8", 0.34), blend: "overlay" });
    comps.push({ input: vignetteSvg(W, H, 0.70), blend: "multiply" });
  } else {
    // Viral JJ: crisp HDR pop + subtle teal/orange cinematic grade
    img = img.modulate({ brightness: 1.04, saturation: 1.42 }).linear(1.20, -12).sharpen({ sigma: 1.6 });
    comps.push({ input: colorOverlaySvg(W, H, "#0ea5e9", "#f97316", 0.16), blend: "soft-light" });
    comps.push({ input: vignetteSvg(W, H, 0.52), blend: "multiply" });
  }

  const baseBuf = await img.png().toBuffer();
  return sharp(baseBuf).composite(comps).jpeg({ quality: 94 }).toBuffer();
}

async function renderViralVideo(buf, mode = "jj") {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayasoft-am-"));
  const inFile = path.join(tmpDir, "in.jpg");
  const outFile = path.join(tmpDir, "out.mp4");
  const DURATION = 12; // 12 detik (360 frame @ 30fps)
  const FRAMES = DURATION * 30;

  try {
    const graded = await prepareBaseFrame(buf, mode);
    fs.writeFileSync(inFile, graded);

    let vf = "";
    let audioExpr = "";

    if (mode === "sad") {
      // 12s Sad/Galau: slow cinematic zoom-in + subtle breathing sway + fade in/out
      vf = [
        `zoompan=z='1.02+0.16*(on/${FRAMES})':x='iw/2-(iw/zoom/2)+sin(on*0.04)*10':y='ih/2-(ih/zoom/2)+cos(on*0.03)*8':d=${FRAMES}:s=720x1280:fps=30`,
        "eq=contrast=1.06:saturation=0.92",
        `fade=t=in:st=0:d=1.0,fade=t=out:st=${DURATION - 1.2}:d=1.2`,
        "format=yuv420p",
      ].join(",");
      // Chill warm ambient pad pulse
      audioExpr = "0.22*sin(2*PI*110*t)*exp(-mod(t,2)*1.2)+0.16*sin(2*PI*164.8*t)*exp(-mod(t,2)*1.4)+0.12*sin(2*PI*220*t)*0.5*(1+sin(2*PI*0.25*t))";
    } else if (mode === "phonk") {
      // 12s Phonk: 0-3.5s dark slow zoom -> 3.5-12s aggressive 128 BPM (14f) hard zoom + heavy shake + RGB split + flash
      vf = [
        `zoompan=z='if(lt(on,105),1.02+0.14*(on/105),1.08+0.22*pow(1-mod(on-105,14)/14,3))':x='iw/2-(iw/zoom/2)+if(lt(on,105),0,sin(on*1.9)*18*pow(1-mod(on-105,14)/14,2))':y='ih/2-(ih/zoom/2)+if(lt(on,105),0,cos(on*2.3)*14*pow(1-mod(on-105,14)/14,2))':d=${FRAMES}:s=720x1280:fps=30`,
        "rgbashift=rh=5:bh=-5:rv=-2:bv=2:edge=smear",
        "eq=brightness='if(lt(n,105),0,0.22*lt(mod(n-105,14),2))':contrast='if(lt(n,105),1.08,1.16)':saturation=1.15",
        `fade=t=in:st=0:d=0.6,fade=t=out:st=${DURATION - 0.8}:d=0.8`,
        "format=yuv420p",
      ].join(",");
      // Punchy 128 BPM phonk kick + cowbell-ish synth drop after 3.5s
      audioExpr = "if(lt(t,3.5),0.25*sin(2*PI*55*t)*exp(-mod(t,0.46875)*7),0.55*sin(2*PI*(45+95*exp(-mod(t-3.5,0.46875)*24))*t)*exp(-mod(t-3.5,0.46875)*9)+0.18*sin(2*PI*587*t)*exp(-mod(t-3.5,0.234375)*18))";
    } else if (mode === "velocity") {
      // 12s Velocity: 0-3.5s smooth zoom -> 3.5-12s bouncy velocity pulse + soft flash
      vf = [
        `zoompan=z='if(lt(on,105),1.02+0.12*(on/105),1.05+0.18*pow(1-mod(on-105,14)/14,2.2))':x='iw/2-(iw/zoom/2)+if(lt(on,105),sin(on*0.08)*6,sin(on*0.9)*10*pow(1-mod(on-105,14)/14,1.5))':y='ih/2-(ih/zoom/2)+if(lt(on,105),0,cos(on*1.1)*8*pow(1-mod(on-105,14)/14,1.5))':d=${FRAMES}:s=720x1280:fps=30`,
        "eq=brightness='if(lt(n,105),0.02,0.18*lt(mod(n-105,14),2))':contrast=1.10:saturation=1.22",
        `fade=t=in:st=0:d=0.6,fade=t=out:st=${DURATION - 0.8}:d=0.8`,
        "format=yuv420p",
      ].join(",");
      audioExpr = "if(lt(t,3.5),0.22*sin(2*PI*220*t)*exp(-mod(t,0.46875)*6),0.45*sin(2*PI*(50+80*exp(-mod(t-3.5,0.46875)*20))*t)*exp(-mod(t-3.5,0.46875)*8)+0.15*sin(2*PI*440*t)*exp(-mod(t-3.5,0.234375)*14))";
    } else {
      // Viral JJ (128 BPM): 0-3.5s cinematic intro -> 3.5-12s hard beat-drop zoom punch + shake + RGB shift + flash
      vf = [
        `zoompan=z='if(lt(on,105),1.01+0.15*(on/105),1.06+0.20*pow(1-mod(on-105,14)/14,2.8))':x='iw/2-(iw/zoom/2)+if(lt(on,105),0,sin(on*1.6)*14*pow(1-mod(on-105,14)/14,2))':y='ih/2-(ih/zoom/2)+if(lt(on,105),0,cos(on*1.8)*12*pow(1-mod(on-105,14)/14,2))':d=${FRAMES}:s=720x1280:fps=30`,
        "rgbashift=rh=3:bh=-3:edge=smear",
        "eq=brightness='if(lt(n,105),if(gt(n,99),0.28,0),0.20*lt(mod(n-105,14),2))':contrast=1.12:saturation=1.20",
        `fade=t=in:st=0:d=0.5,fade=t=out:st=${DURATION - 0.8}:d=0.8`,
        "format=yuv420p",
      ].join(",");
      // 128 BPM punchy JJ sub-kick + crisp beat drop at 3.5s
      audioExpr = "if(lt(t,3.5),0.24*sin(2*PI*65*t)*exp(-mod(t,0.46875)*8),0.55*sin(2*PI*(48+90*exp(-mod(t-3.5,0.46875)*22))*t)*exp(-mod(t-3.5,0.46875)*8.5)+0.16*sin(2*PI*330*t)*exp(-mod(t-3.5,0.234375)*16))";
    }

    await new Promise((resolve, reject) => {
      execFile(
        "ffmpeg",
        [
          "-y",
          "-loop", "1",
          "-i", inFile,
          "-f", "lavfi",
          "-i", `aevalsrc=${audioExpr}:s=44100:d=${DURATION}`,
          "-vf", vf,
          "-t", String(DURATION),
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-crf", "22",
          "-c:a", "aac",
          "-b:a", "128k",
          "-shortest",
          "-movflags", "+faststart",
          outFile,
        ],
        { timeout: 90_000, maxBuffer: 8 * 1024 * 1024 },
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
  const vids = Object.entries(PRESETS).filter(([, v]) => v.type === "video");
  const imgs = Object.entries(PRESETS).filter(([, v]) => v.type === "image");
  return [
    `✨ *AM EDIT — Alight Motion Viral Preset*`,
    `Reply atau kirim foto dengan caption: *${prefix}amedit <preset>*\n`,
    `🎬 *Preset Video (12 Detik + Beat Audio):*`,
    ...vids.map(([k, v]) => `• *${k}* — ${v.label}\n  _${v.desc}_`),
    `\n🎨 *Preset Foto HD:*`,
    ...imgs.map(([k, v]) => `• *${k}* — ${v.label}`),
    `\nContoh: *${prefix}amedit jj*, *${prefix}amedit phonk*, *${prefix}amedit velocity*`,
  ].join("\n");
}

module.exports = {
  PRESETS,
  resolvePreset,
  renderImagePreset,
  renderViralVideo,
  renderJedagJedugVideo: (buf) => renderViralVideo(buf, "jj"),
  listPresetsText,
};
