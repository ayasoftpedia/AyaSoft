const { db } = require("./db");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const yts = require("yt-search");
const { downloadMediaMessage, downloadContentFromMessage } = require("@whiskeysockets/baileys");
const fb = require("./feedback");

let ffmpegPath = "ffmpeg";
const FONT_PATH = path.join(__dirname, "font.ttf");
const HANDWRITING_FONT = path.join(__dirname, "handwriting.ttf");
try { const sp = require("ffmpeg-static"); if (sp && fs.existsSync(sp)) ffmpegPath = sp; } catch {}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, args, { maxBuffer: 25 * 1024 * 1024 }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function getQuotedOrSelfMedia(msg, jid) {
  const raw = msg.message?.ephemeralMessage?.message || msg.message || {};
  const ctx = raw.extendedTextMessage?.contextInfo || raw.imageMessage?.contextInfo || raw.videoMessage?.contextInfo;
  const q = ctx?.quotedMessage?.ephemeralMessage?.message || ctx?.quotedMessage;
  if (q && (q.audioMessage || q.videoMessage || q.imageMessage || q.stickerMessage)) {
    return { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: q };
  }
  if (raw.audioMessage || raw.videoMessage || raw.imageMessage || raw.stickerMessage) {
    return { key: msg.key, message: raw };
  }
  return null;
}

const EPHOTO_URLS = {
  pencil: "https://en.ephoto360.com/create-a-pencil-sketch-text-effect-online-515.html",
  neon: "https://en.ephoto360.com/create-colorful-neon-light-text-effects-online-797.html",
  glitch: "https://en.ephoto360.com/create-digital-glitch-text-effects-online-767.html",
  blackpink: "https://en.ephoto360.com/create-blackpink-logo-online-free-607.html",
  marvel: "https://en.ephoto360.com/create-thor-logo-style-text-effects-online-for-free-796.html",
  glow: "https://en.ephoto360.com/advanced-glow-effects-74.html"
};

async function tryEphoto(cmd, text) {
  const eUrl = EPHOTO_URLS[cmd];
  if (!eUrl) return null;
  try {
    const mumaker = require("mumaker");
    const res = await mumaker.ephoto(eUrl, text);
    return res?.image || null;
  } catch {
    return null;
  }
}

const viewOnceCache = new Map();
function unwrapViewOnce(m) {
  let cur = m;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur.deviceSentMessage?.message) cur = cur.deviceSentMessage.message;
    else if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message;
    else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message;
    else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message;
    else if (cur.viewOnceMessageV2Extension?.message) cur = cur.viewOnceMessageV2Extension.message;
    else break;
  }
  return cur;
}
function cacheViewOnce(msg, jid) {
  if (!msg?.key?.id || !msg?.message) return;
  const raw = msg.message;
  const inner = unwrapViewOnce(raw);
  const rawStr = JSON.stringify(Object.keys(raw || {}));
  const isVo = !!(
    rawStr.includes("viewOnce") ||
    inner?.imageMessage?.viewOnce || inner?.videoMessage?.viewOnce || inner?.audioMessage?.viewOnce ||
    raw.deviceSentMessage?.message?.viewOnceMessage || raw.deviceSentMessage?.message?.viewOnceMessageV2 ||
    raw.ephemeralMessage?.message?.viewOnceMessage || raw.ephemeralMessage?.message?.viewOnceMessageV2
  );
  if (isVo && (inner?.imageMessage || inner?.videoMessage || inner?.audioMessage)) {
    viewOnceCache.set(`${jid}|${msg.key.id}`, inner);
    if (viewOnceCache.size > 100) viewOnceCache.delete(viewOnceCache.keys().next().value);
  }
}

const AUDIO_FILTERS = {
  bass: "equalizer=f=54:width_type=o:width=2:g=18",
  nightcore: "asetrate=44100*1.25,aresample=44100,atempo=1.05",
  slow: "atempo=0.75",
  fast: "atempo=1.4",
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
  tupai: "asetrate=44100*1.6,aresample=44100",
  reverse: "areverse",
  earrape: "volume=12"
};

