// Kelompok 2 command: pesan dan grup yang bisa dijalankan langsung lewat Baileys.
//   fakereply  !fakereply @user | teks kutipan | teks balasan   (kutipan palsu dari sasaran)
//   unreact    balas pesan yang ingin dihapus reaksinya, lalu ketik !unreact
//   unblock    !unblock @user atau nomor (owner)
//   listcommand daftar command per kategori dari menu
//   inviteme   kirim link undangan grup ke pengirim (owner)
//   promoteme  jadikan pengirim admin grup (owner, bot harus admin)
const fs = require("fs");
const path = require("path");
const { targetsOf } = require("./groupadmin");

const ACTIONS = new Set(["fakereply", "unreact", "unblock", "listcommand", "inviteme", "promoteme"]);

const senderOf = (m, jid) => m.key?.participant || (jid.endsWith("@g.us") ? null : m.key?.remoteJid) || jid;
const ctxOf = (m) => m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};

function bodyAfterCommand(m, args) {
  return args.join(" ");
}

async function run({ uid, sock, jid, m, name, args, sender, senderJid, isGroup, isOwner, say }) {
  const sj = senderJid || senderOf(m, jid);

  if (name === "listcommand") {
    let commands = [];
    try { commands = require("./defaults.json").commands; } catch (_) {}
    const byCat = {};
    for (const c of commands) (byCat[c.cat || "lainnya"] ||= []).push(c.name);
    const parts = Object.entries(byCat).map(([cat, names]) => `*${cat.toUpperCase()}* (${names.length})\n${names.map((n) => "- " + n).join("\n")}`);
    return say(`Daftar command (${commands.length}):\n\n${parts.join("\n\n")}`);
  }

  if (name === "unreact") {
    const c = ctxOf(m);
    if (!c.stanzaId) return say("Balas (reply) pesan yang ingin dihapus reaksinya, lalu ketik !unreact.");
    const key = { remoteJid: jid, fromMe: false, id: c.stanzaId, participant: c.participant };
    await sock.sendMessage(jid, { react: { text: "", key } });
    return;
  }

  if (name === "fakereply") {
    const parts = bodyAfterCommand(m, args).split("|").map((s) => s.trim());
    const targets = targetsOf(m, args);
    if (!targets.length || parts.length < 3) {
      return say("Format: !fakereply @user | teks kutipan | teks balasan");
    }
    const target = targets[0];
    const quotedText = parts[1];
    const reply = parts.slice(2).join(" | ");
    const quoted = { key: { remoteJid: jid, fromMe: false, id: "FAKE" + Date.now().toString(36).toUpperCase(), participant: target }, message: { conversation: quotedText } };
    return sock.sendMessage(jid, { text: reply }, { quoted });
  }

  if (name === "unblock") {
    const targets = targetsOf(m, args);
    if (!targets.length) return say("Tag, reply, atau tulis nomor yang mau di-unblock.\nContoh: !unblock @user");
    for (const t of targets) await sock.updateBlockStatus(t, "unblock");
    return say(`${targets.length} akun di-unblock.`);
  }

  if (name === "inviteme") {
    if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
    const code = await sock.groupInviteCode(jid);
    return sock.sendMessage(sj, { text: `Link undangan grup:\nhttps://chat.whatsapp.com/${code}` });
  }

  if (name === "promoteme") {
    if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
    try {
      await sock.groupParticipantsUpdate(jid, [sj], "promote");
      return say("Kamu sudah dijadikan admin grup.");
    } catch (e) {
      return say("Gagal menjadikan admin. Pastikan bot sudah admin grup.");
    }
  }
}

module.exports = { ACTIONS, run };
