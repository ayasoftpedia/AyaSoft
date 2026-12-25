const fb = require("./feedback");
const config = require("./config");
const { db, getUser, getTier } = require("./db");
const { ensureOwnerStore } = require("./owner");

const UNSUR = {
  h: ["Hidrogen", "H", 1, "1.008", "Nonlogam"],
  he: ["Helium", "He", 2, "4.0026", "Gas Mulia"],
  li: ["Litium", "Li", 3, "6.94", "Logam Alkali"],
  c: ["Karbon", "C", 6, "12.011", "Nonlogam"],
  n: ["Nitrogen", "N", 7, "14.007", "Nonlogam"],
  o: ["Oksigen", "O", 8, "15.999", "Nonlogam"],
  na: ["Natrium", "Na", 11, "22.990", "Logam Alkali"],
  mg: ["Magnesium", "Mg", 12, "24.305", "Alkali Tanah"],
  al: ["Aluminium", "Al", 13, "26.982", "Logam Pascatransisi"],
  si: ["Silikon", "Si", 14, "28.085", "Metaloid"],
  p: ["Fosfor", "P", 15, "30.974", "Nonlogam"],
  s: ["Belerang", "S", 16, "32.06", "Nonlogam"],
  cl: ["Klorin", "Cl", 17, "35.45", "Halogen"],
  k: ["Kalium", "K", 19, "39.098", "Logam Alkali"],
  ca: ["Kalsium", "Ca", 20, "40.078", "Alkali Tanah"],
  fe: ["Besi", "Fe", 26, "55.845", "Logam Transisi"],
  cu: ["Tembaga", "Cu", 29, "63.546", "Logam Transisi"],
  zn: ["Seng", "Zn", 30, "65.38", "Logam Transisi"],
  ag: ["Perak", "Ag", 47, "107.87", "Logam Transisi"],
  au: ["Emas", "Au", 79, "196.97", "Logam Transisi"],
  hg: ["Raksa", "Hg", 80, "200.59", "Logam Transisi"],
  pb: ["Timbal", "Pb", 82, "207.2", "Logam Pascatransisi"],
  u: ["Uranium", "U", 92, "238.03", "Aktinida"]
};