const KHODAM_LIST = [
  "Macan Putih", "Naga Api", "Tuyul Matic", "Kucing Oren", "Harimau Sumatera",
  "Kulkas 2 Pintu", "Raja Jin", "Burung Garuda", "Sapu Terbang", "Elang Hitam",
  "Pecel Lele", "Ular Kobra", "Serigala Bulan", "Batu Akik", "Kera Sakti"
];

const EXTRA_COMMANDS = new Set([
  "aiimage", "aiimg", "attp", "brat2", "readviewonce", "removebackground", "snobg", "blackpink", "glitch", "glow", "marvel", "neon", "pencil", "blur", "hartatahta", "nulis", "ttp", "smeme", "trigger", "wikipedia", "cuaca", "ytsearch",
  "tomp3", "tovn", "bass", "nightcore", "slow", "fast", "robot", "tupai", "reverse", "earrape",
  "ebase64", "dbase64", "ehex", "dhex", "halah", "heleh", "hilih", "holoh", "huluh",
  "readmore", "qrcode", "shortlink", "translate",
  "cekkhodam", "apakah", "kapankah", "siapakah", "rate", "alay", "randomnumber"
]);

async function handleExtraCommands(sock, msg, command, args, { jid }) {
  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: msg });
  const text = args.join(" ").trim();

  if (command === "readviewonce") {
    const raw = msg.message?.ephemeralMessage?.message || msg.message || {};
    const ctx = raw.extendedTextMessage?.contextInfo;
    let q = (ctx?.stanzaId && viewOnceCache.get(`${jid}|${ctx.stanzaId}`)) || ctx?.quotedMessage;
    if (!q) return reply("Reply pesan *sekali lihat (View Once)* foto, video, atau VN dengan .rvo");
    for (let i = 0; i < 4 && q; i++) {
      if (q.ephemeralMessage?.message) q = q.ephemeralMessage.message;
      else if (q.viewOnceMessage?.message) q = q.viewOnceMessage.message;
      else if (q.viewOnceMessageV2?.message) q = q.viewOnceMessageV2.message;
      else if (q.viewOnceMessageV2Extension?.message) q = q.viewOnceMessageV2Extension.message;
      else break;
    }
    const mType = q?.imageMessage ? "image" : q?.videoMessage ? "video" : q?.audioMessage ? "audio" : null;
    const mObj = mType ? q[`${mType}Message`] : null;
    if (!mType || !mObj) return reply("Pesan yang di-reply bukan media sekali lihat (foto/video/VN).");
    try {
      let buf;
      try {
        const stream = await downloadContentFromMessage(mObj, mType);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        buf = Buffer.concat(chunks);
      } catch {
        const target = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: q };
        buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      }
      if (mType === "image") {
        await sock.sendMessage(jid, { image: buf, caption: mObj.caption || "" }, { quoted: msg });
      } else if (mType === "video") {
        await sock.sendMessage(jid, { video: buf, caption: mObj.caption || "" }, { quoted: msg });
      } else if (mType === "audio") {
        await sock.sendMessage(jid, { audio: buf, mimetype: mObj.mimetype || "audio/ogg; codecs=opus", ptt: !!mObj.ptt }, { quoted: msg });
      }
    } catch (err) {
      console.error("[RVO]", err.message);
      await reply(fb.error);
    }
    return true;
  }

  if (command === "removebackground" || command === "snobg") {
    const target = getQuotedOrSelfMedia(msg, jid);
    if (!target || (!target.message.imageMessage && !target.message.stickerMessage)) {
      return reply(`Kirim atau reply *foto/stiker* dengan .${command}.`);
    }
    try {
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      const rbgKey = (db.owner?.removeBgKey || "").trim();
      let outBuf = null;

      if (rbgKey) {
        const form = new FormData();
        form.append("image_file", new Blob([buf], { type: "image/jpeg" }), "image.jpg");
        form.append("size", "auto");
        const res = await fetch("https://api.remove.bg/v1.0/removebg", {
          method: "POST",
          headers: { "X-Api-Key": rbgKey },
          body: form
        }).catch(() => null);
        if (res?.ok) outBuf = Buffer.from(await res.arrayBuffer());
      }

      if (!outBuf) {
        // Free no-API-key AI background removal (RMBG-2.0 via HF Gradio Space)
        const hfBase = "https://not-lain-background-removal.hf.space/gradio_api";
        const upForm = new FormData();
        upForm.append("files", new Blob([buf], { type: "image/jpeg" }), "input.jpg");
        const upRes = await fetch(`${hfBase}/upload`, { method: "POST", body: upForm });
        if (!upRes.ok) throw new Error("HF upload " + upRes.status);
        const upJson = await upRes.json();
        const uploadedPath = Array.isArray(upJson) ? upJson[0] : null;
        if (!uploadedPath) throw new Error("HF upload empty");

        const callRes = await fetch(`${hfBase}/call/image`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: [{ path: uploadedPath, meta: { _type: "gradio.FileData" } }] })
        });
        if (!callRes.ok) throw new Error("HF call " + callRes.status);
        const { event_id } = await callRes.json();
        if (!event_id) throw new Error("HF no event_id");

        const sseRes = await fetch(`${hfBase}/call/image/${event_id}`);
        if (!sseRes.ok) throw new Error("HF sse " + sseRes.status);
        const sseText = await sseRes.text();
        const completeLine = sseText.split("\n").find((l, i, arr) => l.startsWith("data:") && arr[i - 1]?.includes("complete"));
        if (!completeLine) throw new Error("HF incomplete");
        const parsed = JSON.parse(completeLine.slice(5).trim());
        const outUrl = parsed?.[1]?.url || parsed?.[0]?.[1]?.url || parsed?.[0]?.url;
        if (!outUrl) throw new Error("HF no output url");

        const imgRes = await fetch(outUrl);
        if (!imgRes.ok) throw new Error("HF img " + imgRes.status);
        outBuf = Buffer.from(await imgRes.arrayBuffer());
      }

      if (command === "snobg") {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "snobg-"));
        const inp = path.join(dir, "in.png");
        const out = path.join(dir, "out.webp");
        try {
          fs.writeFileSync(inp, outBuf);
          await runFfmpeg(["-y", "-i", inp, "-vf", "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba", "-frames:v", "1", "-c:v", "libwebp", "-q:v", "80", out]);
          await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } else {
        await sock.sendMessage(jid, { image: outBuf }, { quoted: msg });
      }
    } catch (err) {
      console.error("[REMOVEBG]", err.message);
      await reply(fb.error);
    }
    return true;
  }

  if (command === "pencil") {
    const target = getQuotedOrSelfMedia(msg, jid);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pen-"));
    const out = path.join(dir, "out.jpg");
    try {
      if (target && target.message.imageMessage) {
        const inp = path.join(dir, "in.jpg");
        fs.writeFileSync(inp, await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage }));
        await runFfmpeg([
          "-y", "-i", inp,
          "-vf", "format=gray,edgedetect=low=0.08:high=0.22,negate,eq=contrast=1.5:brightness=0.05",
          "-frames:v", "1", out
        ]);
        await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
      } else {
        if (!text) return reply("Contoh: .pencil Ayasoft atau reply foto dengan .pencil");
        const eImg = await tryEphoto("pencil", text);
        if (eImg) {
          await sock.sendMessage(jid, { image: { url: eImg } }, { quoted: msg });
          return true;
        }
        const safe = text.toUpperCase().slice(0, 22).replace(/[':\\]/g, "");
        await runFfmpeg([
          "-y", "-f", "lavfi", "-i", "color=c=#ece8dc:s=900x450:d=1",
          "-vf",
          `noise=alls=8:allf=t,` +
          `drawtext=fontfile='${FONT_PATH}':text='${safe}':fontcolor=#2b2b2b@0.85:borderw=4:bordercolor=#757575@0.5:shadowx=3:shadowy=3:shadowcolor=#9e9e9e@0.6:fontsize=88:x=(w-text_w)/2:y=(h-text_h)/2,` +
          `edgedetect=mode=colormix:low=0.1:high=0.3,format=gray,eq=contrast=1.35:brightness=0.12`,
          "-frames:v", "1", out
        ]);
        await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
      }
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  const TEXTMAKER_STYLES = {

    neon: { bg: "#090418", fg: "#00f5ff", border: "#ff00e5", bw: 6, size: 88 },
    glitch: { bg: "#0b0b0f", fg: "#ffffff", border: "#ff0055", bw: 6, size: 88 },
    blackpink: { bg: "#0d0d0d", fg: "#ff69b4", border: "#ff1493", bw: 5, size: 86 },
    marvel: { bg: "#b71c1c", fg: "#ffffff", border: "#000000", bw: 5, size: 92 },
    glow: { bg: "#0a0f1e", fg: "#ffe082", border: "#ff8f00", bw: 6, size: 88 }
  };
  if (TEXTMAKER_STYLES[command]) {
    if (!text) return reply(`Contoh: .${command} Ayasoft`);
    const eImg = await tryEphoto(command, text);
    if (eImg) {
      await sock.sendMessage(jid, { image: { url: eImg } }, { quoted: msg });
      return true;
    }
    const st = TEXTMAKER_STYLES[command];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-"));
    const out = path.join(dir, "out.jpg");
    try {
      const safe = text.toUpperCase().slice(0, 22).replace(/[':\\]/g, "");
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", `color=c=${st.bg}:s=900x450:d=1`,
        "-vf", `drawtext=fontfile='${FONT_PATH}':text='${safe}':fontcolor=${st.fg}:borderw=${st.bw}:bordercolor=${st.border}:fontsize=${st.size}:x=(w-text_w)/2:y=(h-text_h)/2`,
        "-frames:v", "1", out
      ]);
      await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "brat2") {
    if (!text) return reply("Contoh: .brat2 kalo udah sombong dilarang minta tolong");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brat2-"));
    const out = path.join(dir, "out.webp");
    try {
      const words = text.slice(0, 90).split(/\s+/).filter(Boolean).slice(0, 12);
      const concatLines = [];
      let totalDur = 0;
      for (let i = 0; i < words.length; i++) {
        const partial = words.slice(0, i + 1).join(" ").replace(/(.{1,14})(\s|$)/g, "$1\n").trim();
        const lines = partial.split("\n").length;
        const fontSize = lines <= 2 ? 74 : lines <= 4 ? 58 : 46;
        const tf = path.join(dir, `t_${i}.txt`);
        const img = path.join(dir, `f_${i}.png`);
        fs.writeFileSync(tf, partial, "utf8");
        await runFfmpeg([
          "-y", "-f", "lavfi", "-i", "color=c=white:s=512x512:d=1",
          "-vf", `drawtext=fontfile='${FONT_PATH}':textfile='${tf}':fontcolor=black:fontsize=${fontSize}:line_spacing=10:x=(w-text_w)/2:y=(h-text_h)/2:text_align=C`,
          "-frames:v", "1", img
        ]);
        const dur = i === words.length - 1 ? 1.5 : 0.28;
        totalDur += dur;
        concatLines.push(`file '${img}'\nduration ${dur}`);
      }
      concatLines.push(`file '${path.join(dir, `f_${words.length - 1}.png`)}'`);
      const listFile = path.join(dir, "list.txt");
      fs.writeFileSync(listFile, concatLines.join("\n"), "utf8");
      const shineStart = Math.max(0.4, totalDur - 1.0).toFixed(2);
      await runFfmpeg([
        "-y",
        "-f", "concat", "-safe", "0", "-i", listFile,
        "-f", "lavfi", "-t", totalDur.toFixed(2), "-i", "color=c=white@0.88:s=95x700:r=12,format=rgba,rotate=0.35:fillcolor=none:ow=320:oh=700",
        "-filter_complex",
        `[0:v]fps=12,format=rgba[v0];[v0][1:v]overlay=x='if(gte(t,${shineStart}),(t-${shineStart})*950-220,-400)':y=-90,format=rgba[out]`,
        "-map", "[out]",
        "-c:v", "libwebp", "-lossless", "0", "-q:v", "70", "-loop", "0", out
      ]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "attp") {
    if (!text) return reply("Contoh: .attp Halo Dunia");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "attp-"));
    const out = path.join(dir, "out.webp");
    try {
      const safe = text.slice(0, 45).replace(/[':\\]/g, "");
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", "color=c=black@0.0:s=512x512:d=1.6:r=10",
        "-vf", `format=rgba,drawtext=fontfile='${FONT_PATH}':text='${safe}':fontcolor=yellow:borderw=6:bordercolor=black:fontsize=56:x=(w-text_w)/2:y=(h-text_h)/2,hue=h=360*t/1.6`,
        "-c:v", "libwebp", "-lossless", "0", "-q:v", "70", "-loop", "0", out
      ]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "blur") {
    const target = getQuotedOrSelfMedia(msg, jid);
    if (!target || !target.message.imageMessage) return reply("Kirim atau reply *foto* dengan .blur.");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blur-"));
    const inp = path.join(dir, "in.jpg");
    const out = path.join(dir, "out.jpg");
    try {
      fs.writeFileSync(inp, await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage }));
      await runFfmpeg(["-y", "-i", inp, "-vf", "boxblur=10:2", out]);
      await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "hartatahta") {
    if (!text) return reply("Contoh: .hartatahta Kamu");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ht-"));
    const out = path.join(dir, "out.jpg");
    try {
      const safe = text.toUpperCase().slice(0, 18).replace(/[':\\]/g, "");
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", "color=c=#111111:s=720x720:d=1",
        "-vf",
        `drawtext=fontfile='${FONT_PATH}':text='HARTA':fontcolor=#ff69b4:fontsize=110:x=(w-text_w)/2:y=140,` +
        `drawtext=fontfile='${FONT_PATH}':text='TAHTA':fontcolor=#00e5ff:fontsize=110:x=(w-text_w)/2:y=295,` +
        `drawtext=fontfile='${FONT_PATH}':text='${safe}':fontcolor=#ffd54f:fontsize=105:x=(w-text_w)/2:y=450`,
        "-frames:v", "1", out
      ]);
      await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "nulis") {
    if (!text) return reply("Contoh: .nulis Hari ini cuaca cerah sekali");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nulis-"));
    const txtFile = path.join(dir, "text.txt");
    const out = path.join(dir, "out.jpg");
    try {
      const wrapped = text.slice(0, 400).replace(/(.{1,36})(\s|$)/g, "$1\n").trim();
      fs.writeFileSync(txtFile, wrapped, "utf8");
      const today = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" });
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", "color=c=#faf6eb:s=820x1060:d=1",
        "-vf",
        `drawgrid=x=0:y=110:w=820:h=46:t=1:c=#90caf9@0.55,` +
        `drawbox=x=0:y=0:w=820:h=109:color=#faf6eb:t=fill,` +
        `drawbox=x=0:y=108:w=820:h=2:color=#e57373@0.85:t=fill,` +
        `drawbox=x=86:y=0:w=2:h=1060:color=#e57373@0.85:t=fill,` +
        `drawbox=x=92:y=0:w=1:h=1060:color=#e57373@0.55:t=fill,` +
        `drawtext=fontfile='${HANDWRITING_FONT}':text='Tgl: ${today}':fontcolor=#37474f:fontsize=20:x=620:y=68,` +
        `drawtext=fontfile='${HANDWRITING_FONT}':textfile='${txtFile}':fontcolor=#1a237e@0.92:fontsize=29:line_spacing=17:x=108:y=118`,
        "-frames:v", "1", out
      ]);
      await sock.sendMessage(jid, { image: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "ttp") {
    if (!text) return reply("Contoh: .ttp Halo Dunia");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ttp-"));
    const out = path.join(dir, "out.webp");
    try {
      const safe = text.slice(0, 60).replace(/[':\\]/g, "");
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", "color=c=black@0.0:s=512x512:d=1",
        "-vf", `format=rgba,drawtext=fontfile='${FONT_PATH}':text='${safe}':fontcolor=white:borderw=6:bordercolor=black:fontsize=56:x=(w-text_w)/2:y=(h-text_h)/2`,
        "-frames:v", "1", "-c:v", "libwebp", "-lossless", "0", "-q:v", "80", out
      ]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "smeme") {
    const target = getQuotedOrSelfMedia(msg, jid);
    if (!target || (!target.message.imageMessage && !target.message.stickerMessage)) {
      return reply("Kirim atau reply *foto/stiker* dengan .smeme teks atas|teks bawah.");
    }
    const hasPipe = text.includes("|");
    const [topRaw, botRaw] = hasPipe ? text.split("|") : ["", text];
    const top = (topRaw || "").trim().slice(0, 40).replace(/[':\\]/g, "");
    const bot = (botRaw || "").trim().slice(0, 40).replace(/[':\\]/g, "");
    if (!top && !bot) return reply("Contoh: .smeme teks atas|teks bawah");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smeme-"));
    const inp = path.join(dir, target.message.stickerMessage ? "in.webp" : "in.jpg");
    const out = path.join(dir, "out.webp");
    try {
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      fs.writeFileSync(inp, buf);
      const filters = ["scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba"];
      if (top) filters.push(`drawtext=fontfile='${FONT_PATH}':text='${top}':fontcolor=white:borderw=5:bordercolor=black:fontsize=46:x=(w-text_w)/2:y=24`);
      if (bot) filters.push(`drawtext=fontfile='${FONT_PATH}':text='${bot}':fontcolor=white:borderw=5:bordercolor=black:fontsize=46:x=(w-text_w)/2:y=h-text_h-24`);
      await runFfmpeg(["-y", "-i", inp, "-vf", filters.join(","), "-frames:v", "1", "-c:v", "libwebp", "-q:v", "80", out]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "trigger") {
    const target = getQuotedOrSelfMedia(msg, jid);
    if (!target || (!target.message.imageMessage && !target.message.stickerMessage)) {
      return reply("Kirim atau reply *foto/stiker* dengan .trigger.");
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trig-"));
    const inp = path.join(dir, target.message.stickerMessage ? "in.webp" : "in.jpg");
    const out = path.join(dir, "out.webp");
    try {
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      fs.writeFileSync(inp, buf);
      await runFfmpeg([
        "-y", "-loop", "1", "-t", "1.5", "-i", inp,
        "-vf", `scale=560:560:force_original_aspect_ratio=increase,crop=512:512:24+16*sin(20*t):24+16*cos(25*t),colorbalance=rs=.35,drawbox=y=ih-90:color=red@0.85:width=iw:height=90:t=fill,drawtext=fontfile='${FONT_PATH}':text='TRIGGERED':fontcolor=white:fontsize=62:x=(w-text_w)/2:y=h-76,fps=15,format=rgba`,
        "-c:v", "libwebp", "-lossless", "0", "-q:v", "55", "-loop", "0", out
      ]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(out) }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "aiimage" || command === "aiimg") {
    if (!text) return reply("Masukkan deskripsi gambar. Contoh: .aiimage kucing cyberpunk neon");
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(text)}?width=1024&height=1024&nologo=true`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      await sock.sendMessage(jid, { image: buf, caption: `*AI Image*\nPrompt: ${text}` }, { quoted: msg });
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "wikipedia") {
    if (!text) return reply("Masukkan topik. Contoh: .wikipedia Indonesia");
    try {
      const sRes = await fetch(`https://id.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(text)}&limit=1&format=json`).then((r) => r.json());
      const title = sRes?.[1]?.[0];
      if (!title) return reply(`Artikel Wikipedia untuk *${text}* tidak ditemukan.`);
      const sum = await fetch(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`).then((r) => r.json());
      await reply(`*Wikipedia: ${sum.title || title}*\n\n${sum.extract || "Tidak ada ringkasan."}\n\n${sum.content_urls?.desktop?.page || sRes?.[3]?.[0] || ""}`);
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "cuaca") {
    if (!text) return reply("Masukkan nama kota. Contoh: .cuaca Jakarta");
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(text)}?format=j1`).then((r) => r.json());
      const cur = res?.current_condition?.[0];
      if (!cur) return reply(`Data cuaca untuk *${text}* tidak ditemukan.`);
      const desc = cur.weatherDesc?.[0]?.value || "-";
      await reply(
        `*Cuaca ${text}*\n\n` +
        `• Kondisi   : ${desc}\n` +
        `• Suhu      : ${cur.temp_C}°C (terasa ${cur.FeelsLikeC}°C)\n` +
        `• Kelembapan: ${cur.humidity}%\n` +
        `• Angin     : ${cur.windspeedKmph} km/jam`
      );
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "ytsearch") {
    if (!text) return reply("Masukkan kata kunci YouTube. Contoh: .ytsearch duka last child");
    try {
      const r = await yts(text);
      const vids = (r.videos || []).slice(0, 6);
      if (!vids.length) return reply("Video tidak ditemukan.");
      const list = vids.map((v, i) => `${i + 1}. *${v.title}*\n   Durasi: ${v.timestamp} | Views: ${v.views}\n   ${v.url}`).join("\n\n");
      await reply(`*YouTube Search: ${text}*\n\n${list}`);
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "tomp3" || command === "tovn" || AUDIO_FILTERS[command]) {
    const target = getQuotedOrSelfMedia(msg, jid);
    if (!target || (!target.message.audioMessage && !target.message.videoMessage)) {
      return reply(`Reply audio/VN/video dengan .${command}.`);
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "afx-"));
    const inp = path.join(dir, target.message.videoMessage ? "in.mp4" : "in.ogg");
    const isVn = command === "tovn";
    const out = path.join(dir, isVn ? "out.ogg" : "out.mp3");
    try {
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      fs.writeFileSync(inp, buf);
      const ffArgs = ["-y", "-i", inp, "-vn"];
      if (AUDIO_FILTERS[command]) ffArgs.push("-af", AUDIO_FILTERS[command]);
      if (isVn) ffArgs.push("-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "64k", out);
      else ffArgs.push("-c:a", "libmp3lame", "-b:a", "128k", out);
      await runFfmpeg(ffArgs);
      const outBuf = fs.readFileSync(out);
      await sock.sendMessage(jid, {
        audio: outBuf,
        mimetype: isVn ? "audio/ogg; codecs=opus" : "audio/mpeg",
        ptt: isVn
      }, { quoted: msg });
    } catch {
      await reply(fb.error);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }

  if (command === "ebase64") return reply(text ? Buffer.from(text).toString("base64") : "Contoh: `.ebase64 Halo`");
  if (command === "dbase64") return reply(text ? Buffer.from(text, "base64").toString("utf8") : "Contoh: `.dbase64 SGFsbw==`");
  if (command === "ehex") return reply(text ? Buffer.from(text).toString("hex") : "Contoh: `.ehex Halo`");
  if (command === "dhex") return reply(text ? Buffer.from(text, "hex").toString("utf8") : "Contoh: `.dhex 48616c6f`");

  if (["halah", "heleh", "hilih", "holoh", "huluh"].includes(command)) {
    if (!text) return reply(`Contoh: .${command} aku suka kamu`);
    const v = command[1];
    return reply(text.replace(/[aiueo]/g, v).replace(/[AIUEO]/g, v.toUpperCase()));
  }

  if (command === "readmore") {
    const [a, b] = text.split("|");
    if (!a || !b) return reply("Gunakan: .readmore teks depan|teks tersembunyi");
    return reply(`${a.trim()}${"\u200B".repeat(4001)}${b.trim()}`);
  }

  if (command === "qrcode") {
    if (!text) return reply("Contoh: .qrcode https://ayasoft.my.id");
    try {
      const res = await fetch(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(text)}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await sock.sendMessage(jid, { image: buf, caption: `*QR Code*\n${text}` }, { quoted: msg });
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "shortlink") {
    if (!text || !/^https?:\/\//i.test(text)) return reply(fb.invalidLink);
    try {
      const short = await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(text)}`).then((r) => r.text());
      await reply(`*Shortlink:*\n${short.trim()}`);
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "translate") {
    const lang = (args[0] || "").toLowerCase();
    const bodyTxt = args.slice(1).join(" ").trim();
    if (!lang || !bodyTxt) return reply("Contoh: .translate en Halo apa kabar");
    try {
      const data = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(bodyTxt)}`).then((r) => r.json());
      const translated = (data?.[0] || []).map((x) => x[0]).join("");
      await reply(`*Translate (${lang}):*\n${translated}`);
    } catch {
      await reply(fb.error);
    }
    return true;
  }

  if (command === "cekkhodam") {
    const name = text || msg.pushName || "Kamu";
    const pick = KHODAM_LIST[Math.floor(Math.random() * KHODAM_LIST.length)];
    const auras = ["Tenang tapi mematikan", "Suka begadang", "Hoki dadakan", "Aura misterius", "Santai tapi berkelas", "Penuh karisma", "Gampang bikin orang nyaman"];
    const aura = auras[Math.floor(Math.random() * auras.length)];
    return reply(
      `*CEK KHODAM*\n\n` +
      `• Nama : ${name}\n` +
      `• Khodam : *${pick}*\n` +
      `• Aura : ${aura}`
    );
  }
  if (command === "apakah") {
    if (!text) return reply("Contoh: .apakah hari ini bakal lancar?");
    const pool = [
      { t: "Jelas iya, nggak perlu diragukan lagi.", c: [88, 99] },
      { t: "Kemungkinan besar iya, jalani aja.", c: [75, 90] },
      { t: "Kelihatannya mengarah ke iya.", c: [65, 80] },
      { t: "Bisa jadi, tergantung langkahmu setelah ini.", c: [45, 65] },
      { t: "Masih 50:50, belum bisa dipastikan sekarang.", c: [45, 55] },
      { t: "Sepertinya belum untuk saat ini.", c: [25, 45] },
      { t: "Kecil kemungkinannya, mending cari opsi lain.", c: [10, 30] },
      { t: "Nggak deh, fokus ke hal lain aja.", c: [5, 20] },
      { t: "Iya, tapi butuh sedikit usaha ekstra.", c: [70, 85] },
      { t: "Besar peluangnya kalau kamu mulai dari sekarang.", c: [78, 92] }
    ];
    const p = pool[Math.floor(Math.random() * pool.length)];
    const conf = p.c[0] + Math.floor(Math.random() * (p.c[1] - p.c[0] + 1));
    return reply(
      `*Pertanyaan:* ${text}\n` +
      `*Jawaban:* ${p.t}\n` +
      `_Tingkat keyakinan: ${conf}%_`
    );
  }
  if (command === "kapankah") {
    if (!text) return reply("Contoh: .kapankah aku sukses?");
    const ans = [
      "Dalam hitungan jam dari sekarang.",
      "Besok, siap-siap aja.",
      "Sekitar 2–3 hari lagi.",
      "Akhir minggu ini.",
      "Awal bulan depan.",
      "Dalam beberapa bulan ke depan.",
      "Tahun ini juga, tinggal tunggu momennya.",
      "Lebih cepat dari yang kamu kira.",
      "Tepat di saat kamu sudah siap menerimanya.",
      "Nggak lama lagi, asal tetap konsisten."
    ];
    return reply(
      `*Pertanyaan:* ${text}\n` +
      `*Perkiraan:* ${ans[Math.floor(Math.random() * ans.length)]}`
    );
  }
  if (command === "siapakah") {
    if (!text) return reply("Contoh: .siapakah yang paling rajin?");
    const ans = [
      "Kamu sendiri orangnya.",
      "Orang yang terakhir kali chat kamu.",
      "Salah satu teman terdekatmu.",
      "Seseorang yang lagi kamu pikirin sekarang.",
      "Admin grup ini.",
      "Orang yang paling jarang muncul tapi diam-diam jago.",
      "Bukan aku yang jelas."
    ];
    return reply(
      `*Pertanyaan:* ${text}\n` +
      `*Jawaban:* ${ans[Math.floor(Math.random() * ans.length)]}`
    );
  }
  if (command === "rate") {
    if (!text) return reply("Contoh: .rate mood hari ini");
    const score = Math.floor(Math.random() * 101);
    const filled = Math.round(score / 10);
    const bar = "▓".repeat(filled) + "░".repeat(10 - filled);
    const note =
      score >= 90 ? "Hampir sempurna, solid banget." :
      score >= 75 ? "Bagus banget, di atas rata-rata." :
      score >= 55 ? "Lumayan oke, masih bisa naik lagi." :
      score >= 30 ? "Standar aja, butuh sedikit upgrade." :
      "Masih rendah, santai aja bisa diperbaiki.";
    return reply(
      `*RATE: ${text.toUpperCase()}*\n\n` +
      `[${bar}] *${score}%*\n` +
      `_${note}_`
    );
  }
  if (command === "alay") {
    if (!text) return reply("Contoh: .alay halo semua");
    const map = { a: "4", e: "3", i: "1", o: "0", s: "5", g: "9" };
    return reply(text.split("").map((c, i) => (i % 2 ? c.toUpperCase() : (map[c.toLowerCase()] || c))).join(""));
  }
  if (command === "randomnumber") {
    const min = parseInt(args[0], 10) || 1;
    const max = parseInt(args[1], 10) || 100;
    const lo = Math.min(min, max), hi = Math.max(min, max);
    return reply(`🎲 Angka acak (${lo}–${hi}): *${lo + Math.floor(Math.random() * (hi - lo + 1))}*`);
  }

  return false;
}

module.exports = { EXTRA_COMMANDS, handleExtraCommands, cacheViewOnce };
