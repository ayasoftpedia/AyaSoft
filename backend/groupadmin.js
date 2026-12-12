// Command admin grup: kick, add, promote, demote, open, close, hidetag, tagall, linkgroup,
// setname, setdesc, dan groupinfo. Bot harus menjadi admin grup agar aksi ini berhasil.
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const ACTIONS = new Set([
  "kick", "add", "promote", "demote", "open", "close", "hidetag", "tagall", "everyone",
  "linkgroup", "setname", "setdesc", "groupinfo",
]);

// Sasaran aksi: dari mention, dari pesan yang di-reply, atau dari nomor di argumen.
function targetsOf(m, args) {
  const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
  const set = new Set();
  for (const jid of ctx.mentionedJid || []) set.add(jid);
  if (ctx.participant) set.add(ctx.participant);
  for (const a of args) {
    const n = a.replace(/\D/g, "");
    if (/^\d{8,15}$/.test(n)) set.add(`${n}@s.whatsapp.net`);
  }
  return [...set];
}

// Teks sisa setelah mention dan nomor dibuang.
function restText(args) {
  return args.filter((a) => !/^@\d+$/.test(a) && !/^\+?\d{8,15}$/.test(a)).join(" ").trim();
}

async function run({ bot, sock, jid, m, name, args, uid, owner, reply, phoneOfSender }) {
  const meta = await sock.groupMetadata(jid);
  const botPhone = phoneOf(sock.user?.id);
  const me = meta.participants.find((p) => phoneOf(p.id) === botPhone || phoneOf(p.phoneNumber) === botPhone);
  const botIsAdmin = !!me?.admin;

  if (name === "groupinfo") {
    const total = meta.participants.length;
    const admins = meta.participants.filter((p) => p.admin).length;
    const members = Math.max(0, total - admins);
    const creator = meta.owner ? `+${phoneOf(meta.owner)}` : "Tidak tersedia";
    const approval = typeof meta.joinApprovalMode === "boolean"
      ? (meta.joinApprovalMode ? "Aktif" : "Nonaktif")
      : "Tidak tersedia";
    return sock.sendMessage(jid, { text: [
      "INFO GRUP", "",
      `Nama Grup: ${meta.subject || "-"}`,
      `ID Grup: ${jid}`,
      `Deskripsi: ${meta.desc ? String(meta.desc).trim() : "-"}`,
      `Total Anggota: ${total}`,
      `Jumlah Admin: ${admins}`,
      `Anggota Biasa: ${members}`,
      `Pembuat Grup: ${creator}`,
      `Kirim Pesan: ${meta.announce ? "Hanya Admin" : "Semua Anggota"}`,
      `Edit Info Grup: ${meta.restrict ? "Hanya Admin" : "Semua Anggota"}`,
      `Persetujuan Anggota: ${approval}`,
      `Status Bot: ${me ? "Aktif di grup" : "Tidak terdeteksi"}`,
      `Admin Bot: ${botIsAdmin ? "Ya" : "Tidak"}`,
    ].join("\n") }, { quoted: m });
  }

  if (name === "everyone") {
    const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const quotedText = quoted?.conversation
      || quoted?.extendedTextMessage?.text
      || quoted?.imageMessage?.caption
      || quoted?.videoMessage?.caption
      || "";
    const msgText = args.join(" ").trim() || quotedText.trim();
    const mentions = meta.participants.map((p) => p.id);
    const text = msgText ? `@everyone\n\n${msgText}` : "@everyone";
    return sock.sendMessage(jid, { text, mentions }, { quoted: m });
  }

  if (!botIsAdmin) return reply("BotAdmin");

  const say = (text) => sock.sendMessage(jid, { text }, { quoted: m });
  const botJid = me?.id || sock.user?.id;
  const safeTargets = (list) => list.filter((t) => phoneOf(t) !== botPhone);

  switch (name) {
    case "kick": {
      const targets = safeTargets(targetsOf(m, args));
      if (!targets.length) return say("Tag, reply, atau tulis nomor yang mau dikeluarkan.\nContoh: !kick @user");
      await sock.groupParticipantsUpdate(jid, targets, "remove");
      return say(`${targets.length} anggota dikeluarkan dari grup.`);
    }
    case "add": {
      // Sasaran: nomor di argumen, mention, atau pengirim pesan yang di-reply.
      const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
      const memberPhones = new Set(meta.participants.flatMap((p) => [phoneOf(p.id), phoneOf(p.phoneNumber)]).filter(Boolean));
      const fromNumbers = args.map((a) => a.replace(/\D/g, "")).filter((n) => /^\d{8,15}$/.test(n)).map((n) => `${n}@s.whatsapp.net`);
      const raw = [...fromNumbers, ...(ctx.mentionedJid || [])];
      if (ctx.participant) raw.push(ctx.participantPn || ctx.participant);
      // ID @lid bukan nomor telepon; hanya dipakai bila nomor aslinya tersedia.
      const jids = [...new Set(raw)]
        .map((j) => (j.endsWith("@s.whatsapp.net") ? j : null))
        .filter(Boolean)
        .filter((j) => /^\d{8,15}$/.test(phoneOf(j)) && phoneOf(j) !== botPhone);
      if (!jids.length) {
        if (ctx.participant) return say("Tidak bisa mengambil nomor dari pesan itu. Tulis nomornya langsung.\nContoh: !add 6281234567890");
        return say("Reply pesan orangnya, tag, atau tulis nomor yang mau ditambahkan.\nContoh: !add 6281234567890");
      }
      const toAdd = jids.filter((j) => !memberPhones.has(phoneOf(j)));
      if (!toAdd.length) return say("Semua yang disebut sudah ada di grup.");
      const results = await sock.groupParticipantsUpdate(jid, toAdd, "add");
      const ok = (results || []).filter((r) => String(r.status) === "200").length;
      const invite = (results || []).filter((r) => String(r.status) === "403").length;
      const parts = [`${ok} anggota berhasil ditambahkan.`];
      if (invite) parts.push(`${invite} anggota tidak bisa ditambahkan langsung karena pengaturan privasi.`);
      if (!ok && !invite) parts.push("Permintaan tambah anggota dikirim, tapi WhatsApp belum menambahkannya.");
      return say(parts.join("\n"));
    }
    case "promote":
    case "demote": {
      const targets = safeTargets(targetsOf(m, args));
      if (!targets.length) return say(`Tag, reply, atau tulis nomor yang mau di-${name}.\nContoh: !${name} @user`);
      await sock.groupParticipantsUpdate(jid, targets, name);
      return say(`${targets.length} anggota berhasil di-${name}.`);
    }
    case "open":
      await sock.groupSettingUpdate(jid, "not_announcement");
      return say("Grup dibuka. Semua anggota bisa mengirim pesan.");
    case "close":
      await sock.groupSettingUpdate(jid, "announcement");
      return say("Grup ditutup. Hanya admin yang bisa mengirim pesan.");
    case "hidetag": {
      const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      const quotedText = quoted?.conversation
        || quoted?.extendedTextMessage?.text
        || quoted?.imageMessage?.caption
        || quoted?.videoMessage?.caption
        || "";
      const text = restText(args) || quotedText;
      const mentions = meta.participants.map((p) => p.id);
      return sock.sendMessage(jid, { text: text || " ", mentions }, { quoted: m });
    }
    case "tagall": {
      const header = restText(args) || "Panggilan untuk semua anggota";
      const mentions = meta.participants.map((p) => p.id);
      const lines = mentions.map((id, i) => `${i + 1}. @${phoneOf(id)}`);
      return sock.sendMessage(jid, { text: `${header}\n\n${lines.join("\n")}`, mentions }, { quoted: m });
    }
    case "linkgroup": {
      const code = await sock.groupInviteCode(jid);
      return say(`https://chat.whatsapp.com/${code}`);
    }
    case "setname": {
      const text = restText(args);
      if (!text) return say("Tulis nama baru grup.\nContoh: !setname Grup Keren");
      await sock.groupUpdateSubject(jid, text.slice(0, 25));
      return say("Nama grup diperbarui.");
    }
    case "setdesc": {
      const text = restText(args);
      if (!text) return say("Tulis deskripsi baru grup.");
      await sock.groupUpdateDescription(jid, text.slice(0, 512));
      return say("Deskripsi grup diperbarui.");
    }
    default:
      return;
  }
}

module.exports = { ACTIONS, run, targetsOf };
