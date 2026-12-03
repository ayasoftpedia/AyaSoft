// Kelompok 3 command media: toviewonce.
// Balas (reply) gambar atau video, lalu ketik !toviewonce. Bot mengirim ulang sebagai pesan sekali lihat.
const ACTIONS = new Set(["toviewonce"]);
const MAX_BYTES = 16 * 1024 * 1024;

const noopLogger = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger; } };

async function run({ sock, jid, m, say }) {
  const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
  let quoted = ctx.quotedMessage;
  if (!quoted) return say("Balas (reply) gambar atau video yang mau dijadikan sekali lihat.");
  quoted = quoted.viewOnceMessage?.message || quoted.viewOnceMessageV2?.message || quoted.ephemeralMessage?.message || quoted;
  const kind = quoted.imageMessage ? "image" : quoted.videoMessage ? "video" : null;
  if (!kind) return say("Yang dibalas harus berupa gambar atau video.");
  const node = quoted[kind === "image" ? "imageMessage" : "videoMessage"];
  if (Number(node.fileLength || 0) > MAX_BYTES) return say("Ukuran file terlalu besar. Maksimal 16 MB.");

  const src = { key: { remoteJid: jid, fromMe: false, id: ctx.stanzaId, participant: ctx.participant }, message: quoted };
  let buf;
  try {
    const { downloadMediaMessage } = require("@whiskeysockets/baileys");
    buf = await downloadMediaMessage(src, "buffer", {}, { logger: noopLogger, reuploadRequest: sock.updateMediaMessage });
  } catch (err) {
    return say("Media tidak bisa diunduh. Coba kirim ulang.");
  }
  const caption = node.caption || undefined;
  const payload = kind === "image" ? { image: buf, caption, viewOnce: true } : { video: buf, caption, viewOnce: true };
  return sock.sendMessage(jid, payload, { quoted: m });
}

module.exports = { ACTIONS, run };