async function handleInfoCommands(sock, msg, command, args, ctxInfo) {
  const { jid, senderJid, senderNum, user } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const refJid = ctx?.mentionedJid?.[0] || ctx?.participant || senderJid;
  const refNum = refJid.replace(/@.+$/, "");
  const targetUser = refNum === senderNum ? user : getUser(refNum, refNum);

  switch (command) {
    case "balance": {
      return reply(`Balance @${refNum}: *${targetUser.balance || 0}*`, { mentions: [refJid] });
    }

    case "limit": {
      const lim = targetUser.status === "Developer" || targetUser.status === "Owner" || targetUser.status === "Premium" ? "Unlimited" : targetUser.limit;
      return reply(`Limit @${refNum}: *${lim}*`, { mentions: [refJid] });
    }

    case "cekpremium": {
      return reply(`Status @${refNum}: *${targetUser.status}*`, { mentions: [refJid] });
    }

    case "listpremium": {
      const list = Object.entries(db.users || {})
        .filter(([, u]) => u.status === "Premium" || u.status === "Developer");
      if (!list.length) return reply("Belum ada user Premium.");
      const mentions = list.map(([n]) => `${n}@s.whatsapp.net`);
      const lines = list.map(([n, u], i) => `${i + 1}. @${n} (${u.status})`).join("\n");
      return reply(`*Daftar User Premium (${list.length})*\n\n${lines}`, { mentions });
    }

    case "listban": {
      const banned = ensureOwnerStore().banned || [];
      if (!banned.length) return reply("Tidak ada user yang diban.");
      const mentions = banned.map((n) => `${n}@s.whatsapp.net`);
      const lines = banned.map((n, i) => `${i + 1}. @${n}`).join("\n");
      return reply(`*Daftar Ban (${banned.length})*\n\n${lines}`, { mentions });
    }

    case "listblock": {
      try {
        const list = await sock.fetchBlocklist();
        if (!list.length) return reply("Daftar blokir WhatsApp kosong.");
        const lines = list.slice(0, 30).map((j, i) => `${i + 1}. @${j.split("@")[0]}`).join("\n");
        return reply(`*Daftar Blokir (${list.length})*\n\n${lines}`, { mentions: list.slice(0, 30) });
      } catch {
        return reply(fb.error);
      }
    }

    case "listgroup": {
      try {
        const showLimit = args.some((a) => a.toLowerCase() === "--show-limit-received");
        const groups = Object.values(await sock.groupFetchAllParticipating())
          .sort((a, b) => (b.participants?.length || 0) - (a.participants?.length || 0));
        if (!groups.length) return reply("Bot belum bergabung di grup mana pun.");
        const lines = groups.map((g, i) => {
          const gData = db.groups?.[g.id] || {};
          const limitReceived = Number(gData.limitReceived || 0);
          const extra = showLimit ? `\n   📊 Limit Received: ${limitReceived}` : "";
          return `${i + 1}. *${g.subject}*\n   👥 Member: ${g.participants?.length || 0}\n   🆔 ${g.id}${extra}`;
        }).join("\n\n");
        return reply(`📋 *DAFTAR GRUP (${groups.length})*\n\n${lines}`);
      } catch {
        return reply(fb.error);
      }
    }

    case "topglobal": {
      const entries = Object.entries(db.users || {})
        .sort((a, b) => (b[1].level - a[1].level) || (b[1].xp - a[1].xp) || (b[1].balance - a[1].balance))
        .slice(0, 10);
      if (!entries.length) return reply("Belum ada data leaderboard.");
      const mentions = entries.map(([n]) => `${n}@s.whatsapp.net`);
      const lines = entries.map(([n, u], i) => `${i + 1}. @${n} — Lv.${u.level} (${getTier(u.level)}) · Bal: ${u.balance}`).join("\n");
      return reply(`🏆 *TOP GLOBAL (${entries.length})*\n\n${lines}`, { mentions });
    }

    case "toplocal": {
      if (!jid.endsWith("@g.us")) return reply(fb.groupOnly);
      const meta = await sock.groupMetadata(jid);
      const memberNums = new Set(meta.participants.map((p) => p.id.split("@")[0]));
      const entries = Object.entries(db.users || {})
        .filter(([n]) => memberNums.has(n))
        .sort((a, b) => (b[1].level - a[1].level) || (b[1].xp - a[1].xp) || (b[1].balance - a[1].balance))
        .slice(0, 10);
      if (!entries.length) return reply("Belum ada data leaderboard untuk grup ini.");
      const mentions = entries.map(([n]) => `${n}@s.whatsapp.net`);
      const lines = entries.map(([n, u], i) => `${i + 1}. @${n} — Lv.${u.level} (${getTier(u.level)}) · Bal: ${u.balance}`).join("\n");
      return reply(`*Top Lokal Grup*\n\n${lines}`, { mentions });
    }

    case "infogempa": {
      try {
        const res = await fetch("https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json");
        const data = (await res.json())?.Infogempa?.gempa;
        if (!data) throw new Error("Kosong");
        const text =
          `*Info Gempa Terbaru (BMKG)*\n` +
          `• Waktu     : ${data.Tanggal} ${data.Jam}\n` +
          `• Magnitudo : ${data.Magnitude}\n` +
          `• Kedalaman : ${data.Kedalaman}\n` +
          `• Lokasi    : ${data.Wilayah}\n` +
          `• Koordinat : ${data.Lintang}, ${data.Bujur}\n` +
          `• Potensi   : ${data.Potensi}`;
        if (data.Shakemap) {
          await sock.sendMessage(jid, { image: { url: `https://data.bmkg.go.id/DataMKG/TEWS/${data.Shakemap}` }, caption: text }, { quoted: msg });
        } else {
          await reply(text);
        }
      } catch {
        await reply(fb.error);
      }
      return true;
    }

    case "infocovid": {
      try {
        const res = await fetch("https://disease.sh/v3/covid-19/countries/Indonesia");
        const d = await res.json();
        return reply(
          `*Info COVID-19 Indonesia*\n` +
          `• Total Kasus : ${Number(d.cases || 0).toLocaleString("id-ID")}\n` +
          `• Sembuh      : ${Number(d.recovered || 0).toLocaleString("id-ID")}\n` +
          `• Meninggal   : ${Number(d.deaths || 0).toLocaleString("id-ID")}\n` +
          `• Aktif       : ${Number(d.active || 0).toLocaleString("id-ID")}`
        );
      } catch {
        return reply(fb.error);
      }
    }

    case "infounsur": {
      const q = (args.join(" ") || "").trim().toLowerCase();
      if (!q) return reply("Masukkan simbol atau nama unsur. Contoh: infounsur Au atau infounsur Oksigen");
      const found = UNSUR[q] || Object.values(UNSUR).find((u) => u[0].toLowerCase() === q);
      if (!found) return reply(`Unsur "${args.join(" ")}" tidak ditemukan di daftar.`);
      return reply(
        `*Info Unsur Kimia*\n` +
        `• Nama       : ${found[0]}\n` +
        `• Simbol     : ${found[1]}\n` +
        `• Nomor Atom : ${found[2]}\n` +
        `• Massa Atom : ${found[3]}\n` +
        `• Golongan   : ${found[4]}`
      );
    }

    case "kodebahasa": {
      return reply(
        `*Kode Bahasa (untuk translate)*\n` +
        `• id — Indonesia\n` +
        `• en — Inggris\n` +
        `• ja — Jepang\n` +
        `• ko — Korea\n` +
        `• zh — Mandarin\n` +
        `• ar — Arab\n` +
        `• ms — Melayu\n` +
        `• fr — Prancis\n` +
        `• de — Jerman\n` +
        `• es — Spanyol\n` +
        `• th — Thailand\n` +
        `• jw — Jawa\n` +
        `• su — Sunda`
      );
    }

    case "cekchannel": {
      const link = args[0] || "";
      const m = link.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
      if (!m) return reply("Masukkan link channel WhatsApp. Contoh: cekchannel https://whatsapp.com/channel/xxx");
      try {
        if (typeof sock.newsletterMetadata !== "function") {
          return reply("Fitur cekchannel belum didukung oleh versi Baileys saat ini.");
        }
        const meta = await sock.newsletterMetadata("invite", m[1]);
        return reply(
          `*Info Channel*\n` +
          `• Nama      : ${meta.name || "-"}\n` +
          `• ID        : ${meta.id || "-"}\n` +
          `• Pengikut  : ${meta.subscribers ?? "-"}\n` +
          `• Deskripsi : ${meta.description || "-"}`
        );
      } catch {
        return reply(fb.error);
      }
    }

    case "report": {
      const text = args.join(" ").trim();
      if (!text) return reply("Tuliskan laporan kamu. Contoh: report command sticker error");
      const ownerNum = (config.ownerNumbers || [])[0];
      if (!ownerNum) return reply("Nomor owner belum dikonfigurasi.");
      await sock.sendMessage(`${ownerNum}@s.whatsapp.net`, {
        text: `*Laporan User*\n• Dari  : @${senderNum}\n• Pesan : ${text}`,
        mentions: [senderJid]
      });
      return reply("Laporan kamu sudah diteruskan ke owner.");
    }

    default:
      return false;
  }
}

const INFO_COMMANDS = new Set([
  "balance", "cekchannel", "cekpremium", "infocovid", "infogempa", "infounsur",
  "kodebahasa", "limit", "listban", "listblock", "listgroup", "listpremium",
  "report", "topglobal", "toplocal"
]);

module.exports = { INFO_COMMANDS, handleInfoCommands };
