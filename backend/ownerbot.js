// Command owner untuk grup dan bot: join, leave, listgroup, setbot, setppbot,
// autoread, autotyping, anticall, clearchat, dan refreshgrup.
const U = require("./userdata");
const { checkPhone } = require("./countries");

const ACTIONS = new Set(["join", "leave", "listgroup", "setbot", "setppbot", "autoread", "autotyping", "anticall", "clearchat", "refreshgrup", "pairing"]);
const TOGGLES = ["autoread", "autotyping", "anticall"];

const parseOnOff = (arg, current) => {
  if (arg === undefined) return !current;
  const a = String(arg).toLowerCase();
  if (["on", "aktif", "1", "true"].includes(a)) return true;
  if (["off", "nonaktif", "0", "false"].includes(a)) return false;
  return null;
};

// Pesan yang di-reply (untuk setppbot), atau pesan itu sendiri jika berisi gambar.
function imageMessageOf(m, jid) {
  if (m.message?.imageMessage) return m;
  const ctx = m.message?.extendedTextMessage?.contextInfo;
  if (ctx?.quotedMessage?.imageMessage) {
    return {
      key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
      message: ctx.quotedMessage,
    };
  }
  return null;
}

async function run({ bot, uid, sock, jid, m, name, args, settings, say }) {
  const isGroup = jid.endsWith("@g.us");

  switch (name) {
    case "join": {
      const match = args.join(" ").match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
      if (!match) return say("Kirim link undangan grup.\nContoh: !join https://chat.whatsapp.com/xxxx");
      const groupJid = await sock.groupAcceptInvite(match[1]);
      return say(`Berhasil join grup${groupJid ? ` (${groupJid})` : ""}.`);
    }

    case "leave": {
      if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
      await sock.groupLeave(jid);
      return;
    }

    case "listgroup": {
      const groups = Object.values(await sock.groupFetchAllParticipating());
      if (!groups.length) return say("Bot belum berada di grup mana pun.");
      groups.sort((a, b) => (b.participants?.length ?? 0) - (a.participants?.length ?? 0));
      const showLimit = args.some((a) => String(a).toLowerCase() === "--show-limit-received");
      const limitMap = (settings && settings.limitReceivedGroup) || {};
      const lines = groups.slice(0, 50).map((g, i) => {
        const extra = showLimit ? ` | Limit received: ${Number(limitMap[g.id] || 0)}` : "";
        return `${i + 1}. ${g.subject} — ${g.participants?.length ?? 0} anggota${extra}`;
      });
      const more = groups.length > 50 ? `\n…dan ${groups.length - 50} grup lainnya` : "";
      return say(`Daftar grup (${groups.length}):\n${lines.join("\n")}${more}`);
    }

    case "setbot": {
      const [key, ...rest] = args;
      const value = rest.join(" ").trim();
      const map = { name: "botName", botname: "botName", prefix: "prefixChars", packname: "packname", author: "author", sc: "scText", donasi: "donasiText" };
      const LONG = new Set(["scText", "donasiText"]); // teks panjang (sc dan donasi)
      if (!key) {
        return say("Pilihan: name, prefix, packname, author, sc, donasi.\nContoh: !setbot name Aya Bot");
      }
      if (TOGGLES.includes(key.toLowerCase())) {
        const v = parseOnOff(rest[0], settings[key.toLowerCase()]);
        if (v === null) return say("Tulis on atau off.");
        U.setSettings(uid, { [key.toLowerCase()]: v });
        return say(`${key.toLowerCase()} ${v ? "diaktifkan" : "dinonaktifkan"}.`);
      }
      const field = map[key.toLowerCase()];
      if (!field) return say("Pilihan: name, prefix, packname, author, sc, donasi, autoread, autotyping, anticall.");
      if (!value) return say(`Tulis nilai untuk ${key}.`);
      const max = field === "prefixChars" ? 20 : LONG.has(field) ? 1000 : 30;
      U.setSettings(uid, { [field]: value.slice(0, max) });
      return say(`${key} diperbarui.`);
    }

    case "setppbot": {
      const src = imageMessageOf(m, jid);
      if (!src) return say("Reply foto yang mau dijadikan foto profil bot, atau kirim foto dengan caption !setppbot.");
      // Dimuat saat dipakai agar modul lain tetap bisa dimuat tanpa Baileys.
      const { downloadMediaMessage } = require("@whiskeysockets/baileys");
      const buffer = await downloadMediaMessage(src, "buffer", {}, {
        logger: undefined,
        reuploadRequest: sock.updateMediaMessage,
      });
      await sock.updateProfilePicture(sock.user.id, buffer);
      return say("Foto profil bot diperbarui.");
    }

    case "autoread":
    case "autotyping":
    case "anticall": {
      const v = parseOnOff(args[0], settings[name]);
      if (v === null) return say("Tulis on atau off.");
      U.setSettings(uid, { [name]: v });
      return say(`${name} ${v ? "diaktifkan" : "dinonaktifkan"}.`);
    }

    case "pairing": {
      const chk = checkPhone(args[0]);
      if (!chk.ok) return say(`Kirim nomor WhatsApp yang akan dijadikan bot tambahan.\n${chk.error}\nContoh: !pairing 6281234567890`);
      const phone = chk.phone;
      try {
        const code = await bot.pairExtra(phone);
        return say(`Kode pairing untuk ${phone}: *${code}*\n\nDi HP nomor itu buka WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon, lalu masukkan kode ini.`);
      } catch (err) {
        return say(`Gagal membuat kode pairing: ${err.message}`);
      }
    }

    case "clearchat": {
      // Pakai pesan command ini sebagai pesan terakhir, jadi tidak perlu mencatat apa pun.
      // Timestamp bisa berupa angka, string, atau objek Long: selalu ubah ke angka biasa.
      const rawTs = m.messageTimestamp;
      let ts = typeof rawTs === "object" && rawTs !== null
        ? (typeof rawTs.toNumber === "function" ? rawTs.toNumber() : Number(rawTs.low ?? 0))
        : Number(rawTs);
      if (!Number.isFinite(ts) || ts <= 0) ts = Math.floor(Date.now() / 1000);
      const last = { key: m.key, messageTimestamp: ts };
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await sock.chatModify({ delete: true, lastMessages: [last] }, jid);
          return;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      const msg = String(lastErr?.message || "tidak diketahui");
      const hint = /app state key|key not present/i.test(msg)
        ? "\nSinkronisasi sesi belum selesai. Tunggu beberapa menit setelah bot tersambung, lalu coba lagi."
        : /closed|not open|connection/i.test(msg)
          ? "\nKoneksi bot sedang terputus. Coba lagi setelah bot online."
          : "";
      return say(`Gagal menghapus chat: ${msg}${hint}`);
    }

    case "refreshgrup": {
      // Selalu ambil data langsung dari WhatsApp, tanpa cache. Coba ulang sekali kalau gagal.
      let groups;
      let lastErr;
      for (let attempt = 0; attempt < 2 && !groups; attempt++) {
        try {
          groups = Object.values(await sock.groupFetchAllParticipating());
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (!groups) {
        if (isGroup) {
          try {
            const g = await sock.groupMetadata(jid);
            return say(`Data grup ini disegarkan.\nGrup: ${g.subject} — ${g.participants?.length ?? 0} anggota.`);
          } catch {}
        }
        return say(`Gagal menyegarkan data grup: ${lastErr?.message || "tidak diketahui"}`);
      }
      const members = groups.reduce((n, g) => n + (g.participants?.length ?? 0), 0);
      let here = "";
      if (isGroup) {
        const g = groups.find((x) => x.id === jid);
        if (g) here = `\nGrup ini: ${g.subject} — ${g.participants?.length ?? 0} anggota.`;
      }
      return say(`Data grup disegarkan.\nTotal grup: ${groups.length}\nTotal anggota: ${members}${here}`);
    }

    default:
      return;
  }
}

module.exports = { ACTIONS, run };
