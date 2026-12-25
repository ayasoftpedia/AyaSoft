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
const pendingStickerAudio = new Map(); // "jid|sender" -> { webp, at }

function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG_BIN, ["-hide_banner", "-loglevel", "error", ...args], {
      stdio: ["ignore", "ignore", "pipe"]
    });
    let err = "";
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error("Proses ffmpeg timeout."));
    }, timeoutMs);
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e.code === "ENOENT" ? new Error("FFMPEG_MISSING") : e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg gagal (${code}): ${err.slice(-300)}`));
    });
  });
}

function stripExif(webp) {
  if (webp.length < 16 || webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("Bukan file stiker WebP yang valid.");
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
  vp8x[8] = 0x10; // EXIF flag
  vp8x.writeUIntLE(size - 1, 12, 3);
  vp8x.writeUIntLE(size - 1, 15, 3);
  const out = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), vp8x, body]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function withSoundPackMeta(webp, meta) {
  const payload = {
    "sticker-pack-id": "com.satyabot.soundsticker",
    "sticker-pack-name": meta.packname || "Satya Bot",
    "sticker-pack-publisher": meta.author || "",
    emojis: ["🎵"]
  };
  if (meta.soundSha256) payload["sound-sha256"] = meta.soundSha256;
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

async function imageToWebp(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stki-"));
  const inp = path.join(dir, "in.img");
  const out = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(inp, buf);
    await runFfmpeg([
      "-y", "-i", inp,
      "-vf", "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba",
      "-c:v", "libwebp", "-lossless", "0", "-q:v", "75", out
    ]);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function videoToWebp(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stkv-"));
  const inp = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(inp, buf);
    const vf = (fps) => `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=${fps},format=rgba`;
    const attempts = [
      { fps: 15, q: 50, sec: MAX_VIDEO_SEC },
      { fps: 12, q: 30, sec: 8 },
      { fps: 10, q: 15, sec: 6 }
    ];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg([
        "-y", "-i", inp, "-t", String(a.sec), "-vf", vf(a.fps),
        "-an", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "1",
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

async function toOpus10s(buf, ext = ".audio") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stka-"));
  const inp = path.join(dir, "in" + ext);
  const out = path.join(dir, "out.ogg");
  try {
    fs.writeFileSync(inp, buf);
    await runFfmpeg([
      "-y", "-i", inp, "-vn", "-t", "10", "-ac", "1", "-ar", "48000",
      "-c:a", "libopus", "-b:a", "64k", out
    ]);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Patch runtime proto Baileys untuk menyisipkan StickerMessage.audioMessage (field 26)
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
}

async function sendSoundSticker(sock, jid, quoted, webpBuf, oggBuf, packname = "Satya Bot") {
  ensureSoundStickerProto();
  const soundSha256 = crypto.createHash("sha256").update(oggBuf).digest("base64");
  const taggedWebp = withSoundPackMeta(webpBuf, { packname, author: "", soundSha256 });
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

  const statusMsg = await sock.sendMessage(jid, { text: "Menggabungkan media dan audio..." }, { quoted: msg });
  try {
    const audioBuf = await downloadMediaMessage(msg, "buffer", {});
    const ogg = await toOpus10s(audioBuf, ".audio");
    await sendSoundSticker(sock, jid, msg, pending.webp, ogg, botName);
    await sock.sendMessage(jid, { delete: statusMsg.key }).catch(() => {});
  } catch (err) {
    console.error("[SOUND STICKER]", err);
    await sock.sendMessage(jid, {
      text: "Konversi audio gagal. Pastikan file audio valid (maks. 10 detik) lalu ulangi dari awal.",
      edit: statusMsg.key
    });
  }
  return true;
}

async function handleStickerAudioCommand(sock, msg, senderNum, botName) {
  const jid = msg.key.remoteJid;
  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: msg });
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage;

  const targetMsg = quoted
    ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
    : msg;
  const m = targetMsg.message || {};

  // 1. Video -> Sound Sticker langsung
  if (m.videoMessage) {
    const statusMsg = await reply("Memproses Sound Sticker dari video...");
    try {
      const vBuf = await downloadMediaMessage(targetMsg, "buffer", {});
      const [webp, ogg] = await Promise.all([videoToWebp(vBuf), toOpus10s(vBuf, ".mp4")]);
      await sendSoundSticker(sock, jid, msg, webp, ogg, botName);
      await sock.sendMessage(jid, { delete: statusMsg.key }).catch(() => {});
    } catch (err) {
      console.error("[STICKERAUDIO VIDEO]", err);
      await sock.sendMessage(jid, {
        text: "Gagal memproses video. Pastikan video memiliki audio dan durasinya tidak terlalu panjang.",
        edit: statusMsg.key
      });
    }
    return;
  }

  // 2. Foto / Stiker -> tunggu audio/VN
  if (m.stickerMessage || m.imageMessage) {
    try {
      const rawBuf = await downloadMediaMessage(targetMsg, "buffer", {});
      const webp = m.stickerMessage ? rawBuf : await imageToWebp(rawBuf);
      pendingStickerAudio.set(`${jid}|${senderNum}`, { webp, at: Date.now() });
      await reply(
        "Media diterima.\n" +
        "Kirim *audio* atau *voice note* untuk melengkapi Sound Sticker (batas waktu 5 menit)."
      );
    } catch (err) {
      console.error("[STICKERAUDIO MEDIA]", err);
      await reply("Gagal membaca media. Pastikan foto atau stiker masih tersedia lalu coba lagi.");
    }
    return;
  }

  // 3. Audio / VN langsung -> Sound Sticker gelombang suara
  if (m.audioMessage) {
    const statusMsg = await reply("Memproses Sound Sticker dari audio...");
    try {
      const aBuf = await downloadMediaMessage(targetMsg, "buffer", {});
      const [webp, ogg] = await Promise.all([audioWaveformWebp(aBuf), toOpus10s(aBuf, ".audio")]);
      await sendSoundSticker(sock, jid, msg, webp, ogg, botName);
      await sock.sendMessage(jid, { delete: statusMsg.key }).catch(() => {});
    } catch (err) {
      console.error("[STICKERAUDIO AUDIO]", err);
      await sock.sendMessage(jid, {
        text: "Gagal memproses audio. Pastikan format audio didukung lalu coba lagi.",
        edit: statusMsg.key
      });
    }
    return;
  }

  // Panduan ringkas
  await reply(
    "*Sound Sticker* (`sa`)\n\n" +
    "• Video → reply video dengan `sa`\n" +
    "• Foto / Stiker + Audio → reply media dengan `sa`, lalu kirim audio/VN\n" +
    "• Audio / VN → reply audio/VN dengan `sa`\n\n" +
    "Maks. durasi audio: 10 detik"
  );
}

module.exports = { onPendingAudio, handleStickerAudioCommand };
