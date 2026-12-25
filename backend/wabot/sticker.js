const { db } = require("./db");
const fb = require("./feedback");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const {
  downloadMediaMessage,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
  proto
} = require("@whiskeysockets/baileys");

let FFMPEG_BIN = "ffmpeg";
try {
  const staticPath = require("ffmpeg-static");
  if (staticPath && fs.existsSync(staticPath)) FFMPEG_BIN = staticPath;
} catch {}

const MAX_VIDEO_SEC = 10;
const MAX_BYTES = 1024 * 1024;
const pendingStickerAudio = new Map();
const SOUND_CACHE_DIR = path.join(__dirname, "sound_cache");
if (!fs.existsSync(SOUND_CACHE_DIR)) fs.mkdirSync(SOUND_CACHE_DIR, { recursive: true });

function soundCachePath(sha) {
  const safe = sha.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(SOUND_CACHE_DIR, `${safe}.ogg`);
}

function readExifSoundSha(webp) {
  try {
    let off = 12;
    while (off + 8 <= webp.length) {
      const id = webp.toString("ascii", off, off + 4);
      const sz = webp.readUInt32LE(off + 4);
      const padded = sz + (sz % 2);
      if (off + 8 + padded > webp.length) break;
      if (id === "EXIF") {
        const raw = webp.subarray(off + 8, off + 8 + sz);
        const start = raw.indexOf("{");
        const end = raw.lastIndexOf("}");
        if (start !== -1 && end > start) {
          const obj = JSON.parse(raw.subarray(start, end + 1).toString("utf8"));
          if (obj["sound-sha256"]) return obj["sound-sha256"];
        }
      }
      off += 8 + padded;
    }
  } catch {}
  return null;
}


