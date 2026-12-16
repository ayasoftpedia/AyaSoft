// Fitur stiker: sticker (gambar/video jadi stiker), toimg (stiker jadi gambar),
// autosticker (gambar/video di grup langsung jadi stiker), dan tambahan:
//   takesticker <pack>|<author> : reply stiker, ganti nama pack dan author-nya
//   stickerwm <pack>|<author>   : gambar/video/stiker jadi stiker dengan pack dan author sendiri
//   stickercircle               : gambar/video jadi stiker berbentuk lingkaran
//   stickeraudio                : reply audio/voice note, jadi stiker animasi gelombang suara (tanpa suara,
//                                 karena WhatsApp tidak mendukung suara di dalam stiker)
// Gambar diproses dengan sharp, video dan stiker animasi dengan ffmpeg (harus terpasang di server).
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ACTIONS = new Set(["sticker", "toimg", "autosticker", "takesticker", "stickerwm", "stickercircle", "stickeraudio"]);
const MAX_BYTES = 1024 * 1024;   // batas ukuran stiker WhatsApp (1 MB)
const MAX_VIDEO_SEC = 10;        // batas durasi stiker animasi WhatsApp
const pendingStickerAudio = new Map(); // "jid|sender" -> { kind, animated, buf, at }
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

// ---------- Sumber media ----------
function unwrap(msg) {
  return msg?.ephemeralMessage?.message || msg?.viewOnceMessage?.message ||
    msg?.viewOnceMessageV2?.message || msg?.viewOnceMessageV2Extension?.message || msg || {};
}

function mediaOf(msg, allowAudio = false) {
  const m = unwrap(msg);
  if (allowAudio && m.audioMessage) return { kind: "audio", node: m.audioMessage };
  if (m.imageMessage) return { kind: "image", node: m.imageMessage };
  if (m.videoMessage) return { kind: "video", node: m.videoMessage };
  if (m.stickerMessage) return { kind: "sticker", node: m.stickerMessage };
  return null;
}

// Media dari pesan itu sendiri, atau dari pesan yang di-reply.
function sourceOf(m, jid, allowAudio = false) {
  const own = mediaOf(m.message, allowAudio);
  if (own) return { key: m.key, message: unwrap(m.message), media: own };
  const root = unwrap(m.message);
  const ctx = root.extendedTextMessage?.contextInfo || root.contextInfo;
  const quoted = ctx?.quotedMessage ? unwrap(ctx.quotedMessage) : null;
  const media = quoted && mediaOf(quoted, allowAudio);
  if (media) {
    return {
      key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
      message: quoted,
      media,
    };
  }
  return null;
}

async function download(src, sock) {
  // Dimuat saat dipakai agar modul lain tetap bisa dimuat tanpa Baileys.
  const { downloadMediaMessage } = require("@whiskeysockets/baileys");
  return downloadMediaMessage(
    { key: src.key, message: src.message },
    "buffer",
    {},
    { logger: undefined, reuploadRequest: sock.updateMediaMessage }
  );
}

// ---------- Konversi ----------
function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { if (err.length < 4000) err += d; });
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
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

async function staticWebp(buf) {
  const sharp = require("sharp");
  let out = null;
  for (const quality of [80, 60, 40, 25]) {
    out = await sharp(buf)
      .rotate()
      .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality })
      .toBuffer();
    if (out.length <= MAX_BYTES) break;
  }
  return out;
}

