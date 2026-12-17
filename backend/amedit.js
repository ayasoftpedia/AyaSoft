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

async function prepareBaseFrame(buf, mode, W = 720, H = 1280) {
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

function parseVideoOptions(extraArgs = [], photoCount = 1) {
  const defaultDur = photoCount <= 3 ? 12 : photoCount === 4 ? 14 : 15;
  let duration = defaultDur;
  let quality = "720p"; // sd/480p | hd/720p | fhd/1080p
  let fps = 30;

  for (const raw of extraArgs) {
    const t = String(raw || "").trim().toLowerCase();
    if (!t) continue;
    const durM = t.match(/^(\d{1,2})(s|d|detik)?$/);
    if (durM) {
      const n = Number(durM[1]);
      if (n >= 10 && n <= 20) duration = n;
      continue;
    }
    if (t === "480p" || t === "sd" || t === "low") quality = "480p";
    else if (t === "720p" || t === "hd") quality = "720p";
    else if (t === "1080p" || t === "fhd" || t === "ultra" || t === "fullhd") quality = "1080p";
    else if (t === "60fps" || t === "60") fps = 60;
    else if (t === "30fps" || t === "30") fps = 30;
  }

  const dims = quality === "1080p" ? [1080, 1920] : quality === "480p" ? [480, 854] : [720, 1280];
  return { duration, quality, fps, width: dims[0], height: dims[1] };
}

async function renderViralVideo(inputBufs, mode = "jj", opts = {}) {
  const bufs = Array.isArray(inputBufs) ? inputBufs.slice(0, 5) : [inputBufs];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayasoft-am-"));
  const outFile = path.join(tmpDir, "out.mp4");
  const count = bufs.length;
  const DURATION = Math.min(20, Math.max(10, Number(opts.duration) || (count <= 3 ? 12 : count === 4 ? 14 : 15)));
  const FPS = opts.fps === 60 ? 60 : 30;
  const W = opts.width || 720;
  const H = opts.height || 1280;
  const beatF = Math.max(10, Math.round(0.46875 * FPS)); // 128 BPM
  const clipDur = +(DURATION / count).toFixed(3);
  const clipFrames = Math.max(FPS, Math.round(clipDur * FPS));

  try {
    const segFiles = [];
    for (let i = 0; i < count; i++) {
      const inFile = path.join(tmpDir, `in_${i}.jpg`);
      const segFile = path.join(tmpDir, `seg_${i}.mp4`);
      const graded = await prepareBaseFrame(bufs[i], mode, W, H);
      fs.writeFileSync(inFile, graded);

      const isIntro = count === 1 || i === 0;
      const dropFrame = count === 1 ? Math.round(3.5 * FPS) : Math.min(Math.round(2.0 * FPS), Math.round(clipFrames * 0.55));
      let vf = "";

      if (mode === "sad") {
        vf = [
          `zoompan=z='1.02+0.15*(on/${clipFrames})':x='iw/2-(iw/zoom/2)+sin(on*0.04)*10':y='ih/2-(ih/zoom/2)+cos(on*0.03)*8':d=${clipFrames}:s=${W}x${H}:fps=${FPS}`,
          "eq=contrast=1.06:saturation=0.92",
          i === 0 ? "fade=t=in:st=0:d=0.8" : "fade=t=in:st=0:d=0.25",
          i === count - 1 ? `fade=t=out:st=${Math.max(0.2, clipDur - 1.0)}:d=1.0` : "null",
          "format=yuv420p",
        ].join(",");
      } else if (mode === "phonk") {
        const zExpr = isIntro
          ? `if(lt(on,${dropFrame}),1.02+0.14*(on/${dropFrame}),1.08+0.22*pow(1-mod(on-${dropFrame},${beatF})/${beatF},3))`
          : `1.08+0.22*pow(1-mod(on,${beatF})/${beatF},3)`;
        const xExpr = isIntro
          ? `iw/2-(iw/zoom/2)+if(lt(on,${dropFrame}),0,sin(on*1.9)*18*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2))`
          : `iw/2-(iw/zoom/2)+sin(on*1.9)*18*pow(1-mod(on,${beatF})/${beatF},2)`;
        const yExpr = isIntro
          ? `ih/2-(ih/zoom/2)+if(lt(on,${dropFrame}),0,cos(on*2.3)*14*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2))`
          : `ih/2-(ih/zoom/2)+cos(on*2.3)*14*pow(1-mod(on,${beatF})/${beatF},2)`;
        const flashExpr = isIntro
          ? `if(lt(n,${dropFrame}),0,0.22*lt(mod(n-${dropFrame},${beatF}),2))`
          : `if(lt(n,3),0.28,0.22*lt(mod(n,${beatF}),2))`;
        vf = [
          `zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=${clipFrames}:s=${W}x${H}:fps=${FPS}`,
          "rgbashift=rh=5:bh=-5:rv=-2:bv=2:edge=smear",
          `eq=brightness='${flashExpr}':contrast=1.14:saturation=1.15`,
          i === 0 ? "fade=t=in:st=0:d=0.5" : "null",
          i === count - 1 ? `fade=t=out:st=${Math.max(0.2, clipDur - 0.7)}:d=0.7` : "null",
          "format=yuv420p",
        ].join(",");
      } else if (mode === "velocity") {
        const zExpr = isIntro
          ? `if(lt(on,${dropFrame}),1.02+0.12*(on/${dropFrame}),1.05+0.18*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2.2))`
          : `1.05+0.18*pow(1-mod(on,${beatF})/${beatF},2.2)`;
        const flashExpr = isIntro
          ? `if(lt(n,${dropFrame}),0.02,0.18*lt(mod(n-${dropFrame},${beatF}),2))`
          : `if(lt(n,3),0.24,0.18*lt(mod(n,${beatF}),2))`;
        vf = [
          `zoompan=z='${zExpr}':x='iw/2-(iw/zoom/2)+sin(on*0.9)*10*pow(1-mod(on,${beatF})/${beatF},1.5)':y='ih/2-(ih/zoom/2)+cos(on*1.1)*8*pow(1-mod(on,${beatF})/${beatF},1.5)':d=${clipFrames}:s=${W}x${H}:fps=${FPS}`,
          `eq=brightness='${flashExpr}':contrast=1.10:saturation=1.22`,
          i === 0 ? "fade=t=in:st=0:d=0.5" : "null",
          i === count - 1 ? `fade=t=out:st=${Math.max(0.2, clipDur - 0.7)}:d=0.7` : "null",
          "format=yuv420p",
        ].join(",");
      } else {
        // Viral JJ 128 BPM (no watermark)
        const zExpr = isIntro
          ? `if(lt(on,${dropFrame}),1.01+0.15*(on/${dropFrame}),1.06+0.20*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2.8))`
          : `1.06+0.20*pow(1-mod(on,${beatF})/${beatF},2.8)`;
        const xExpr = isIntro
          ? `iw/2-(iw/zoom/2)+if(lt(on,${dropFrame}),0,sin(on*1.6)*14*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2))`
          : `iw/2-(iw/zoom/2)+sin(on*1.6)*14*pow(1-mod(on,${beatF})/${beatF},2)`;
        const yExpr = isIntro
          ? `ih/2-(ih/zoom/2)+if(lt(on,${dropFrame}),0,cos(on*1.8)*12*pow(1-mod(on-${dropFrame},${beatF})/${beatF},2))`
          : `ih/2-(ih/zoom/2)+cos(on*1.8)*12*pow(1-mod(on,${beatF})/${beatF},2)`;
        const flashExpr = isIntro
          ? `if(lt(n,${dropFrame}),if(gt(n,${Math.max(1, dropFrame - 5)}),0.28,0),0.20*lt(mod(n-${dropFrame},${beatF}),2))`
          : `if(lt(n,3),0.28,0.20*lt(mod(n,${beatF}),2))`;
        vf = [
          `zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=${clipFrames}:s=${W}x${H}:fps=${FPS}`,
          "rgbashift=rh=3:bh=-3:edge=smear",
          `eq=brightness='${flashExpr}':contrast=1.12:saturation=1.20`,
          i === 0 ? "fade=t=in:st=0:d=0.4" : "null",
          i === count - 1 ? `fade=t=out:st=${Math.max(0.2, clipDur - 0.7)}:d=0.7` : "null",
          "format=yuv420p",
        ].join(",");
      }

      await new Promise((resolve, reject) => {
        execFile(
          "ffmpeg",
          ["-y", "-loop", "1", "-i", inFile, "-vf", vf, "-t", String(clipDur), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-an", segFile],
          { timeout: 60_000, maxBuffer: 5 * 1024 * 1024 },
          (err, _o, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve())
        );
      });
      segFiles.push(segFile);
    }

    const listFile = path.join(tmpDir, "list.txt");
    fs.writeFileSync(listFile, segFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));

    let audioExpr = "";
    if (mode === "sad") {
      audioExpr = "0.22*sin(2*PI*110*t)*exp(-mod(t,2)*1.2)+0.16*sin(2*PI*164.8*t)*exp(-mod(t,2)*1.4)+0.12*sin(2*PI*220*t)*0.5*(1+sin(2*PI*0.25*t))";
    } else if (mode === "phonk") {
      audioExpr = "if(lt(t,2.0),0.25*sin(2*PI*55*t)*exp(-mod(t,0.46875)*7),0.55*sin(2*PI*(45+95*exp(-mod(t-2.0,0.46875)*24))*t)*exp(-mod(t-2.0,0.46875)*9)+0.18*sin(2*PI*587*t)*exp(-mod(t-2.0,0.234375)*18))";
    } else if (mode === "velocity") {
      audioExpr = "if(lt(t,2.0),0.22*sin(2*PI*220*t)*exp(-mod(t,0.46875)*6),0.45*sin(2*PI*(50+80*exp(-mod(t-2.0,0.46875)*20))*t)*exp(-mod(t-2.0,0.46875)*8)+0.15*sin(2*PI*440*t)*exp(-mod(t-2.0,0.234375)*14))";
    } else {
      audioExpr = "if(lt(t,2.0),0.24*sin(2*PI*65*t)*exp(-mod(t,0.46875)*8),0.55*sin(2*PI*(48+90*exp(-mod(t-2.0,0.46875)*22))*t)*exp(-mod(t-2.0,0.46875)*8.5)+0.16*sin(2*PI*330*t)*exp(-mod(t-2.0,0.234375)*16))";
    }

    await new Promise((resolve, reject) => {
      execFile(
        "ffmpeg",
        [
          "-y",
          "-f", "concat", "-safe", "0", "-i", listFile,
          "-f", "lavfi", "-i", `aevalsrc='${audioExpr}':s=44100:d=${DURATION}`,
          "-c:v", "copy",
          "-c:a", "aac", "-b:a", "128k",
          "-shortest",
          "-movflags", "+faststart",
          outFile,
        ],
        { timeout: 60_000, maxBuffer: 5 * 1024 * 1024 },
        (err, _o, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve())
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
    `✨ *AM EDIT — Alight Motion Viral Preset (No Watermark)*`,
    `• *1 Foto:* Kirim/reply foto + *${prefix}amedit <preset>*`,
    `• *2–5 Foto:* Kirim/reply foto satu-satu dengan *${prefix}amedit add*, lalu ketik *${prefix}amedit jj* (atau *phonk* / *velocity* / *sad*)`,
    `• *Opsi Tambahan (Opsional, boleh skip untuk default):* durasi \`10s\`–\`20s\`, grafik \`480p\` / \`720p\` / \`1080p\`, fps \`30fps\` / \`60fps\``,
    `  Contoh: *${prefix}amedit jj 15s 1080p 60fps* atau langsung *${prefix}amedit jj*`,
    `• *Reset antrean foto:* *${prefix}amedit clear*\n`,
    `🎬 *Preset Video (12–15 Detik + Beat Audio):*`,
    ...vids.map(([k, v]) => `• *${k}* — ${v.label}\n  _${v.desc}_`),
    `\n🎨 *Preset Foto HD:*`,
    ...imgs.map(([k, v]) => `• *${k}* — ${v.label}`),
  ].join("\n");
}

module.exports = {
  PRESETS,
  resolvePreset,
  parseVideoOptions,
  renderImagePreset,
  renderViralVideo,
  renderJedagJedugVideo: (buf) => renderViralVideo(buf, "jj"),
  listPresetsText,
};