function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG_BIN, ["-hide_banner", "-loglevel", "error", ...args], {
      stdio: ["ignore", "ignore", "pipe"]
    });
    let err = "";
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error(fb.timeout));
    }, timeoutMs);
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e.code === "ENOENT" ? new Error("FFMPEG_MISSING") : e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg (${code}): ${err.slice(-250)}`));
    });
  });
}

function stripExif(webp) {
  if (webp.length < 16 || webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("File stiker WebP tidak valid.");
  }
  const parts = [webp.subarray(0, 12)];
  let off = 12;
  while (off + 8 <= webp.length) {
    const id = webp.toString("ascii", off, off + 4);
    const sz = webp.readUInt32LE(off + 4);
    const padded = sz + (sz % 2);
    if (off + 8 + padded > webp.length) break;
    if (id !== "EXIF") parts.push(webp.subarray(off, off + 8 + padded));
    off += 8 + padded;
  }
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function ensureVp8x(webp, size = 512) {
  if (webp.toString("ascii", 12, 16) === "VP8X") return webp;
  const body = webp.subarray(12);
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, 4, "ascii");
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = 0x10;
  vp8x.writeUIntLE(size - 1, 12, 3);
  vp8x.writeUIntLE(size - 1, 15, 3);
  const out = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), vp8x, body]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function withPackMeta(webp, { packname, author, soundSha256 } = {}) {
  const payload = {
    "sticker-pack-id": "com.satyabot.sticker",
    "sticker-pack-name": packname || "Satya Bot",
    "sticker-pack-publisher": author || "",
    emojis: [soundSha256 ? "🎵" : "✨"]
  };
  if (soundSha256) payload["sound-sha256"] = soundSha256;
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  exifHeader.writeUInt32LE(json.length, 14);
  const exif = Buffer.concat([exifHeader, json]);
  const chunk = Buffer.alloc(8 + exif.length + (exif.length % 2));
  chunk.write("EXIF", 0, 4, "ascii");
  chunk.writeUInt32LE(exif.length, 4);
  exif.copy(chunk, 8);
  const clean = ensureVp8x(stripExif(webp));
  const out = Buffer.concat([clean, chunk]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function parsePack(raw) {
  const txt = (raw || "").trim();
  if (!txt) return null;
  const [packname, author = ""] = txt.split("|").map((s) => s.trim());
  if (!packname) return null;
  return { packname, author };
}

async function imageToWebp(buf, circle = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stki-"));
  const inp = path.join(dir, "in.img");
  const out = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(inp, buf);
    const vf = circle
      ? "scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,format=rgba," +
        "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-256,Y-256),256),255,0)'"
      : "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba";
    await runFfmpeg(["-y", "-i", inp, "-vf", vf, "-c:v", "libwebp", "-lossless", "0", "-compression_level", "0", "-q:v", "65", out]);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function videoToWebp(buf, circle = false, maxSec = MAX_VIDEO_SEC) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stkv-"));
  const inp = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(inp, buf);
    const vf = (fps) =>
      circle
        ? `scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,fps=${fps},format=rgba,` +
          "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-256,Y-256),256),255,0)'"
        : `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=${fps},format=rgba`;
    const attempts = maxSec > 10
      ? [
          { fps: 10, q: 35, sec: maxSec },
          { fps: 8, q: 22, sec: maxSec },
          { fps: 6, q: 15, sec: maxSec }
        ]
      : [
          { fps: 15, q: 50, sec: maxSec },
          { fps: 12, q: 30, sec: 8 },
          { fps: 10, q: 15, sec: 6 }
        ];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg([
        "-y", "-i", inp, "-t", String(a.sec), "-vf", vf(a.fps),
        "-an", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "0",
        "-q:v", String(a.q), "-loop", "0", "-preset", "default", out
      ]);
      result = fs.readFileSync(out);
      if (result.length <= MAX_BYTES) break;
    }
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function extractWebpFrames(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") {
    return [];
  }
  const frames = [];
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourcc = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + size);
    if (fourcc === "ANMF" && size > 16) {
      const dur = buf.readUIntLE(dataStart + 12, 3) || 80;
      const payload = buf.subarray(dataStart + 16, dataEnd);
      // Extract VP8 / VP8L chunk directly (skip ALPH if needed, or wrap VP8/VP8L cleanly)
      let pOff = 0;
      let vp8Chunk = null;
      while (pOff + 8 <= payload.length) {
        const subCC = payload.toString("ascii", pOff, pOff + 4);
        const subSize = payload.readUInt32LE(pOff + 4);
        const subEnd = Math.min(payload.length, pOff + 8 + subSize + (subSize & 1));
        if (subCC === "VP8 " || subCC === "VP8L") {
          vp8Chunk = payload.subarray(pOff, pOff + 8 + subSize);
          break;
        }
        pOff = subEnd;
      }
      if (vp8Chunk) {
        const pad = vp8Chunk.length & 1;
        const out = Buffer.alloc(12 + vp8Chunk.length + pad);
        out.write("RIFF", 0, "ascii");
        out.writeUInt32LE(4 + vp8Chunk.length + pad, 4);
        out.write("WEBP", 8, "ascii");
        vp8Chunk.copy(out, 12);
        frames.push({ buf: out, dur });
      }
    }
    offset = dataStart + size + (size & 1);
  }
  return frames;
}

async function webpToPng(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toimg-"));
  const inp = path.join(dir, "in.webp");
  const out = path.join(dir, "out.png");
  try {
    fs.writeFileSync(inp, buf);
    try {
      await runFfmpeg(["-y", "-i", inp, "-frames:v", "1", out]);
      return fs.readFileSync(out);
    } catch (_) {
      const frames = extractWebpFrames(buf);
      if (!frames.length) throw new Error("Cannot decode WebP");
      const f0 = path.join(dir, "f0.webp");
      fs.writeFileSync(f0, frames[0].buf);
      await runFfmpeg(["-y", "-i", f0, "-frames:v", "1", out]);
      return fs.readFileSync(out);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function webpToMp4(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tomp4-"));
  const inp = path.join(dir, "in.webp");
  const out = path.join(dir, "out.mp4");
  try {
    fs.writeFileSync(inp, buf);
    try {
      await runFfmpeg([
        "-y", "-i", inp, "-movflags", "+faststart", "-pix_fmt", "yuv420p",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", out
      ]);
      return fs.readFileSync(out);
    } catch (_) {
      const frames = extractWebpFrames(buf);
      if (!frames.length) throw new Error("No ANMF frames found");
      const framesDir = path.join(dir, "frames");
      fs.mkdirSync(framesDir, { recursive: true });
      let totalDur = 0;
      for (let i = 0; i < frames.length; i++) {
        totalDur += frames[i].dur;
        fs.writeFileSync(path.join(framesDir, `f_${String(i).padStart(4, "0")}.webp`), frames[i].buf);
      }
      const avgDur = totalDur / frames.length || 80;
      const fps = Math.max(4, Math.min(30, Math.round(1000 / Math.max(avgDur, 33))));
      await runFfmpeg([
        "-y", "-framerate", String(fps), "-i", path.join(framesDir, "f_%04d.webp"),
        "-movflags", "+faststart", "-pix_fmt", "yuv420p", "-c:v", "libx264",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", out
      ]);
      return fs.readFileSync(out);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function audioWaveformWebp(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stkw-"));
  const inp = path.join(dir, "in.audio");
  const out = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(inp, buf);
    const attempts = [{ rate: 15, q: 45 }, { rate: 12, q: 30 }, { rate: 10, q: 15 }];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg([
        "-y", "-i", inp, "-t", String(MAX_VIDEO_SEC),
        "-filter_complex", `[0:a]showwaves=s=512x512:mode=cline:rate=${a.rate}:colors=0x25D366,format=rgba[v]`,
        "-map", "[v]", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "1",
        "-q:v", String(a.q), "-loop", "0", "-preset", "default", out
      ]);
      result = fs.readFileSync(out);
      if (result.length <= MAX_BYTES) break;
    }
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function toOpus10s(buf, ext = ".audio", maxSec = 30) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stka-"));
  const inp = path.join(dir, "in" + ext);
  const out = path.join(dir, "out.ogg");
  try {
    fs.writeFileSync(inp, buf);
    const ffArgs = ["-y", "-i", inp, "-vn", "-map", "0:a:0"];
    if (maxSec > 0) ffArgs.push("-t", String(maxSec));
    ffArgs.push("-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "64k", "-f", "ogg", out);
    await runFfmpeg(ffArgs);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

let soundProtoPatched = false;
function ensureSoundStickerProto() {
  if (soundProtoPatched || !proto?.Message?.StickerMessage?.encode) return;
  soundProtoPatched = true;
  const SM = proto.Message.StickerMessage;
  const AM = proto.Message.AudioMessage;
  const origEncode = SM.encode.bind(SM);
  SM.encode = function (message, writer) {
    const w = origEncode(message, writer);
    if (message && message._soundAudio && AM) {
      const ab = AM.encode(message._soundAudio).finish();
      w.uint32(210).bytes(ab);
    }
    return w;
  };
  // Patch decode juga agar Sound Sticker dari luar (field 26 / tag 210) ikut terbaca _soundAudio-nya
  if (SM.decode && AM) {
    const origDecode = SM.decode.bind(SM);
    SM.decode = function (reader, length) {
      const startPos = reader.pos;
      const endPos = length === undefined ? reader.len : startPos + length;
      const msg = origDecode(reader, length);
      try {
        const savedPos = reader.pos;
        reader.pos = startPos;
        while (reader.pos < endPos) {
          const tag = reader.uint32();
          if ((tag >>> 3) === 26 && (tag & 7) === 2) {
            msg._soundAudio = AM.decode(reader, reader.uint32());
          } else {
            reader.skipType(tag & 7);
          }
        }
        reader.pos = savedPos;
      } catch {}
      return msg;
    };
  }
}
ensureSoundStickerProto();

async function sendSoundSticker(sock, jid, quoted, webpBuf, oggBuf, meta = {}) {
  ensureSoundStickerProto();
  const packname = typeof meta === "string" ? meta : (meta.packname || "Satya Bot");
  const author = typeof meta === "string" ? "" : (meta.author || "");
  const soundSha256 = crypto.createHash("sha256").update(oggBuf).digest("base64");
  try { fs.writeFileSync(soundCachePath(soundSha256), oggBuf); } catch {}
  const taggedWebp = withPackMeta(webpBuf, { packname, author, soundSha256 });
  console.log("[SOUND STICKER SEND]", { webpBytes: taggedWebp.length, oggBytes: oggBuf.length });
  const [stkMedia, audMedia] = await Promise.all([
    prepareWAMessageMedia({ sticker: taggedWebp }, { upload: sock.waUploadToServer }),
    prepareWAMessageMedia({ audio: oggBuf, mimetype: "audio/ogg; codecs=opus", ptt: false }, { upload: sock.waUploadToServer })
  ]);
  const sm = stkMedia.stickerMessage;
  sm.isAnimated = true;
  sm._soundAudio = audMedia.audioMessage;
  const msg = generateWAMessageFromContent(jid, { stickerMessage: sm }, { userJid: sock.user?.id, quoted });
  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
}

function getTargetMedia(msg) {
  const jid = msg.key.remoteJid;
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage;
  const targetMsg = quoted
    ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
    : msg;
  const m = targetMsg.message || {};
  return { targetMsg, m };
}

async function onPendingAudio(sock, msg, senderNum, botName) {
  const jid = msg.key.remoteJid;
  const pKey = `${jid}|${senderNum}`;
  const pending = pendingStickerAudio.get(pKey);
  if (!pending) return false;
  if (Date.now() - pending.at > 5 * 60 * 1000) {
    pendingStickerAudio.delete(pKey);
    return false;
  }
  if (!msg.message?.audioMessage) return false;
  pendingStickerAudio.delete(pKey);

  try {
    const audioBuf = await downloadMediaMessage(msg, "buffer", {});
    const ogg = await toOpus10s(audioBuf, ".audio");
    await sendSoundSticker(sock, jid, msg, pending.webp, ogg, pending.meta || { packname: botName, author: "" });
  } catch (err) {
    console.error("[SOUND STICKER]", err);
    await sock.sendMessage(jid, {
      text: "Konversi audio gagal. Pastikan file audio valid (maks. 10 detik) lalu ulangi dari awal."
    });
  }
  return true;
}

async function handleStickerCommands(sock, msg, command, args, senderNum, botName) {
  const jid = msg.key.remoteJid;
  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: msg });
  const { targetMsg, m } = getTargetMedia(msg);
  const rawArg = args.join(" ");

  // 0a. iqc (iPhone Quoted Chat asli — fetch ke Buffer agar stabil & teks selalu akurat)
  if (command === "iqc") {
    const ctx = msg.message?.extendedTextMessage?.contextInfo;
    const quoted = ctx?.quotedMessage;
    let text = args.join(" ").trim();
    if (!text && quoted) {
      text = (quoted.conversation || quoted.extendedTextMessage?.text || "").trim();
    }
    if (!text) {
      await reply("Masukkan teks atau reply pesan.\nContoh: .iqc Halo dunia");
      return;
    }
    const nowWib = new Date(Date.now() + 7 * 3600000);
    let timeStr = `${String(nowWib.getUTCHours()).padStart(2, "0")}:${String(nowWib.getUTCMinutes()).padStart(2, "0")}`;
    let battery = "85";
    let carrier = "TELKOMSEL";
    let messageText = text;
    const parts = text.split("|").map((s) => s.trim());
    if (parts.length >= 4) {
      [timeStr, battery, carrier] = parts;
      messageText = parts.slice(3).join(" | ");
    }
    try {
      const url = `https://brat.siputzx.my.id/iphone-quoted?time=${encodeURIComponent(timeStr)}&messageText=${encodeURIComponent(messageText)}&carrierName=${encodeURIComponent(carrier)}&batteryPercentage=${encodeURIComponent(battery)}&signalStrength=4&emojiStyle=apple`;
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) throw new Error("Gambar kosong.");
      await sock.sendMessage(jid, { image: buf }, { quoted: msg });
    } catch (err) {
      console.error("[IQC]", err.message);
      await reply(fb.error);
    }
    return;
  }

  // 0b. brat & bratvid (selalu konversi ke WebP 512x512 valid agar tidak pernah polos)
  if (command === "brat" || command === "bratvid") {
    const ctx = msg.message?.extendedTextMessage?.contextInfo;
    const quoted = ctx?.quotedMessage;
    let text = args.join(" ").trim();
    if (!text && quoted) {
      text = (quoted.conversation || quoted.extendedTextMessage?.text || "").trim();
    }
    if (!text) {
      await reply(`Masukkan teks atau reply pesan.\nContoh: .${command} halo dunia`);
      return;
    }
    try {
      if (command === "bratvid") {
        const res = await fetch(`https://brat.siputzx.my.id/gif?text=${encodeURIComponent(text)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const gifBuf = Buffer.from(await res.arrayBuffer());
        const webp = await videoToWebp(gifBuf, false);
        const out = withPackMeta(webp, { packname: botName, author: "" });
        await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
      } else {
        let imgBuf = null;
        try {
          const r1 = await fetch(`https://aqul-brat.hf.space/api/brat?text=${encodeURIComponent(text)}`);
          if (r1.ok) imgBuf = Buffer.from(await r1.arrayBuffer());
        } catch {}
        if (!imgBuf || imgBuf.length < 500) {
          const r2 = await fetch(`https://brat.siputzx.my.id/image?text=${encodeURIComponent(text)}`);
          if (!r2.ok) throw new Error(`HTTP ${r2.status}`);
          imgBuf = Buffer.from(await r2.arrayBuffer());
        }
        const webp = await imageToWebp(imgBuf, false);
        const out = withPackMeta(webp, { packname: botName, author: "" });
        await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
      }
    } catch (err) {
      console.error("[BRAT]", err.message);
      await reply(`Gagal membuat stiker ${command}. Coba lagi sebentar.`);
    }
    return;
  }

  // 0. qc (Quoted Chat Sticker — WebP langsung dari Quote API, tanpa butuh ffmpeg)
  if (command === "qc") {
    const ctx = msg.message?.extendedTextMessage?.contextInfo;
    const quoted = ctx?.quotedMessage;
    const colorMap = {
      hitam: "#1b1429",
      gelap: "#1b1429",
      putih: "#ffffff",
      biru: "#1e3a8a",
      merah: "#7f1d1d",
      hijau: "#14532d",
      pink: "#831843",
      ungu: "#4c1d95"
    };

    let bg = "#1b1429";
    let textArgs = [...args];
    if (textArgs.length >= 2 && colorMap[textArgs[0].toLowerCase()]) {
      bg = colorMap[textArgs.shift().toLowerCase()];
    }

    let quoteText = textArgs.join(" ").trim();
    let targetJid = msg.key.fromMe
      ? (sock.user?.id?.replace(/:\d+@/, "@") || `${senderNum}@s.whatsapp.net`)
      : (msg.key.participant || jid);
    let isReplyTarget = false;

    if (!quoteText && quoted) {
      quoteText = (
        quoted.conversation ||
        quoted.extendedTextMessage?.text ||
        quoted.imageMessage?.caption ||
        quoted.videoMessage?.caption ||
        ""
      ).trim();
      if (ctx.participant) {
        targetJid = ctx.participant;
        isReplyTarget = true;
      }
    }

    // Resolve nomor telepon asli (jika JID berbentuk @lid di grup) + nama user dari database/pushName
    let targetPhone = targetJid.replace(/:\d+@/, "@").replace(/@.+$/, "");
    if (jid.endsWith("@g.us") && targetJid.endsWith("@lid")) {
      try {
        const meta = await sock.groupMetadata(jid);
        const found = meta.participants.find((p) => p.id === targetJid || p.lid === targetJid);
        const pn = found?.phoneNumber || found?.jid;
        if (pn) targetPhone = pn.replace(/:\d+@/, "@").replace(/@.+$/, "");
      } catch {}
    }
    const dbName = db.users?.[targetPhone]?.name || db.users?.[targetJid.split("@")[0]]?.name;
    const displayName = isReplyTarget ? (dbName || targetPhone) : (msg.pushName || dbName || targetPhone);
    const nowWib = new Date(Date.now() + 7 * 3600000);
    const jam = `${String(nowWib.getUTCHours()).padStart(2, "0")}:${String(nowWib.getUTCMinutes()).padStart(2, "0")}`;
    const targetName = displayName;

    if (!quoteText) {
      await reply(`Masukkan teks atau reply pesan.\nContoh: .${command} Halo semua`);
      return;
    }

    let avatarUrl = "https://telegra.ph/file/24fa902ead26340f3df2c.png";
    try {
      const pp = await sock.profilePictureUrl(targetJid, "image");
      if (pp) avatarUrl = pp;
    } catch {}

    try {
      const payload = {
        type: "quote",
        format: "png",
        backgroundColor: bg,
        width: 512,
        height: 768,
        scale: 2,
        messages: [
          {
            entities: [],
            avatar: true,
            from: {
              id: 1,
              name: targetName,
              photo: { url: avatarUrl }
            },
            text: quoteText.slice(0, 250),
            replyMessage: {}
          }
        ]
      };
      const res = await fetch("https://qc.botcahx.eu.org/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!json?.result?.image) throw new Error("API tidak mengembalikan gambar.");
      const rawImg = Buffer.from(json.result.image, "base64");
      if (false) {
        await sock.sendMessage(jid, { image: rawImg }, { quoted: msg });
      } else {
        const webp = await imageToWebp(rawImg, false);
        const out = withPackMeta(webp, { packname: botName, author: "" });
        await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
      }
    } catch (err) {
      console.error("[QC]", err.message);
      await reply(fb.error);
    }
    return;
  }

  // 1. stickeraudio / sa / saudio (mendukung watermark opsional: sa Pack|Author)
  if (command === "stickeraudio" || command === "sa" || command === "saudio") {
    const subArg = (args[0] || "").toLowerCase();
    const pKeySa = `${jid}|${senderNum}`;
    if (subArg === "batal" || subArg === "cancel") {
      pendingStickerAudio.delete(pKeySa);
      return reply(fb.success);
    }
    // Mode: gambar + caption .sa sambil reply audio/VN sekaligus (suara tanpa batas!)
    const rawM = msg.message?.ephemeralMessage?.message || msg.message || {};
    const qCtxSa = rawM.imageMessage?.contextInfo || rawM.videoMessage?.contextInfo;
    const qMSa = qCtxSa?.quotedMessage?.ephemeralMessage?.message || qCtxSa?.quotedMessage;
    if ((rawM.imageMessage || rawM.videoMessage) && qMSa?.audioMessage) {
      try {
        const isVidVis = !!rawM.videoMessage;
        const visBuf = await downloadMediaMessage({ key: msg.key, message: rawM }, "buffer", {});
        const audBuf = await downloadMediaMessage({ key: { remoteJid: jid, id: qCtxSa.stanzaId, participant: qCtxSa.participant }, message: qMSa }, "buffer", {});
        const [webp, ogg] = await Promise.all([
          isVidVis ? videoToWebp(visBuf, false, 30) : imageToWebp(visBuf, false),
          toOpus10s(audBuf, ".ogg", isVidVis ? 30 : 0)
        ]);
        const saMeta = parseWmArgs(args);
        await sendSoundSticker(sock, jid, msg, webp, ogg, saMeta);
      } catch (err) {
        console.error("[STICKERAUDIO COMBO]", err);
        await reply(fb.error);
      }
      return true;
    }
    // Mode: .sa visual (reply video agar videonya jadi visual saja, tunggu audio di langkah 2)
    if (subArg === "visual") {
      const targetVis = getTargetMedia(msg);
      if (!targetVis || !targetVis.message?.videoMessage) {
        return reply("Balas video dengan .sa visual untuk menyimpan videonya sebagai visual saja.");
      }
      try {
        const vBuf = await downloadMediaMessage(targetVis, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        const webp = await videoToWebp(vBuf, false, 30);
        const saMeta = parseWmArgs(args.slice(1));
        pendingStickerAudio.set(pKeySa, { webp, meta: saMeta, isAnimated: true, at: Date.now() });
        await reply("_Visual tersimpan._ Balas VN/audio/MP3 dengan .sa dalam 5 menit (atau .sa batal untuk membatalkan).");
      } catch (err) {
        console.error("[STICKERAUDIO VISUAL]", err);
        await reply(fb.error);
      }
      return true;
    }
    const saMeta = parsePack(rawArg) || { packname: botName, author: "" };
    if (m.videoMessage) {
        try {
        const vBuf = await downloadMediaMessage(targetMsg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        const [webp, ogg] = await Promise.all([videoToWebp(vBuf, false, 30), toOpus10s(vBuf, ".mp4", 30)]);
        await sendSoundSticker(sock, jid, msg, webp, ogg, saMeta);
      } catch (err) {
        console.error("[STICKERAUDIO VIDEO]", err);
        await sock.sendMessage(jid, {
          text: "Gagal memproses video. Pastikan video memiliki audio dan durasinya tidak terlalu panjang."
        });
      }
      return;
    }
    if (m.stickerMessage || m.imageMessage) {
      try {
        const rawBuf = await downloadMediaMessage(targetMsg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        const webp = m.stickerMessage ? rawBuf : await imageToWebp(rawBuf);
        pendingStickerAudio.set(`${jid}|${senderNum}`, { webp, meta: saMeta, at: Date.now() });
        await reply(
          "Media diterima.\n" +
          "Kirim *audio* atau *voice note* untuk melengkapi Sound Sticker (batas waktu 5 menit)."
        );
      } catch (err) {
        console.error("[STICKERAUDIO MEDIA]", err);
        await reply(fb.error);
      }
      return;
    }
    if (m.audioMessage) {
        try {
        const aBuf = await downloadMediaMessage(targetMsg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        const [webp, ogg] = await Promise.all([audioWaveformWebp(aBuf), toOpus10s(aBuf, ".audio")]);
        await sendSoundSticker(sock, jid, msg, webp, ogg, saMeta);
      } catch (err) {
        console.error("[STICKERAUDIO AUDIO]", err);
        await sock.sendMessage(jid, {
          text: "Gagal memproses audio. Pastikan format audio didukung lalu coba lagi."
        });
      }
      return;
    }
    await reply(
      "*Sound Sticker* (.sa)\n\n" +
      "• Video → kirim/reply video dengan .sa\n" +
      "• Foto / Stiker + Audio → reply media dengan .sa, lalu kirim audio/VN\n" +
      "• Audio / VN → reply audio/VN dengan .sa\n\n" +
      "Stiker bergerak maks. 30 detik • Stiker diam tanpa batas"
    );
    return;
  }

  // 2. toimg
  if (command === "toimg") {
    if (!m.stickerMessage) {
      await reply("Reply stiker yang ingin diubah menjadi gambar atau video.");
      return;
    }
    try {
      const buf = await downloadMediaMessage(targetMsg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      if (m.stickerMessage.isAnimated) {
        try {
          const mp4 = await webpToMp4(buf);
          await sock.sendMessage(jid, { video: mp4 }, { quoted: msg });
        } catch (_) {
          const png = await webpToPng(buf);
          await sock.sendMessage(jid, { image: png }, { quoted: msg });
        }
      } else {
        const png = await webpToPng(buf);
        await sock.sendMessage(jid, { image: png }, { quoted: msg });
      }
    } catch (err) {
      console.error("[TOIMG]", err);
      await sock.sendMessage(jid, {
        text: "Gagal mengonversi stiker. Coba kirim ulang stikernya."
      });
    }
    return;
  }

  // 3. takesticker / take / wm
  if (command === "takesticker" || command === "take" || command === "wm") {
    if (!m.stickerMessage) {
      await reply("Reply stiker lalu masukkan nama pack dan author.\nContoh: takesticker Koleksi|Satya");
      return;
    }
    const meta = parsePack(rawArg);
    if (!meta) {
      await reply("Format tidak valid. Gunakan: takesticker Pack|Author");
      return;
    }
    try {
      const buf = await downloadMediaMessage(targetMsg, "buffer", {});
      const soundSha = readExifSoundSha(buf);
      let audioOgg = null;
      if (soundSha && fs.existsSync(soundCachePath(soundSha))) {
        audioOgg = fs.readFileSync(soundCachePath(soundSha));
      } else if (m.stickerMessage?._soundAudio) {
        try {
          const audMsg = { key: targetMsg.key, message: { audioMessage: m.stickerMessage._soundAudio } };
          audioOgg = await downloadMediaMessage(audMsg, "buffer", {});
        } catch (e) {
          console.error("[WM EXTERNAL SOUND]", e.message);
        }
      }
      if (audioOgg) {
        await sendSoundSticker(sock, jid, msg, buf, audioOgg, meta);
      } else {
        const out = withPackMeta(buf, meta);
        await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
      }
    } catch (err) {
      console.error("[TAKESTICKER]", err);
      await reply(fb.error);
    }
    return;
  }

  // 4. stickerwm / swm
  if (command === "stickerwm" || command === "swm") {
    const meta = parsePack(rawArg);
    if (!meta) {
      await reply("Format tidak valid. Gunakan: stickerwm Pack|Author sambil kirim/reply foto, video, atau stiker.");
      return;
    }
    if (!m.imageMessage && !m.videoMessage && !m.stickerMessage) {
      await reply("Kirim atau reply foto, video, atau stiker bersama stickerwm Pack|Author.");
      return;
    }
    try {
      const buf = await downloadMediaMessage(targetMsg, "buffer", {});
      let webp = buf;
      if (m.imageMessage) webp = await imageToWebp(buf, false);
      else if (m.videoMessage) webp = await videoToWebp(buf, false);
      const out = withPackMeta(webp, meta);
      await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
    } catch (err) {
      console.error("[STICKERWM]", err);
      await sock.sendMessage(jid, {
        text: "Gagal membuat stiker. Pastikan media valid (video maks. 10 detik)."
      });
    }
    return;
  }

  // 5. stickercircle / scircle
  if (command === "stickercircle" || command === "scircle") {
    if (!m.imageMessage && !m.videoMessage) {
      await reply("Kirim atau reply foto/video untuk dibuat stiker lingkaran.");
      return;
    }
    try {
      const buf = await downloadMediaMessage(targetMsg, "buffer", {});
      const webp = m.videoMessage ? await videoToWebp(buf, true) : await imageToWebp(buf, true);
      const out = withPackMeta(webp, { packname: botName, author: "" });
      await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
    } catch (err) {
      console.error("[STICKERCIRCLE]", err);
      await sock.sendMessage(jid, {
        text: "Gagal membuat stiker lingkaran. Pastikan media valid (video maks. 10 detik)."
      });
    }
    return;
  }

  // 6. sticker / s
  if (command === "sticker" || command === "s") {
    if (!m.imageMessage && !m.videoMessage && !m.stickerMessage) {
      await reply("Kirim atau reply foto/video untuk dibuat stiker.");
      return;
    }
    try {
      const buf = await downloadMediaMessage(targetMsg, "buffer", {});
      let webp = buf;
      if (m.imageMessage) webp = await imageToWebp(buf, false);
      else if (m.videoMessage) webp = await videoToWebp(buf, false);
      const out = withPackMeta(webp, { packname: botName, author: "" });
      await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
    } catch (err) {
      console.error("[STICKER]", err);
      await sock.sendMessage(jid, {
        text: "Gagal membuat stiker. Pastikan media valid (video maks. 10 detik)."
      });
    }
  }
}

module.exports = { onPendingAudio, handleStickerCommands };
