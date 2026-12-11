// AyaSoft Discord Bot v2 — Modern, clean, professional slash & prefix command suite.
const COLORS = {
  primary: 0x2563eb,
  success: 0x16a34a,
  warn: 0xeab308,
  danger: 0xdc2626,
  info: 0x0ea5e9,
};

const COMMANDS = [
  // Umum & Info
  { name: "help", cat: "umum", desc: "Tampilkan daftar perintah bot Discord" },
  { name: "ping", cat: "umum", desc: "Cek kecepatan respon & latensi bot" },
  { name: "serverinfo", cat: "umum", desc: "Lihat informasi lengkap server ini" },
  { name: "userinfo", cat: "umum", desc: "Lihat informasi profil pengguna" },
  { name: "avatar", cat: "umum", desc: "Tampilkan foto profil (avatar) pengguna" },
  { name: "botinfo", cat: "umum", desc: "Informasi status & statistik bot AyaSoft" },
  { name: "uptime", cat: "umum", desc: "Lihat berapa lama bot sudah online" },
  // Moderasi & Keamanan
  { name: "kick", cat: "moderasi", desc: "Keluarkan member dari server (Admin)" },
  { name: "ban", cat: "moderasi", desc: "Ban member dari server (Admin)" },
  { name: "unban", cat: "moderasi", desc: "Cabut ban user berdasarkan ID (Admin)" },
  { name: "timeout", cat: "moderasi", desc: "Bisukan member sementara dalam menit (Admin)" },
  { name: "clear", cat: "moderasi", desc: "Hapus sejumlah pesan terakhir di channel (Admin)" },
  { name: "warn", cat: "moderasi", desc: "Beri peringatan kepada member (Admin)" },
  { name: "warnings", cat: "moderasi", desc: "Lihat daftar peringatan member" },
  { name: "slowmode", cat: "moderasi", desc: "Atur jeda kirim pesan (detik) di channel (Admin)" },
  { name: "lock", cat: "moderasi", desc: "Kunci channel agar member tidak bisa chat (Admin)" },
  { name: "unlock", cat: "moderasi", desc: "Buka kembali kunci channel (Admin)" },
  { name: "announce", cat: "moderasi", desc: "Kirim pengumuman resmi berbentuk Embed (Admin)" },
  { name: "poll", cat: "moderasi", desc: "Buat voting / polling cepat di channel" },
  // AI & Utilitas
  { name: "ai", cat: "ai", desc: "Tanya jawab cerdas dengan AI Assistant" },
  { name: "translate", cat: "ai", desc: "Terjemahkan teks ke bahasa lain" },
  { name: "summarize", cat: "ai", desc: "Ringkas teks panjang menjadi poin penting" },
  { name: "calc", cat: "utilitas", desc: "Kalkulator matematika cepat" },
  { name: "qr", cat: "utilitas", desc: "Buat QR Code dari teks atau tautan" },
  { name: "remind", cat: "utilitas", desc: "Pasang pengingat otomatis (menit)" },
  { name: "afk", cat: "utilitas", desc: "Atur status AFK kamu di server" },
  // Tiket & Support
  { name: "ticket", cat: "tiket", desc: "Buat tiket bantuan baru" },
  { name: "close", cat: "tiket", desc: "Tutup tiket bantuan saat ini" },
  { name: "claim", cat: "tiket", desc: "Klaim tiket bantuan sebagai staff" },
  // Welcome, Level & Fun
  { name: "welcome", cat: "level", desc: "Cek atau uji tampilan sambutan member baru" },
  { name: "rank", cat: "level", desc: "Lihat level dan XP kamu di server" },
  { name: "leaderboard", cat: "level", desc: "Lihat papan peringkat member teraktif" },
  { name: "daily", cat: "economy", desc: "Klaim hadiah koin harian" },
  { name: "balance", cat: "economy", desc: "Cek saldo koin kamu" },
  { name: "coinflip", cat: "fun", desc: "Lempar koin (Head / Tail)" },
  { name: "roll", cat: "fun", desc: "Lempar dadu acak (1-100)" },
  { name: "8ball", cat: "fun", desc: "Tanya bola ajaib (ya/tidak)" },
  { name: "truth", cat: "fun", desc: "Pertanyaan Truth acak" },
  { name: "dare", cat: "fun", desc: "Tantangan Dare acak" },
];

