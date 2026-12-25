const { loadUpdates, formatReleaseMessage } = require("./channel_updater");
const fb = require("./feedback");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const config = require("./config");
const { ensureOwnerStore } = require("./owner");
const { db, saveDB, touchPairStreak, getUserStreaks, dayKey } = require("./db");
const pkg = require("../../package.json");

function formatDuration(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}h`);
  if (h) parts.push(`${h}j`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}d`);
  return parts.join(" ");
}

function toMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function yesterdayKey() {
  const d = new Date(Date.now() - 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function handleGeneralCommands(sock, msg, command, args, ctxInfo) {
  const { jid, senderJid, senderNum, user, totalCommands } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });

  switch (command) {
    case "changelog": {
      const data = loadUpdates();
      const releases = (data.releases || []).slice(0, 3);
      if (!releases.length) return reply("Belum ada riwayat pembaruan.");
      const text = releases.map((r) => formatReleaseMessage(r)).join("\n\n━━━━━━━━━━━━━━━\n\n");
      await reply(text);
      return true;
    }

    case "everyone": {
      if (!jid.endsWith("@g.us")) {
        await reply(fb.groupOnly);
        return true;
      }
      try {
        const meta = await sock.groupMetadata(jid);
        const members = meta.participants.map((p) => p.id);
        const customText = args.join(" ").trim();
        const header = customText ? `${customText}\n\n` : "";
        const mentionsText = members.map((id) => `@${id.split("@")[0]}`).join(" ");
        await sock.sendMessage(jid, { text: `${header}${mentionsText}`, mentions: members }, { quoted: msg });
      } catch (err) {
        console.error("[EVERYONE]", err);
        await reply(fb.error);
      }
      return true;
    }

    case "infobot": {
      const mem = process.memoryUsage();
      const userCount = Object.keys(db.users || {}).length;
      const oToggles = ensureOwnerStore().toggles || {};
      const upData = loadUpdates();
      const onOff = (v) => (v ? "on" : "off");
      await reply(
        `*${config.botName}*\n` +
        `• Versi    : v${pkg.version}\n` +
        `• Server   : ayasoft.my.id\n` +
        `• Mode     : ${config.mode}\n` +
        `• Anticall : ${onOff(config.rejectCall)}\n` +
        `• Uptime   : ${formatDuration(process.uptime())}\n` +
        `• RAM      : ${toMB(mem.rss)}\n` +
        `• Runtime  : Node.js ${process.version}\n` +
        `• User     : ${userCount} terdaftar\n` +
        `• Command  : ${totalCommands} aktif\n\n` +
        `*STATUS FITUR*\n` +
        `• Block PC        : ${onOff(oToggles.blockpc)}\n` +
        `• PC Only Prem    : ${onOff(oToggles.pconlyprem)}\n` +
        `• Only Prem       : ${onOff(oToggles.onlyprem)}\n` +
        `• Grup Wajib Sewa : ${onOff(oToggles.grouponlypremium)}\n` +
        `• Auto Read       : ${onOff(oToggles.autoread)}\n` +
        `• Auto Type       : ${onOff(oToggles.autotype)}\n` +
        `• Promo Channel   : ${onOff(db.promoChannelEnabled !== false)}\n` +
        `• Auto UPCH       : ${onOff(upData.autoPost)}`
      );
      return true;
    }

    case "owner": {
      const extra = ensureOwnerStore().extraOwners || [];
      const owners = [...new Set([...(config.ownerNumbers || []), ...extra])];
      if (!owners.length) {
        await reply("Kontak owner belum dikonfigurasi.");
        return true;
      }
      const contacts = owners.map((num, idx) => {
        const label = idx === 0 ? `Developer ${config.botName}` : `Owner ${idx} ${config.botName}`;
        return {
          vcard:
            `BEGIN:VCARD\n` +
            `VERSION:3.0\n` +
            `FN:${label}\n` +
            `TEL;type=CELL;type=VOICE;waid=${num}:+${num}\n` +
            `END:VCARD`
        };
      });
      await sock.sendMessage(
        jid,
        {
          contacts: {
            displayName: `Owner ${config.botName}`,
            contacts
          }
        },
        { quoted: msg }
      );
      return true;
    }

    case "resend": {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const quoted = ctx?.quotedMessage;
      if (!quoted) {
        await reply("Reply pesan atau media yang ingin dikirim ulang.");
        return true;
      }
      const unwrapped =
        quoted.viewOnceMessage?.message ||
        quoted.viewOnceMessageV2?.message ||
        quoted.viewOnceMessageV2Extension?.message ||
        quoted;
      const fakeMsg = {
        key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant },
        message: unwrapped
      };

      try {
        if (unwrapped.imageMessage) {
          const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
          await sock.sendMessage(jid, { image: buf, caption: unwrapped.imageMessage.caption || "" }, { quoted: msg });
        } else if (unwrapped.videoMessage) {
          const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
          await sock.sendMessage(jid, { video: buf, caption: unwrapped.videoMessage.caption || "" }, { quoted: msg });
        } else if (unwrapped.audioMessage) {
          const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
          await sock.sendMessage(jid, { audio: buf, mimetype: unwrapped.audioMessage.mimetype || "audio/ogg; codecs=opus", ptt: !!unwrapped.audioMessage.ptt }, { quoted: msg });
        } else if (unwrapped.stickerMessage) {
          const buf = await downloadMediaMessage(fakeMsg, "buffer", {});
          await sock.sendMessage(jid, { sticker: buf }, { quoted: msg });
        } else {
          const txt = unwrapped.conversation || unwrapped.extendedTextMessage?.text;
          if (!txt) {
            await reply("Jenis pesan ini belum didukung untuk dikirim ulang.");
          } else {
            await sock.sendMessage(jid, { text: txt }, { quoted: msg });
          }
        }
      } catch (err) {
        console.error("[RESEND]", err);
        await reply(fb.error);
      }
      return true;
    }

    case "sender": {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const targetJid = ctx?.participant || senderJid;
      const targetNum = targetJid.replace(/@.+$/, "");
      const targetName = ctx?.participant ? (db.users[targetNum]?.name || targetNum) : (user.name || targetNum);
      await reply(
        `*Info Pengirim*\n` +
        `• Nama : ${targetName}\n` +
        `• Tag  : @${targetNum}\n` +
        `• API  : wa.me/${targetNum}\n` +
        `• JID  : ${targetJid}`,
        { mentions: [targetJid] }
      );
      return true;
    }

    case "streak": {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const mentioned = ctx?.mentionedJid?.[0] || ctx?.participant;
      const targetNum = mentioned ? mentioned.replace(/@.+$/, "") : null;

      // Jika reply atau tag seseorang -> cek/mulai streak 2 arah dengan orang itu
      if (targetNum && targetNum !== senderNum) {
        const s = touchPairStreak(senderNum, targetNum);
        const today = dayKey(0);
        const done = s.lastCompletedDate === today;
        const badge = s.count >= 100 ? "🔥🔥🔥" : s.count >= 30 ? "🔥🔥" : done ? "🔥" : "⏳";
        const statusLine = done
          ? `Menyala hari ini (*${s.count} hari*)`
          : `Menunggu balasan @${targetNum} hari ini`;
        await reply(
          `${badge} *Streak dengan @${targetNum}*\n` +
          `• Status : ${statusLine}\n` +
          `• Rekor  : ${s.best || s.count} hari\n\n` +
          `_Saling balas chat minimal 1x per hari supaya api streak tetap menyala._`,
          { mentions: [`${targetNum}@s.whatsapp.net`] }
        );
        return true;
      }

      // Tanpa tag -> tampilkan daftar semua streak aktif user
      const list = getUserStreaks(senderNum);
      if (!list.length) {
        await reply(
          "Belum ada streak aktif.\n" +
          "Reply pesan teman atau ketik `streak @tag` untuk mulai streak 2 arah ala TikTok."
        );
        return true;
      }
      const mentions = list.map((x) => `${x.partner}@s.whatsapp.net`);
      const lines = list.slice(0, 15).map((x) => {
        const icon = x.doneToday ? "🔥" : "⏳";
        const note = x.doneToday ? `${x.count} hari` : `${x.count} hari (menunggu @${x.waitingFor})`;
        return `${icon} @${x.partner} — ${note}`;
      });
      await reply(
        `*Daftar Streak Kamu*\n\n` +
        `${lines.join("\n")}\n\n` +
        `_🔥 = menyala hari ini | ⏳ = menunggu balasan_`,
        { mentions }
      );
      return true;
    }

    case "version": {
      const baileysVer = pkg.dependencies?.["@whiskeysockets/baileys"] || "unknown";
      await reply(
        `*Versi Sistem*\n` +
        `• Bot     : ${config.botName} v${pkg.version}\n` +
        `• Node.js : ${process.version}\n` +
        `• Baileys : ${baileysVer}`
      );
      return true;
    }

    default:
      return false;
  }
}

module.exports = { handleGeneralCommands };
