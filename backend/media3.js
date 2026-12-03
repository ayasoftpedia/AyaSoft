// Kelompok 3 command media: tolive, toquickvideo, createthumbnail, copythumbnail.
//   tolive          gambar yang dibalas -> video pendek 3 detik (efek zoom halus). Butuh ffmpeg.
//   toquickvideo    video yang dibalas -> video bulat (dipotong persegi). Butuh ffmpeg.
//   createthumbnail video yang dibalas -> frame pertama dikirim sebagai gambar thumbnail. Butuh ffmpeg.
//   copythumbnail   thumbnail gambar/video yang dibalas -> dikirim ulang sebagai gambar (tanpa ffmpeg).
const { _ffmpeg: ffmpeg } = require("./mediatools");

const ACTIONS = new Set(["tolive", "toquickvideo", "createthumbnail", "copythumbnail"]);
const MAX_BYTES = 10 * 1024 * 1024;
const noopLogger = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return noopLogger; } };

// Ambil media yang dibalas (atau pesan itu sendiri bila berisi media).
function sourceOf(m, jid) {
  const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
  let msg = ctx.quotedMessage;
  let key = { remoteJid: jid, fromMe: false, id: ctx.stanzaId, participant: ctx.participant };
  if (!msg) { msg = m.message; key = m.key; }
  msg = msg?.viewOnceMessage?.message || msg?.viewOnceMessageV2?.message || msg?.ephemeralMessage?.message || msg;
  const kind = msg?.imageMessage ? "image" : msg?.videoMessage ? "video" : null;
  return { src: { key, message: msg }, kind, node: kind ? msg[kind === "image" ? "imageMessage" : "videoMessage"] : null };
}

async function download(sock, src) {
  const { downloadMediaMessage } = require("@whiskeysockets/baileys");
  return downloadMediaMessage(src, "buffer", {}, { logger: noopLogger, reuploadRequest: sock.updateMediaMessage });
}

async function run({ sock, jid, m, name, say }) {
  const { src, kind, node } = sourceOf(m, jid);
  const need = name === "tolive" ? "image" : name === "copythumbnail" ? null : "video";
  if (name !== "copythumbnail" && (!kind || (need && kind !== need))) {
    return say(need === "image" ? "Balas (reply) sebuah gambar." : "Balas (reply) sebuah video.");
  }
  if (name === "copythumbnail") {
    if (!node) return say("Balas (reply) gambar atau video yang thumbnail-nya mau disalin.");
    if (!node.jpegThumbnail) return say("Media ini tidak punya thumbnail.");
    return sock.sendMessage(jid, { image: Buffer.from(node.jpegThumbnail) }, { quoted: m });
  }
  if (Number(node.fileLength || 0) > MAX_BYTES) return say("Ukuran file terlalu besar. Maksimal 10 MB.");

  let buf;
  try { buf = await download(sock, src); } catch (_) { return say("Media tidak bisa diunduh. Coba kirim ulang."); }

  let out;
  try {
    if (name === "tolive") {
      out = await ffmpeg(
        ["-t", "3", "-r", "25", "-vf", "zoompan=z='min(zoom+0.0015,1.2)':d=75:s=480x480,format=yuv420p", "-c:v", "libx264", "-movflags", "+faststart", "-an"],
        buf, "jpg", "mp4");
      return sock.sendMessage(jid, { video: out, gifPlayback: false }, { quoted: m });
    }
    if (name === "toquickvideo") {
      out = await ffmpeg(
        ["-t", "60", "-vf", "crop='min(iw,ih)':'min(iw,ih)',scale=480:480", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"],
        buf, "mp4", "mp4");
      return sock.sendMessage(jid, { video: out, ptv: true }, { quoted: m });
    }
    if (name === "createthumbnail") {
      out = await ffmpeg(["-frames:v", "1", "-q:v", "3"], buf, "mp4", "jpg");
      return sock.sendMessage(jid, { image: out, caption: "Thumbnail dari frame pertama" }, { quoted: m });
    }
  } catch (err) {
    if (err.message === "FFMPEG_MISSING") return say("Fitur ini butuh ffmpeg yang terpasang di server.");
    return say(`Gagal memproses: ${err.message}`);
  }
}

module.exports = { ACTIONS, run };