async function animatedWebp(buf, inExt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-"));
  const input = path.join(dir, `in${inExt}`);
  const output = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(input, buf);
    const vf = (fps) => `scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,fps=${fps},` +
      "pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba";
    // Percobaan pertama kualitas normal; bila lebih dari 1 MB, ulangi dengan kualitas lebih rendah.
    const attempts = [
      { fps: 15, q: 50, sec: MAX_VIDEO_SEC },
      { fps: 12, q: 30, sec: 8 },
      { fps: 10, q: 15, sec: 6 },
    ];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg(["-y", "-i", input, "-t", String(a.sec), "-vf", vf(a.fps),
        "-an", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "1", "-q:v", String(a.q), "-loop", "0", "-preset", "default", output]);
      result = fs.readFileSync(output);
      if (result.length <= MAX_BYTES) break;
    }
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Gambar statis dari sharp memakai format webp sederhana (VP8 / VP8L). Chunk EXIF hanya sah
// di format VP8X, jadi header VP8X ditambahkan dulu. Tanpa ini WhatsApp menolak stiker.
function ensureVp8x(webp, size = 512) {
  if (webp.toString("ascii", 12, 16) === "VP8X") return webp;
  const body = webp.subarray(12); // mulai dari chunk pertama setelah "WEBP"
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, "ascii");
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = 0x10; // flag alpha
  vp8x.writeUIntLE(size - 1, 12, 3);
  vp8x.writeUIntLE(size - 1, 15, 3);
  const out = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), vp8x, body]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

