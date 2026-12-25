const fs = require("fs");
const path = require("path");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");

const MEDIA_DIR = path.join(__dirname, "store_media");
if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

// Tangkap konten dari pesan yang di-reply (foto+caption, video+caption, stiker, audio/VN, dokumen, atau teks)
async function captureQuotedPayload(msg, jid) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const q = ctx?.quotedMessage;
  if (!q) return null;

  const fakeMsg = {
    key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant },
    message: q
  };

  if (q.imageMessage) {
    const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
    const file = `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return { type: "image", file, caption: q.imageMessage.caption || "" };
  }
  if (q.videoMessage) {
    const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
    const file = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return { type: "video", file, caption: q.videoMessage.caption || "" };
  }
  if (q.stickerMessage) {
    const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
    const file = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.webp`;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return { type: "sticker", file };
  }
  if (q.audioMessage) {
    const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
    const file = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.ogg`;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return {
      type: "audio",
      file,
      mimetype: q.audioMessage.mimetype || "audio/ogg; codecs=opus",
      ptt: !!q.audioMessage.ptt
    };
  }
  if (q.documentMessage) {
    const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
    const file = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.bin`;
    fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
    return {
      type: "document",
      file,
      mimetype: q.documentMessage.mimetype || "application/octet-stream",
      fileName: q.documentMessage.fileName || "file",
      caption: q.documentMessage.caption || ""
    };
  }

  const text = (q.conversation || q.extendedTextMessage?.text || "").trim();
  if (text) return { type: "text", content: text };
  return null;
}

// Kirim ulang payload yang tersimpan (kompatibel juga dengan format string/lama)
async function sendStoredPayload(sock, jid, payload, quoted) {
  if (!payload) return;
  if (typeof payload === "string") {
    await sock.sendMessage(jid, { text: payload }, { quoted });
    return;
  }
  if (payload.type === "text" || (!payload.type && payload.content)) {
    await sock.sendMessage(jid, { text: payload.content || "" }, { quoted });
    return;
  }
  const filePath = payload.file ? path.join(MEDIA_DIR, payload.file) : null;
  if (!filePath || !fs.existsSync(filePath)) {
    await sock.sendMessage(jid, { text: "File media untuk item ini sudah tidak ditemukan." }, { quoted });
    return;
  }
  const buf = fs.readFileSync(filePath);
  if (payload.type === "image") {
    await sock.sendMessage(jid, { image: buf, caption: payload.caption || "" }, { quoted });
  } else if (payload.type === "video") {
    await sock.sendMessage(jid, { video: buf, caption: payload.caption || "" }, { quoted });
  } else if (payload.type === "sticker") {
    await sock.sendMessage(jid, { sticker: buf }, { quoted });
  } else if (payload.type === "audio") {
    await sock.sendMessage(jid, { audio: buf, mimetype: payload.mimetype || "audio/ogg; codecs=opus", ptt: !!payload.ptt }, { quoted });
  } else if (payload.type === "document") {
    await sock.sendMessage(jid, { document: buf, mimetype: payload.mimetype, fileName: payload.fileName || "file", caption: payload.caption || "" }, { quoted });
  }
}

function removeStoredFile(payload) {
  try {
    if (payload && typeof payload === "object" && payload.file) {
      const p = path.join(MEDIA_DIR, payload.file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  } catch {}
}

module.exports = { captureQuotedPayload, sendStoredPayload, removeStoredFile };