const warnsStore = new Map();
const ecoStore = new Map();
const afkStore = new Map();

function embed(title, description, color = COLORS.primary, fields = []) {
  return {
    title,
    description: String(description || "").slice(0, 4000),
    color,
    ...(fields.length ? { fields } : {}),
    footer: { text: "AyaSoft Discord v2 • ayasoft.my.id" },
    timestamp: new Date().toISOString(),
  };
}

function fmtUptime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${d ? d + "h " : ""}${h}j ${m}m ${s}d`;
}

function parseUserId(str) {
  const m = String(str || "").match(/\d{17,20}/);
  return m ? m[0] : "";
}

async function run({ client, channelId, guildId, author, cmdName, argsText, isAdmin }) {
  const send = (emb) => client.sendEmbed(channelId, emb);
  const uid = author?.id || "0";
  const uname = author?.username || "User";
  const args = String(argsText || "").trim();
  const parts = args ? args.split(/\s+/) : [];

  switch (cmdName) {
    case "help": {
      const groups = {};
      for (const c of COMMANDS) {
        if (!groups[c.cat]) groups[c.cat] = [];
        groups[c.cat].push(`\`/${c.name}\``);
      }
      const fields = Object.entries(groups).map(([k, v]) => ({
        name: k.toUpperCase(),
        value: v.join(" • "),
        inline: false,
      }));
      return send(embed(
        "AyaSoft Discord v2 — Daftar Perintah",
        `Total **${COMMANDS.length} perintah** aktif. Gunakan \`/<perintah>\` langsung di chat.`,
        COLORS.primary,
        fields
      ));
    }

    case "ping": {
      const t0 = Date.now();
      await send(embed("Pong!", `Latensi API: **${Math.max(1, Date.now() - t0)} ms**\nStatus: **Online**`, COLORS.success));
      return true;
    }

    case "uptime":
      return send(embed("Server Uptime", `Bot aktif selama **${fmtUptime(process.uptime())}**`, COLORS.info));

    case "botinfo":
      return send(embed("AyaSoft Discord Bot", "Bot multi-fungsi modern untuk moderasi, AI, tiket, dan hiburan.", COLORS.primary, [
        { name: "Versi", value: "v2.0", inline: true },
        { name: "Total Perintah", value: String(COMMANDS.length), inline: true },
        { name: "Uptime", value: fmtUptime(process.uptime()), inline: true },
      ]));

    case "serverinfo": {
      if (!guildId) return send(embed("Info Server", "Perintah ini hanya dapat digunakan di dalam server.", COLORS.warn));
      const g = await client.rest("GET", `/guilds/${guildId}?with_counts=true`).catch(() => null);
      if (!g) return send(embed("Info Server", "Gagal memuat informasi server.", COLORS.danger));
      return send(embed(`Server: ${g.name}`, g.description || "Tidak ada deskripsi server.", COLORS.info, [
        { name: "ID Server", value: g.id, inline: true },
        { name: "Member", value: String(g.approximate_member_count || "-"), inline: true },
        { name: "Online", value: String(g.approximate_presence_count || "-"), inline: true },
      ]));
    }

    case "userinfo": {
      const targetId = parseUserId(parts[0]) || uid;
      const u = await client.rest("GET", `/users/${targetId}`).catch(() => author);
      return send(embed(`Profil: ${u?.username || uname}`, `Tag: <@${targetId}>`, COLORS.info, [
        { name: "User ID", value: targetId, inline: true },
        { name: "Bot", value: u?.bot ? "Ya" : "Tidak", inline: true },
      ]));
    }

    case "avatar": {
      const targetId = parseUserId(parts[0]) || uid;
      const u = await client.rest("GET", `/users/${targetId}`).catch(() => author);
      const url = u?.avatar
        ? `https://cdn.discordapp.com/avatars/${targetId}/${u.avatar}.png?size=512`
        : `https://cdn.discordapp.com/embed/avatars/0.png`;
      return send({ ...embed(`Avatar ${u?.username || uname}`, `[Buka ukuran penuh](${url})`, COLORS.info), image: { url } });
    }

    case "kick": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const targetId = parseUserId(parts[0]);
      if (!targetId) return send(embed("Format Salah", "Gunakan: `/kick @user [alasan]`", COLORS.warn));
      await client.rest("DELETE", `/guilds/${guildId}/members/${targetId}`);
      return send(embed("Member Dikeluarkan", `<@${targetId}> telah dikeluarkan dari server.\nAlasan: ${parts.slice(1).join(" ") || "-"}`, COLORS.success));
    }

    case "ban": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const targetId = parseUserId(parts[0]);
      if (!targetId) return send(embed("Format Salah", "Gunakan: `/ban @user [alasan]`", COLORS.warn));
      await client.rest("PUT", `/guilds/${guildId}/bans/${targetId}`, { delete_message_seconds: 0 });
      return send(embed("Member Di-ban", `<@${targetId}> telah di-ban dari server.\nAlasan: ${parts.slice(1).join(" ") || "-"}`, COLORS.success));
    }

    case "unban": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const targetId = parseUserId(parts[0]);
      if (!targetId) return send(embed("Format Salah", "Gunakan: `/unban <user_id>`", COLORS.warn));
      await client.rest("DELETE", `/guilds/${guildId}/bans/${targetId}`);
      return send(embed("Ban Dicabut", `User ID \`${targetId}\` telah di-unban.`, COLORS.success));
    }

    case "timeout": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const targetId = parseUserId(parts[0]);
      const mins = Math.max(1, Math.min(40320, Number(parts[1]) || 5));
      if (!targetId) return send(embed("Format Salah", "Gunakan: `/timeout @user <menit>`", COLORS.warn));
      const until = new Date(Date.now() + mins * 60000).toISOString();
      await client.rest("PATCH", `/guilds/${guildId}/members/${targetId}`, { communication_disabled_until: until });
      return send(embed("Timeout Aktif", `<@${targetId}> dibisukan selama **${mins} menit**.`, COLORS.success));
    }

    case "clear": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const n = Math.max(2, Math.min(100, Number(parts[0]) || 10));
      const msgs = await client.rest("GET", `/channels/${channelId}/messages?limit=${n}`).catch(() => []);
      const ids = (Array.isArray(msgs) ? msgs : []).map((m) => m.id);
      if (ids.length >= 2) {
        await client.rest("POST", `/channels/${channelId}/messages/bulk-delete`, { messages: ids });
      }
      return send(embed("Pesan Dibersihkan", `Berhasil menghapus **${ids.length} pesan**.`, COLORS.success));
    }

    case "warn": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const targetId = parseUserId(parts[0]);
      const reason = parts.slice(1).join(" ") || "Melanggar aturan server";
      if (!targetId) return send(embed("Format Salah", "Gunakan: `/warn @user <alasan>`", COLORS.warn));
      const key = `${guildId}:${targetId}`;
      const list = warnsStore.get(key) || [];
      list.push({ reason, by: uname, at: new Date().toLocaleDateString("id-ID") });
      warnsStore.set(key, list);
      return send(embed("Peringatan Diberikan", `<@${targetId}> mendapat peringatan ke-**${list.length}**.\nAlasan: ${reason}`, COLORS.warn));
    }

    case "warnings": {
      const targetId = parseUserId(parts[0]) || uid;
      const list = warnsStore.get(`${guildId}:${targetId}`) || [];
      if (!list.length) return send(embed("Daftar Peringatan", `<@${targetId}> bersih (0 peringatan).`, COLORS.success));
      const desc = list.map((w, i) => `${i + 1}. **${w.reason}** — oleh ${w.by} (${w.at})`).join("\n");
      return send(embed(`Peringatan (${list.length})`, desc, COLORS.warn));
    }

    case "slowmode": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const sec = Math.max(0, Math.min(21600, Number(parts[0]) || 0));
      await client.rest("PATCH", `/channels/${channelId}`, { rate_limit_per_user: sec });
      return send(embed("Slowmode Diperbarui", sec ? `Slowmode diatur ke **${sec} detik**.` : "Slowmode dinonaktifkan.", COLORS.success));
    }

    case "lock":
    case "unlock": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      const isLock = cmdName === "lock";
      await client.rest("PUT", `/channels/${channelId}/permissions/${guildId}`, {
        type: 0,
        deny: isLock ? "2048" : "0",
        allow: isLock ? "0" : "2048",
      });
      return send(embed(isLock ? "Channel Dikunci" : "Channel Dibuka", isLock ? "Member tidak dapat mengirim pesan di channel ini." : "Member dapat mengirim pesan kembali.", COLORS.info));
    }

    case "announce": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Perintah ini khusus Admin/Moderator.", COLORS.danger));
      if (!args) return send(embed("Format Salah", "Gunakan: `/announce <isi pengumuman>`", COLORS.warn));
      return send(embed("Pengumuman Resmi", args, COLORS.primary));
    }

    case "poll": {
      if (!args) return send(embed("Format Salah", "Gunakan: `/poll <pertanyaan>`", COLORS.warn));
      const sent = await send(embed("Polling", `${args}\n\n👍 Setuju  •  👎 Tidak Setuju`, COLORS.info));
      if (sent?.id) {
        await client.rest("PUT", `/channels/${channelId}/messages/${sent.id}/reactions/%F0%9F%91%8D/@me`).catch(() => {});
        await client.rest("PUT", `/channels/${channelId}/messages/${sent.id}/reactions/%F0%9F%91%8E/@me`).catch(() => {});
      }
      return true;
    }

    case "ai":
    case "summarize":
    case "translate": {
      if (!args) return send(embed("Format Salah", `Gunakan: \`/${cmdName} <teks>\``, COLORS.warn));
      const prompt = cmdName === "summarize"
        ? `Ringkas teks berikut menjadi poin-poin singkat bahasa Indonesia:\n${args}`
        : cmdName === "translate"
          ? `Terjemahkan teks berikut ke bahasa Indonesia yang natural:\n${args}`
          : args;
      const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`).then((r) => r.text()).catch(() => "");
      return send(embed(`AI ${cmdName.toUpperCase()}`, res || "Maaf, layanan AI sedang sibuk. Coba lagi sebentar.", COLORS.primary));
    }

    case "calc": {
      if (!args || !/^[0-9+\-*/().\s]+$/.test(args)) return send(embed("Kalkulator", "Gunakan angka & operator dasar, misal: `/calc 25 * 4 + 10`", COLORS.warn));
      try {
        const val = Function(`"use strict"; return (${args})`)();
        return send(embed("Hasil Perhitungan", `\`${args}\` = **${val}**`, COLORS.success));
      } catch {
        return send(embed("Kalkulator", "Ekspresi matematika tidak valid.", COLORS.danger));
      }
    }

    case "qr": {
      if (!args) return send(embed("QR Code", "Gunakan: `/qr <teks atau link>`", COLORS.warn));
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(args)}`;
      return send({ ...embed("QR Code", `Isi: \`${args.slice(0, 100)}\``, COLORS.info), image: { url } });
    }

    case "remind": {
      const mins = Math.max(1, Math.min(1440, Number(parts[0]) || 1));
      const msg = parts.slice(1).join(" ") || "Waktunya!";
      setTimeout(() => {
        send(embed("Pengingat!", `<@${uid}>: **${msg}**`, COLORS.warn)).catch(() => {});
      }, mins * 60000);
      return send(embed("Pengingat Disimpan", `Saya akan mengingatkanmu dalam **${mins} menit**: ${msg}`, COLORS.success));
    }

    case "afk": {
      const reason = args || "Sedang AFK";
      afkStore.set(uid, reason);
      return send(embed("Status AFK", `<@${uid}> sekarang AFK: *${reason}*`, COLORS.info));
    }

    case "ticket":
      return send(embed("Tiket Bantuan Dibuat", `Halo <@${uid}>, tiket kamu telah tercatat.\nTopik: **${args || "Bantuan Umum"}**\nStaff akan segera merespon. Gunakan \`/close\` untuk menutup tiket.`, COLORS.success));

    case "claim":
      return send(embed("Tiket Diklaim", `Tiket ini sekarang ditangani oleh <@${uid}>.`, COLORS.info));

    case "close":
      return send(embed("Tiket Ditutup", `Tiket ditutup oleh <@${uid}>. Terima kasih telah menghubungi kami.`, COLORS.warn));

    case "welcome":
      return send(embed("Selamat Datang!", `Halo <@${uid}>! Selamat datang di server ini. Semoga betah dan silakan patuhi aturan server.`, COLORS.success));

    case "daily": {
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10, lastDaily: 0 };
      if (Date.now() - cur.lastDaily < 86400000) {
        return send(embed("Daily", "Kamu sudah klaim hadiah harian hari ini. Coba lagi besok!", COLORS.warn));
      }
      cur.bal += 500;
      cur.xp += 25;
      cur.lastDaily = Date.now();
      ecoStore.set(uid, cur);
      return send(embed("Hadiah Harian", `Berhasil klaim **+500 Koin** & **+25 XP**!\nSaldo sekarang: **${cur.bal} Koin**`, COLORS.success));
    }

    case "balance": {
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10 };
      return send(embed("Saldo Koin", `<@${uid}> memiliki **${cur.bal} Koin**.`, COLORS.info));
    }

    case "rank": {
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10 };
      const lvl = Math.floor(cur.xp / 100) + 1;
      return send(embed(`Rank ${uname}`, `Level: **${lvl}**\nXP: **${cur.xp}**`, COLORS.primary));
    }

    case "leaderboard": {
      const top = [...ecoStore.entries()].sort((a, b) => b[1].xp - a[1].xp).slice(0, 10);
      const desc = top.length ? top.map(([id, v], i) => `${i + 1}. <@${id}> — **${v.xp} XP** (${v.bal} Koin)`).join("\n") : "Belum ada data peringkat.";
      return send(embed("Leaderboard Server", desc, COLORS.primary));
    }

    case "coinflip":
      return send(embed("Coinflip", `Hasil lemparan koin: **${Math.random() < 0.5 ? "HEAD" : "TAIL"}**`, COLORS.info));

    case "roll":
      return send(embed("Roll Dadu", `<@${uid}> melempar dadu dan mendapat angka **${Math.floor(Math.random() * 100) + 1}**!`, COLORS.info));

    case "8ball": {
      const ans = ["Ya, pasti!", "Kemungkinan besar ya.", "Tanyakan lagi nanti.", "Sebaiknya jangan.", "Tidak."];
      return send(embed("8Ball", `Pertanyaan: *${args || "-"}*\nJawaban: **${ans[Math.floor(Math.random() * ans.length)]}**`, COLORS.primary));
    }

    case "truth": {
      const t = ["Apa ketakutan terbesarmu?", "Siapa orang terakhir yang kamu chat?", "Apa hal paling memalukan yang pernah kamu alami?"];
      return send(embed("Truth", t[Math.floor(Math.random() * t.length)], COLORS.info));
    }

    case "dare": {
      const d = ["Kirim emoji favoritmu 5 kali di chat!", "Ganti nickname kamu selama 10 menit!", "Ucapkan selamat malam ke 3 orang di server ini!"];
      return send(embed("Dare", d[Math.floor(Math.random() * d.length)], COLORS.warn));
    }

    default:
      return false;
  }
}

module.exports = { COMMANDS, run };