// Menambahkan metadata pack (nama, author) ke webp, dengan format EXIF yang dibaca WhatsApp.
function withPackMeta(webp, { packname, author }) {
  const json = Buffer.from(JSON.stringify({
    "sticker-pack-id": crypto.randomUUID(),
    "sticker-pack-name": packname || "",
    "sticker-pack-publisher": author || "",
    emojis: [],
  }), "utf8");
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00,
    0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  head.writeUIntLE(json.length, 14, 4);
  const exif = Buffer.concat([head, json]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(exif.length, 0);
  const chunk = Buffer.concat([Buffer.from("EXIF"), size, exif, exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  const out = Buffer.concat([ensureVp8x(webp), chunk]);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(out.length - 8, 4);
  // Tandai bahwa file punya chunk EXIF di header VP8X (byte flags di offset 20).
  out[20] |= 0x08;
  return out;
}

async function makeSticker(src, sock, settings) {
  const buf = await download(src, sock);
  const { kind, node } = src.media;
  const animated = kind === "video" || (kind === "sticker" && node.isAnimated);
  if (kind === "video" && (node.seconds || 0) > MAX_VIDEO_SEC) {
    throw new Error("TOO_LONG");
  }
  const webp = animated
    ? await animatedWebp(buf, kind === "video" ? ".mp4" : ".webp")
    : await staticWebp(buf);
  return withPackMeta(webp, { packname: settings.packname, author: settings.author });
}

async function makeImage(src, sock) {
  const buf = await download(src, sock);
  const { kind, node } = src.media;
  if (kind === "sticker" && node.isAnimated) return { type: "video", buffer: await animatedToMp4(buf) };
  const sharp = require("sharp");
  return { type: "image", buffer: await sharp(buf, { animated: false }).png().toBuffer() };
}

async function animatedToMp4(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-"));
  const input = path.join(dir, "in.webp");
  const output = path.join(dir, "out.mp4");
  try {
    fs.writeFileSync(input, buf);
    await runFfmpeg(["-y", "-i", input, "-movflags", "+faststart", "-pix_fmt", "yuv420p",
      "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-an", output]);
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- Tambahan: takesticker, stickerwm, stickercircle, stickeraudio ----------
// Membuang chunk EXIF lama dari webp supaya metadata pack bisa diganti.
function stripExif(webp) {
  if (webp.length < 16 || webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("Bukan file stiker WebP yang valid.");
  }
  const parts = [webp.subarray(0, 12)];
  let off = 12;
  while (off + 8 <= webp.length) {
    const id = webp.toString("ascii", off, off + 4);
    const len = webp.readUInt32LE(off + 4);
    const end = off + 8 + len + (len % 2);
    if (id !== "EXIF") parts.push(webp.subarray(off, Math.min(end, webp.length)));
    off = end;
  }
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length - 8, 4);
  if (out.toString("ascii", 12, 16) === "VP8X") out[20] &= ~0x08; // flag EXIF dipasang ulang oleh withPackMeta
  return out;
}

// "pack|author" -> { packname, author }; null bila kosong.
function parsePack(args, fallbackAuthor = "") {
  const text = args.join(" ").trim();
  if (!text) return null;
  const [pack, ...rest] = text.split("|");
  return { packname: pack.trim().slice(0, 60), author: (rest.join("|").trim() || fallbackAuthor).slice(0, 60) };
}

const CIRCLE_MASK = Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="256" fill="#fff"/></svg>');

async function circleStatic(buf) {
  const sharp = require("sharp");
  let out = null;
  for (const quality of [80, 60, 40, 25]) {
    out = await sharp(buf)
      .rotate()
      .resize(512, 512, { fit: "cover" })
      .ensureAlpha()
      .composite([{ input: CIRCLE_MASK, blend: "dest-in" }])
      .webp({ quality })
      .toBuffer();
    if (out.length <= MAX_BYTES) break;
  }
  return out;
}

async function circleAnimated(buf, inExt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-"));
  const input = path.join(dir, `in${inExt}`);
  const output = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(input, buf);
    const vf = (fps) => `scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,fps=${fps},format=rgba,` +
      "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-256,Y-256),256),255,0)'";
    const attempts = [{ fps: 15, q: 50, sec: MAX_VIDEO_SEC }, { fps: 12, q: 30, sec: 8 }, { fps: 10, q: 15, sec: 6 }];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg(["-y", "-i", input, "-t", String(a.sec), "-vf", vf(a.fps),
        "-an", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "1", "-q:v", String(a.q), "-loop", "0", "-preset", "default", output]);
      result = fs.readFileSync(output);
      if (result.length <= MAX_BYTES) break;
    }
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Audio -> stiker animasi gelombang suara (tanpa suara), maksimal 10 detik.
async function audioSticker(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-"));
  const input = path.join(dir, "in.audio");
  const output = path.join(dir, "out.webp");
  try {
    fs.writeFileSync(input, buf);
    const attempts = [{ rate: 15, q: 45 }, { rate: 12, q: 30 }, { rate: 10, q: 15 }];
    let result = null;
    for (const a of attempts) {
      await runFfmpeg(["-y", "-i", input, "-t", String(MAX_VIDEO_SEC),
        "-filter_complex", `[0:a]showwaves=s=512x512:mode=cline:rate=${a.rate}:colors=0x25D366,format=rgba[v]`,
        "-map", "[v]", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "1", "-q:v", String(a.q), "-loop", "0", "-preset", "default", output]);
      result = fs.readFileSync(output);
      if (result.length <= MAX_BYTES) break;
    }
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Tambah EXIF packname/author (+ opsional sound-sha256 untuk WhatsApp Sound Sticker) ke WebP.
function withSoundPackMeta(webp, meta) {
  const payload = {
    "sticker-pack-id": "com.ayasoft.bot",
    "sticker-pack-name": meta.packname || "AyaSoft",
    "sticker-pack-publisher": meta.author || "",
    emojis: ["🎵"],
  };
  if (meta.soundSha256) payload["sound-sha256"] = meta.soundSha256;
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  exifHeader.writeUInt32LE(json.length, 14);
  const exif = Buffer.concat([exifHeader, json]);
  const chunk = Buffer.alloc(8 + exif.length + (exif.length % 2));
  chunk.write("EXIF", 0, 4, "ascii");
  chunk.writeUInt32LE(exif.length, 4);
  exif.copy(chunk, 8);
  const clean = stripExif(webp);
  const out = Buffer.concat([clean, chunk]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

// Konversi audio (atau audio dari video) -> Ogg/Opus mono 48kHz (maks 10 detik) untuk Sound Sticker.
async function toOpus10s(buf, ext = ".audio") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stka-"));
  const inp = path.join(dir, "in" + ext);
  const out = path.join(dir, "out.ogg");
  try {
    fs.writeFileSync(inp, buf);
    await runFfmpeg(["-y", "-i", inp, "-vn", "-t", "10", "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "64k", out]);
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Patch runtime proto Baileys untuk menyisipkan StickerMessage.audioMessage (field 26) pada Sound Sticker.
let soundProtoPatched = false;
function ensureSoundStickerProto(proto) {
  if (soundProtoPatched || !proto?.Message?.StickerMessage?.encode) return;
  soundProtoPatched = true;
  const SM = proto.Message.StickerMessage;
  const AM = proto.Message.AudioMessage;
  const origEncode = SM.encode.bind(SM);
  SM.encode = function (message, writer) {
    const w = origEncode(message, writer);
    if (message && message._soundAudio && AM) {
      // Field 26 (wire type 2 = length-delimited): (26 << 3) | 2 = 210 -> varint [0xd2, 0x01]
      const ab = AM.encode(message._soundAudio).finish();
      w.uint32(210).bytes(ab);
    }
    return w;
  };
}

// Kirim WhatsApp Sound Sticker asli (WebP + EXIF sound-sha256 + nested AudioMessage field 26).
async function sendSoundSticker(sock, jid, quoted, webpBuf, oggBuf, settings) {
  const { prepareWAMessageMedia, generateWAMessageFromContent, proto } = require("@whiskeysockets/baileys");
  ensureSoundStickerProto(proto);
  const soundSha256 = crypto.createHash("sha256").update(oggBuf).digest("base64");
  const taggedWebp = withSoundPackMeta(webpBuf, { packname: settings.packname, author: settings.author, soundSha256 });
  const [stkMedia, audMedia] = await Promise.all([
    prepareWAMessageMedia({ sticker: taggedWebp }, { upload: sock.waUploadToServer }),
    prepareWAMessageMedia({ audio: oggBuf, mimetype: "audio/ogg; codecs=opus", ptt: false }, { upload: sock.waUploadToServer }),
  ]);
  const sm = stkMedia.stickerMessage;
  sm.isAnimated = true;
  sm._soundAudio = audMedia.audioMessage;
  const msg = generateWAMessageFromContent(jid, { stickerMessage: sm }, { userJid: sock.user?.id, quoted });
  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
}

async function makeCircle(src, sock, settings) {
  const buf = await download(src, sock);
  const { kind, node } = src.media;
  const animated = kind === "video" || (kind === "sticker" && node.isAnimated);
  if (kind === "video" && (node.seconds || 0) > MAX_VIDEO_SEC) throw new Error("TOO_LONG");
  const webp = animated ? await circleAnimated(buf, kind === "video" ? ".mp4" : ".webp") : await circleStatic(buf);
  return withPackMeta(webp, { packname: settings.packname, author: settings.author });
}

// ---------- Pesan kesalahan ----------
function explain(err, prefix) {
  if (err.message === "FFMPEG_MISSING") return "Stiker video dan animasi butuh ffmpeg yang terpasang di server.";
  if (err.message === "TOO_LONG") return `Durasi video maksimal ${MAX_VIDEO_SEC} detik.`;
  return `Gagal membuat stiker: ${err.message}`;
}

// ---------- Command ----------
async function run({ bot, sock, jid, m, name, args, uid, owner, settings, say, U }) {
  const prefix = settings.prefixChars?.[0] || "!";

  if (name === "autosticker") {
    if (!jid.endsWith("@g.us")) return say("Perintah ini hanya bisa dipakai di dalam grup.");
    const meta = await sock.groupMetadata(jid);
    const sender = phoneOf(m.key.participant);
    const isAdmin = !!meta.participants.find((p) => phoneOf(p.id) === sender)?.admin;
    if (!owner && !isAdmin) return say("Perintah ini hanya untuk admin grup.");

    const list = settings.autostickerGroups || [];
    const on = list.includes(jid);
    const arg = args[0] === undefined ? undefined : String(args[0]).toLowerCase();
    let want;
    if (arg === undefined) want = !on;
    else if (["on", "aktif", "1", "true"].includes(arg)) want = true;
    else if (["off", "nonaktif", "0", "false"].includes(arg)) want = false;
    else return say(`Tulis on atau off.\nContoh: ${prefix}autosticker on`);

    const next = want ? [...new Set([...list, jid])] : list.filter((x) => x !== jid);
    U.setSettings(uid, { autostickerGroups: next });
    return say(`Autosticker ${want ? "diaktifkan" : "dinonaktifkan"} di grup ini.`);
  }

  const src = sourceOf(m, jid, name === "stickeraudio");
  if (!src) {
    if (name === "takesticker") return say(`Reply stiker lalu tulis nama pack dan author.\nContoh: ${prefix}takesticker Koleksiku|Aya`);
    if (name === "stickeraudio") {
      const custom = U.getMess(uid)?.stickeraudio;
      const fallback = `Bikin stiker bersuara gampang kok:\n• *Dari video:* Reply video pakai *${prefix}sa*\n• *Foto/stiker + audio:* Reply foto/stiker pakai *${prefix}sa*, lalu kirim VN/audio (tanpa command lagi).`;
      return say((custom || fallback).replace(/\{prefix\}/g, prefix));
    }
    if (name === "stickerwm") return say(`Kirim gambar/video dengan caption, atau reply gambar/video/stiker, lalu tulis nama pack dan author.\nContoh: ${prefix}stickerwm Koleksiku|Aya`);
    if (name === "stickercircle") return say(`Kirim gambar atau video dengan caption ${prefix}stickercircle, atau reply gambar/video dengan ${prefix}stickercircle.`);
    if (name === "toimg") return say(`Reply stiker yang mau diubah jadi gambar.\nContoh: reply stiker lalu tulis ${prefix}toimg`);
    return say(`Kirim gambar atau video dengan caption ${prefix}sticker, atau reply gambar/video dengan ${prefix}sticker.`);
  }

  try {
    if (name === "toimg") {
      if (src.media.kind !== "sticker") return say("Yang di-reply harus berupa stiker.");
      const out = await makeImage(src, sock);
      if (out.type === "video") {
        return sock.sendMessage(jid, { video: out.buffer, caption: "Stiker animasi jadi video" }, { quoted: m });
      }
      return sock.sendMessage(jid, { image: out.buffer }, { quoted: m });
    }
    if (name === "takesticker") {
      if (src.media.kind !== "sticker") return say("Yang di-reply harus berupa stiker.");
      const meta = parsePack(args, settings.author || "");
      if (!meta || !meta.packname) return say(`Tulis nama pack (dan author setelah tanda |).\nContoh: ${prefix}takesticker Koleksiku|Aya`);
      const webp = withPackMeta(stripExif(await download(src, sock)), meta);
      return sock.sendMessage(jid, { sticker: webp }, { quoted: m });
    }
    if (name === "stickerwm") {
      const meta = parsePack(args, settings.author || "");
      if (!meta || !meta.packname) return say(`Tulis nama pack (dan author setelah tanda |).\nContoh: ${prefix}stickerwm Koleksiku|Aya`);
      const buffer = await makeSticker(src, sock, { ...settings, ...meta });
      return sock.sendMessage(jid, { sticker: buffer }, { quoted: m });
    }
    if (name === "stickercircle") {
      if (src.media.kind === "audio") return say("Kirim gambar atau video, bukan audio.");
      const buffer = await makeCircle(src, sock, settings);
      return sock.sendMessage(jid, { sticker: buffer }, { quoted: m });
    }
    if (name === "stickeraudio") {
      const pKey = `${jid}|${phoneOf(m.key.participant || m.key.remoteJid)}`;
      const kind = src.media.kind;
      // 1. Jika video: langsung jadikan Sound Sticker asli (WebP + audio Ogg/Opus di dalamnya).
      if (kind === "video") {
        const waitMsg = U?.getMess?.(uid)?.wait;
        if (waitMsg) say(waitMsg).catch(() => {});
        const vBuf = await download(src, sock);
        const [webp, ogg] = await Promise.all([makeSticker(src, sock, settings), toOpus10s(vBuf, ".mp4")]);
        return sendSoundSticker(sock, jid, m, webp, ogg, settings);
      }
      // 2. Jika stiker atau foto: simpan WebP dulu, lalu tunggu user kirim audio/VN tanpa ketik command lagi.
      if (kind === "sticker" || kind === "image") {
        const webp = kind === "sticker" ? await download(src, sock) : await makeSticker(src, sock, settings);
        pendingStickerAudio.set(pKey, { webp, settings, at: Date.now() });
        return say("Stiker siap! Sekarang kirim *audio / voice note* (tidak perlu ketik command lagi) untuk dijadikan Sound Sticker.");
      }
      if (kind !== "audio") return say(`Reply video, stiker, atau foto dengan *${prefix}stickeraudio*.`);
      if ((src.media.node.seconds || 0) > 300) return say("Audio terlalu panjang. Pakai audio di bawah 5 menit.");
      const webp = withPackMeta(await audioSticker(await download(src, sock)), { packname: settings.packname, author: settings.author });
      return sock.sendMessage(jid, { sticker: webp }, { quoted: m });
    }
    // sticker: gambar, video, atau stiker yang di-reply dibuat ulang dengan nama pack bot.
    const buffer = await makeSticker(src, sock, settings);
    return sock.sendMessage(jid, { sticker: buffer }, { quoted: m });
  } catch (err) {
    bot?.log?.(`Stiker gagal: ${err.message}`, "warn");
    return say(explain(err));
  }
}

// Dipanggil dari handler untuk setiap pesan grup yang autosticker-nya aktif.
async function autoConvert({ sock, m, jid, settings, bot }) {
  const own = mediaOf(m.message);
  if (!own || own.kind === "sticker") return;
  const src = sourceOf(m, jid);
  if (!src) return;
  const kind = own.kind;
  if (kind === "video" && (own.node.seconds || 0) > MAX_VIDEO_SEC) return;
  try {
    const buffer = await makeSticker(src, sock, settings);
    await sock.sendMessage(jid, { sticker: buffer }, { quoted: m });
  } catch (err) {
    bot?.log?.(`Autosticker gagal: ${err.message}`, "warn");
  }
}

// Dipanggil dari handler saat ada audio/VN masuk tanpa command, untuk melanjutkan sesi .stickeraudio.
async function onPendingAudio({ sock, m }) {
  if (!m?.message) return false;
  const jid = m.key.remoteJid;
  const pKey = `${jid}|${phoneOf(m.key.participant || jid)}`;
  const pending = pendingStickerAudio.get(pKey);
  if (!pending) return false;
  if (Date.now() - pending.at > 5 * 60 * 1000) { pendingStickerAudio.delete(pKey); return false; }
  const own = mediaOf(m.message, true);
  if (!own || own.kind !== "audio") return false;
  pendingStickerAudio.delete(pKey);
  try {
    const audioBuf = await download({ key: m.key, message: unwrap(m.message), media: own }, sock);
    const ogg = await toOpus10s(audioBuf, ".audio");
    await sendSoundSticker(sock, jid, m, pending.webp, ogg, pending.settings || {});
  } catch (err) {
    await sock.sendMessage(jid, { text: `Gagal membuat Sound Sticker: ${err.message}` }, { quoted: m }).catch(() => {});
  }
  return true;
}

module.exports = { ACTIONS, run, autoConvert, onPendingAudio, _internal: { stripExif, parsePack, withPackMeta, circleStatic, circleAnimated, audioSticker, staticWebp } };
