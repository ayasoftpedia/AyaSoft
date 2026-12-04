const fs = require("fs");
const path = require("path");

const DATA_FILE = path.join(__dirname, "autorespon-data.json");

function loadAll() {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}

function saveAll(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch {}
}

function getScopeKey(uid, jid) {
  return `${uid}::${jid}`;
}

async function matchAndReply({ sock, uid, jid, m, text }) {
  const clean = String(text || "").trim().toLowerCase();
  if (!clean) return false;
  const data = loadAll();
  const scope = data[getScopeKey(uid, jid)] || {};
  const replyText = scope[clean];
  if (!replyText) return false;
  await sock.sendMessage(jid, { text: replyText }, { quoted: m });
  return true;
}

async function handleCommand({ sock, uid, jid, m, cmdName, body, prefix }) {
  const argsText = body.slice(cmdName.length).trim();
  const data = loadAll();
  const key = getScopeKey(uid, jid);
  if (!data[key]) data[key] = {};

  if (cmdName === "addrespon") {
    const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const quotedText = quoted?.conversation
      || quoted?.extendedTextMessage?.text
      || quoted?.imageMessage?.caption
      || quoted?.videoMessage?.caption
      || "";

    let keyword = "";
    let response = "";
    if (argsText.includes("|")) {
      const idx = argsText.indexOf("|");
      keyword = argsText.slice(0, idx).trim().toLowerCase();
      response = argsText.slice(idx + 1).trim();
    } else if (argsText && quotedText) {
      keyword = argsText.trim().toLowerCase();
      response = quotedText.trim();
    }

    if (!keyword || !response) {
      return sock.sendMessage(jid, {
        text: `Format tidak lengkap.\n\nGunakan salah satu cara berikut:\n1. ${prefix}addrespon kata kunci | balasan\n2. Reply pesan lalu ketik: ${prefix}addrespon kata kunci`,
      }, { quoted: m });
    }

    data[key][keyword] = response;
    saveAll(data);
    return sock.sendMessage(jid, {
      text: `Auto-respon berhasil disimpan.\n• Kata kunci: *${keyword}*\n• Balasan: ${response}`,
    }, { quoted: m });
  }

  if (cmdName === "delrespon") {
    const keyword = argsText.trim().toLowerCase();
    if (!keyword) {
      return sock.sendMessage(jid, {
        text: `Masukkan kata kunci yang ingin dihapus.\nContoh: ${prefix}delrespon halo`,
      }, { quoted: m });
    }
    if (!data[key][keyword]) {
      return sock.sendMessage(jid, {
        text: `Kata kunci *${keyword}* tidak ditemukan dalam daftar auto-respon.`,
      }, { quoted: m });
    }
    delete data[key][keyword];
    saveAll(data);
    return sock.sendMessage(jid, {
      text: `Auto-respon untuk kata kunci *${keyword}* telah dihapus.`,
    }, { quoted: m });
  }

  if (cmdName === "listrespon") {
    const keys = Object.keys(data[key]);
    if (!keys.length) {
      return sock.sendMessage(jid, {
        text: "Belum ada auto-respon yang tersimpan di chat ini.",
      }, { quoted: m });
    }
    const list = keys.map((k, i) => `${i + 1}. *${k}*`).join("\n");
    return sock.sendMessage(jid, {
      text: `Daftar Auto-Respon (${keys.length}):\n\n${list}`,
    }, { quoted: m });
  }

  return false;
}

module.exports = { matchAndReply, handleCommand };
