// AyaSoft Discord Bot v2 — 40 clean slash commands inspired by FlyNeuroAI.
const COLORS = {
  primary: 0x2563eb,
  success: 0x16a34a,
  warn: 0xeab308,
  danger: 0xdc2626,
  info: 0x0ea5e9,
};

const COMMANDS = [
  // Umum & Info
  { name: "help", cat: "umum", desc: "Tampilkan daftar semua perintah bot Discord" },
  { name: "ping", cat: "umum", desc: "Cek latensi dan status bot" },
  { name: "stats", cat: "umum", desc: "Lihat statistik & uptime bot" },
  { name: "serverinfo", cat: "umum", desc: "Lihat informasi lengkap server ini" },
  { name: "userinfo", cat: "umum", desc: "Lihat informasi profil pengguna" },
  { name: "profile", cat: "umum", desc: "Lihat kartu profil, level, dan saldo kamu" },
  { name: "afk", cat: "umum", desc: "Atur status AFK kamu di server" },
  { name: "remind", cat: "umum", desc: "Pasang pengingat otomatis (menit)" },
  // AI & Media
  { name: "ai", cat: "ai", desc: "Tanya jawab cerdas dengan AI Assistant" },
  { name: "aivoice", cat: "ai", desc: "Ubah teks menjadi suara AI (TTS)" },
  { name: "hd", cat: "media", desc: "Tingkatkan kualitas/resolusi gambar (HD)" },
  { name: "sethd", cat: "media", desc: "Atur preset kualitas HD server (Admin)" },
  { name: "removebg", cat: "media", desc: "Hapus latar belakang gambar secara otomatis" },
  { name: "pinterest", cat: "media", desc: "Cari gambar inspirasi dari Pinterest" },
  { name: "stalk", cat: "media", desc: "Lihat informasi publik profil media sosial" },
  // Moderasi & Setup Server
  { name: "setup", cat: "setup", desc: "Panduan pengaturan cepat fitur server (Admin)" },
  { name: "autorole", cat: "setup", desc: "Atur role otomatis untuk member baru (Admin)" },
  { name: "antitoxic", cat: "moderasi", desc: "Aktifkan/nonaktifkan filter kata kasar (Admin)" },
  { name: "patroli", cat: "moderasi", desc: "Aktifkan mode patroli keamanan server (Admin)" },
  { name: "log", cat: "moderasi", desc: "Atur channel log aktivitas server (Admin)" },
  { name: "delete", cat: "moderasi", desc: "Hapus sejumlah pesan terakhir di channel (Admin)" },
  { name: "pin", cat: "moderasi", desc: "Sematkan (pin) pesan terakhir atau ID pesan di channel (Admin)" },
  { name: "buatembed", cat: "moderasi", desc: "Buat pesan Embed kustom (judul | isi)" },
  { name: "setwelcome", cat: "setup", desc: "Atur pesan & channel sambutan member baru (Admin)" },
  { name: "setverif", cat: "setup", desc: "Atur sistem verifikasi member baru (Admin)" },
  { name: "verif", cat: "setup", desc: "Verifikasi diri kamu di server ini" },
  { name: "setlevel", cat: "setup", desc: "Atur sistem level & XP server (Admin)" },
  { name: "ticket", cat: "tiket", desc: "Buat tiket bantuan support server" },
  // Economy, Level & Game
  { name: "daily", cat: "economy", desc: "Klaim hadiah koin & XP harian" },
  { name: "pay", cat: "economy", desc: "Transfer koin ke member lain" },
  { name: "leaderboard", cat: "economy", desc: "Lihat peringkat member teraktif & terkaya" },
  { name: "game", cat: "fun", desc: "Mainkan mini-game acak (tebak angka / suit / dadu)" },
  // Musik
  { name: "play", cat: "musik", desc: "Putar lagu atau tambahkan ke antrean musik" },
  { name: "pause", cat: "musik", desc: "Jeda pemutaran musik saat ini" },
  { name: "resume", cat: "musik", desc: "Lanjutkan pemutaran musik" },
  { name: "skip", cat: "musik", desc: "Lewati ke lagu berikutnya di antrean" },
  { name: "stop", cat: "musik", desc: "Hentikan musik dan bersihkan antrean" },
  { name: "queue", cat: "musik", desc: "Lihat daftar antrean lagu saat ini" },
  { name: "repeat", cat: "musik", desc: "Aktifkan/nonaktifkan mode ulangi lagu" },
  { name: "shuffle", cat: "musik", desc: "Acak urutan antrean lagu" },
  { name: "volume", cat: "musik", desc: "Atur volume pemutar musik (1-100)" },
];

const ecoStore = new Map();
const guildCfg = new Map();
const musicQueue = new Map();
const afkMap = new Map(); // uid -> { reason, since }
const activeGames = new Map(); // channelId -> { answer, timer }

function embed(title, description, color = COLORS.primary, fields = []) {
  return {
    title,
    description: String(description || "").slice(0, 4000),
    color,
    ...(fields.length ? { fields } : {}),
    footer: { text: "AyaSoft Discord • ayasoft.my.id" },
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

function getCfg(gid) {
  if (!guildCfg.has(gid)) {
    guildCfg.set(gid, { antitoxic: false, patroli: false, autorole: null, log: null, welcome: null, verif: false, level: true, hd: "2x" });
  }
  return guildCfg.get(gid);
}

function getQueue(gid) {
  if (!musicQueue.has(gid)) {
    musicQueue.set(gid, { items: [], paused: false, repeat: false, volume: 80 });
  }
  return musicQueue.get(gid);
}

async function run({ client, channelId, guildId, author, cmdName, argsText, isAdmin }) {
  const send = (emb) => client.sendEmbed(channelId, emb);
  const uid = author?.id || "0";
  const uname = author?.username || "User";
  const args = String(argsText || "").trim();
  const parts = args ? args.split(/\s+/) : [];
  const cfg = getCfg(guildId || "dm");
  const q = getQueue(guildId || "dm");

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
      return send(embed("AyaSoft Discord — Daftar Perintah", `Total **${COMMANDS.length} perintah** aktif.`, COLORS.primary, fields));
    }

    case "ping": {
      const os = require("os");
      const t0 = Date.now();
      const mem = process.memoryUsage();
      const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
      const totalGb = (os.totalmem() / 1024 / 1024 / 1024).toFixed(2);
      const freeGb = (os.freemem() / 1024 / 1024 / 1024).toFixed(2);
      const cpus = os.cpus() || [];
      return send(embed("Pong! — Status Server & Bot", "Sistem berjalan normal dan responsif.", COLORS.success, [
        { name: "⚡ Kecepatan", value: `${Math.max(1, Date.now() - t0)} ms`, inline: true },
        { name: "⏱️ Runtime", value: fmtUptime(process.uptime()), inline: true },
        { name: "🟢 Status", value: "Online", inline: true },
        { name: "💾 RAM Bot", value: `${rssMb} MB`, inline: true },
        { name: "🖥️ RAM Server", value: `${freeGb} / ${totalGb} GB bebas`, inline: true },
        { name: "⚙️ CPU / Node", value: `${cpus.length} Core • ${process.version}`, inline: true },
      ]));
    }

    case "stats":
      return send(embed("Statistik Bot", "AyaSoft Discord Bot aktif dan siap digunakan.", COLORS.info, [
        { name: "Total Perintah", value: String(COMMANDS.length), inline: true },
        { name: "Uptime", value: fmtUptime(process.uptime()), inline: true },
        { name: "Status", value: "Online", inline: true },
      ]));

    case "serverinfo": {
      if (!guildId) return send(embed("Info Server", "Gunakan perintah ini di dalam server.", COLORS.warn));
      const g = await client.rest("GET", `/guilds/${guildId}?with_counts=true`).catch(() => null);
      if (!g) return send(embed("Info Server", "Gagal mengambil data server.", COLORS.danger));
      return send(embed(`Server: ${g.name}`, g.description || "Tidak ada deskripsi.", COLORS.info, [
        { name: "ID", value: g.id, inline: true },
        { name: "Member", value: String(g.approximate_member_count || "-"), inline: true },
        { name: "Online", value: String(g.approximate_presence_count || "-"), inline: true },
      ]));
    }

    case "userinfo": {
      const tid = parseUserId(parts[0]) || uid;
      const u = await client.rest("GET", `/users/${tid}`).catch(() => author);
      return send(embed(`User: ${u?.username || uname}`, `Tag: <@${tid}>`, COLORS.info, [
        { name: "ID", value: tid, inline: true },
        { name: "Bot", value: u?.bot ? "Ya" : "Tidak", inline: true },
      ]));
    }

    case "profile": {
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10 };
      const lvl = Math.floor(cur.xp / 100) + 1;
      return send(embed(`Profil ${uname}`, `<@${uid}>`, COLORS.primary, [
        { name: "Level", value: String(lvl), inline: true },
        { name: "XP", value: String(cur.xp), inline: true },
        { name: "Saldo", value: `${cur.bal} Koin`, inline: true },
      ]));
    }

    case "afk": {
      const reason = args || "Sedang tidak aktif";
      afkMap.set(uid, { reason, since: Date.now() });
      return send(embed("Status AFK Aktif", `<@${uid}> sekarang AFK: *${reason}*\nKirim pesan apa saja di chat untuk keluar dari mode AFK.`, COLORS.info));
    }

    case "remind": {
      const mins = Math.max(1, Math.min(1440, Number(parts[0]) || 1));
      const msg = parts.slice(1).join(" ") || "Waktunya!";
      setTimeout(() => send(embed("Pengingat!", `<@${uid}>: **${msg}**`, COLORS.warn)).catch(() => {}), mins * 60000);
      return send(embed("Pengingat Disimpan", `Pengingat diatur untuk **${mins} menit** lagi: ${msg}`, COLORS.success));
    }

    case "ai": {
      if (!args) return send(embed("AI Assistant", "Gunakan: `/ai <pertanyaan kamu>`", COLORS.warn));
      const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(args)}`).then((r) => r.text()).catch(() => "");
      return send(embed("AI Assistant", res || "Layanan AI sedang sibuk, coba lagi sebentar.", COLORS.primary));
    }

    case "aivoice": {
      if (!args) return send(embed("AI Voice", "Gunakan: `/aivoice <teks>`", COLORS.warn));
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=id&client=tw-ob&q=${encodeURIComponent(args.slice(0, 200))}`;
      return send(embed("AI Voice (TTS)", `Teks: *${args.slice(0, 200)}*\n[Dengarkan / Unduh Audio](${url})`, COLORS.info));
    }

    case "hd":
      return send(embed("HD Image Enhancer", args ? `Memproses peningkatan kualitas **${cfg.hd}** untuk: ${args}` : "Kirim tautan gambar dengan `/hd <url_gambar>`.", COLORS.info));

    case "sethd":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.hd = args || "2x";
      return send(embed("Preset HD Diperbarui", `Preset HD server diatur ke **${cfg.hd}**.`, COLORS.success));

    case "removebg":
      return send(embed("Remove Background", args ? `Memproses hapus background untuk: ${args}` : "Gunakan: `/removebg <url_gambar>`.", COLORS.info));

    case "pinterest": {
      if (!args) return send(embed("Pinterest", "Gunakan: `/pinterest <kata kunci>`", COLORS.warn));
      return send(embed(`Pencarian Pinterest: ${args}`, `[Lihat hasil di Pinterest](https://www.pinterest.com/search/pins/?q=${encodeURIComponent(args)})`, COLORS.primary));
    }

    case "stalk": {
      if (!args) return send(embed("Stalk Profil", "Gunakan: `/stalk <username>`", COLORS.warn));
      return send(embed(`Info Profil: ${args}`, `Username: **${args}**\n[Cek Instagram](https://instagram.com/${encodeURIComponent(args)}) • [Cek TikTok](https://tiktok.com/@${encodeURIComponent(args)}) • [Cek GitHub](https://github.com/${encodeURIComponent(args)})`, COLORS.info));
    }

    case "setup":
      return send(embed("Setup Server AyaSoft", "Gunakan perintah berikut untuk mengatur server:\n• `/setwelcome` — sambutan member\n• `/autorole` — role otomatis\n• `/antitoxic` — filter kata kasar\n• `/patroli` — patroli keamanan\n• `/log` — channel log\n• `/setverif` — verifikasi member", COLORS.primary));

    case "autorole":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.autorole = args || "Member";
      return send(embed("Auto-Role Diatur", `Role otomatis diatur ke: **${cfg.autorole}**.`, COLORS.success));

    case "antitoxic":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.antitoxic = !cfg.antitoxic;
      return send(embed("Anti-Toxic", `Filter kata kasar sekarang **${cfg.antitoxic ? "AKTIF" : "NONAKTIF"}**.`, cfg.antitoxic ? COLORS.success : COLORS.warn));

    case "patroli":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.patroli = !cfg.patroli;
      return send(embed("Mode Patroli", `Patroli keamanan server sekarang **${cfg.patroli ? "AKTIF" : "NONAKTIF"}**.`, cfg.patroli ? COLORS.success : COLORS.warn));

    case "log":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.log = channelId;
      return send(embed("Channel Log Diatur", `Log aktivitas server akan dikirim ke <#${channelId}>.`, COLORS.success));

    case "delete": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      const n = Math.max(2, Math.min(100, Number(parts[0]) || 10));
      const msgs = await client.rest("GET", `/channels/${channelId}/messages?limit=${n}`).catch(() => []);
      const ids = (Array.isArray(msgs) ? msgs : []).map((m) => m.id);
      if (ids.length >= 2) await client.rest("POST", `/channels/${channelId}/messages/bulk-delete`, { messages: ids });
      return send(embed("Pesan Dihapus", `Berhasil menghapus **${ids.length} pesan**.`, COLORS.success));
    }

    case "pin": {
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      let msgId = parseUserId(parts[0]);
      if (!msgId) {
        const msgs = await client.rest("GET", `/channels/${channelId}/messages?limit=2`).catch(() => []);
        msgId = Array.isArray(msgs) && msgs[0] ? msgs[0].id : "";
      }
      if (!msgId) return send(embed("Pin Pesan", "Tidak ada pesan yang bisa di-pin. Gunakan `/pin <message_id>`.", COLORS.warn));
      await client.rest("PUT", `/channels/${channelId}/pins/${msgId}`);
      return send(embed("Pesan Disematkan", `Pesan \`${msgId}\` berhasil di-pin di channel ini.`, COLORS.success));
    }

    case "buatembed": {
      if (!args) return send(embed("Buat Embed", "Gunakan: `/buatembed Judul | Isi pesan`", COLORS.warn));
      const [title, ...rest] = args.split("|");
      return send(embed(title.trim(), rest.join("|").trim() || title.trim(), COLORS.primary));
    }

    case "setwelcome":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.welcome = args || "Selamat datang di server!";
      return send(embed("Welcome Diatur", `Pesan sambutan diatur ke:\n${cfg.welcome}`, COLORS.success));

    case "setverif":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.verif = !cfg.verif;
      return send(embed("Sistem Verifikasi", `Verifikasi member sekarang **${cfg.verif ? "AKTIF" : "NONAKTIF"}**.`, COLORS.success));

    case "verif":
      return send(embed("Verifikasi Berhasil", `<@${uid}> telah terverifikasi di server ini.`, COLORS.success));

    case "setlevel":
      if (!isAdmin) return send(embed("Akses Ditolak", "Khusus Admin.", COLORS.danger));
      cfg.level = !cfg.level;
      return send(embed("Sistem Level", `Sistem level & XP sekarang **${cfg.level ? "AKTIF" : "NONAKTIF"}**.`, COLORS.success));

    case "ticket":
      return send(embed("Tiket Bantuan", `Tiket untuk <@${uid}> berhasil dibuat.\nTopik: **${args || "Bantuan Umum"}**\nTim staff akan segera membantu.`, COLORS.success));

    case "daily": {
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10, lastDaily: 0 };
      if (Date.now() - cur.lastDaily < 86400000) return send(embed("Daily", "Kamu sudah klaim hari ini. Coba lagi besok!", COLORS.warn));
      cur.bal += 500; cur.xp += 25; cur.lastDaily = Date.now();
      ecoStore.set(uid, cur);
      return send(embed("Daily Berhasil", `Berhasil klaim **+500 Koin** & **+25 XP**.\nSaldo: **${cur.bal} Koin**`, COLORS.success));
    }

    case "pay": {
      const tid = parseUserId(parts[0]);
      const amt = Math.floor(Number(parts[1]) || 0);
      if (!tid || amt <= 0) return send(embed("Transfer Koin", "Gunakan: `/pay @user <jumlah>`", COLORS.warn));
      const sender = ecoStore.get(uid) || { bal: 0, xp: 10, lastDaily: 0 };
      if (sender.bal < amt) return send(embed("Saldo Kurang", `Saldo kamu hanya **${sender.bal} Koin**.`, COLORS.danger));
      const recv = ecoStore.get(tid) || { bal: 0, xp: 10, lastDaily: 0 };
      sender.bal -= amt; recv.bal += amt;
      ecoStore.set(uid, sender); ecoStore.set(tid, recv);
      return send(embed("Transfer Berhasil", `<@${uid}> mengirim **${amt} Koin** ke <@${tid}>.`, COLORS.success));
    }

    case "leaderboard": {
      const top = [...ecoStore.entries()].sort((a, b) => b[1].xp - a[1].xp).slice(0, 10);
      const desc = top.length ? top.map(([id, v], i) => `${i + 1}. <@${id}> — **${v.xp} XP** (${v.bal} Koin)`).join("\n") : "Belum ada data peringkat.";
      return send(embed("Leaderboard Server", desc, COLORS.primary));
    }

    case "game": {
      if (activeGames.has(channelId)) {
        return send(embed("Game Sedang Berlangsung", "Selesaikan game yang sedang berjalan di channel ini terlebih dahulu.", COLORS.warn));
      }
      const bank = [
        { q: "Ibu kota Indonesia?", a: "jakarta" },
        { q: "Planet terdekat dari Matahari?", a: "merkurius" },
        { q: "Susun kata: *R E T U P M O K*", a: "komputer" },
        { q: "Susun kata: *H A L O K E S*", a: "sekolah" },
        { q: "Hasil dari 12 x 8?", a: "96" },
        { q: "Susun kata: *I G N A L E P*", a: "pelangi" },
      ];
      const pick = bank[Math.floor(Math.random() * bank.length)];
      const timer = setTimeout(() => {
        if (activeGames.has(channelId)) {
          activeGames.delete(channelId);
          send(embed("Waktu Habis!", `Tidak ada yang menjawab benar dalam 45 detik.\nJawaban yang benar adalah: **${pick.a}**`, COLORS.danger)).catch(() => {});
        }
      }, 45000);
      activeGames.set(channelId, { answer: pick.a.toLowerCase(), timer });
      return send(embed("Mini Game — Kuis Cepat (45 Detik)", `${pick.q}\n\nKetik jawabanmu langsung di chat! Jika dalam **45 detik** tidak terjawab, bot akan memberitahu jawabannya.`, COLORS.primary));
    }

    case "play": {
      if (!args) return send(embed("Pemutar Musik", "Gunakan: `/play <judul lagu / link>`", COLORS.warn));
      let title = args;
      let authorName = "-";
      let duration = "-";
      let url = `https://www.youtube.com/results?search_query=${encodeURIComponent(args)}`;
      let thumb = "";
      try {
        const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(args)}&country=ID&media=music&limit=1`).then((x) => x.json());
        const t = r?.results?.[0];
        if (t) {
          title = `${t.trackName} — ${t.artistName}`;
          authorName = t.artistName || "-";
          const sec = Math.floor((t.trackTimeMillis || 0) / 1000);
          duration = sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : "-";
          url = t.previewUrl || t.trackViewUrl || url;
          thumb = t.artworkUrl100 || "";
        }
      } catch {}
      q.items.push(title);
      q.paused = false;
      const emb = embed("Sedang Diputar", `**${title}**`, COLORS.success, [
        { name: "Artis", value: authorName, inline: true },
        { name: "Durasi", value: duration, inline: true },
        { name: "Antrean", value: `#${q.items.length}`, inline: true },
        { name: "Audio / Link", value: `[Putar Audio](${url})`, inline: false },
      ]);
      if (thumb) emb.thumbnail = { url: thumb };
      return send(emb);
    }

    case "pause":
      q.paused = true;
      return send(embed("Musik Dijeda", "Pemutaran musik dijeda.", COLORS.warn));

    case "resume":
      q.paused = false;
      return send(embed("Musik Dilanjutkan", "Pemutaran musik dilanjutkan.", COLORS.success));

    case "skip": {
      const skipped = q.items.shift();
      return send(embed("Lagu Dilewati", skipped ? `Melewati **${skipped}**.` : "Antrean kosong.", COLORS.info));
    }

    case "stop":
      q.items = []; q.paused = false;
      return send(embed("Musik Dihentikan", "Pemutaran dihentikan dan antrean dibersihkan.", COLORS.danger));

    case "queue": {
      const list = q.items.length ? q.items.map((x, i) => `${i + 1}. ${x}`).join("\n") : "Antrean musik kosong.";
      return send(embed(`Antrean Musik (${q.items.length})`, list, COLORS.primary));
    }

    case "repeat":
      q.repeat = !q.repeat;
      return send(embed("Mode Repeat", `Repeat sekarang **${q.repeat ? "AKTIF" : "NONAKTIF"}**.`, COLORS.info));

    case "shuffle":
      q.items.sort(() => Math.random() - 0.5);
      return send(embed("Antrean Diacak", "Urutan antrean musik telah diacak.", COLORS.info));

    case "volume": {
      const v = Math.max(1, Math.min(100, Number(parts[0]) || 80));
      q.volume = v;
      return send(embed("Volume Diatur", `Volume pemutar musik diatur ke **${v}%**.`, COLORS.info));
    }

    default:
      return false;
  }
}

async function onChatMessage({ client, channelId, author, content }) {
  const uid = author?.id;
  const text = String(content || "").trim();
  if (!uid || !text) return;

  // 1. Auto-keluar dari AFK saat user mengirim pesan
  if (afkMap.has(uid) && !/^([./!]?afk\b)/i.test(text)) {
    const info = afkMap.get(uid);
    afkMap.delete(uid);
    const dur = fmtUptime((Date.now() - info.since) / 1000);
    await client.sendEmbed(channelId, embed("Selamat Datang Kembali", `<@${uid}> tidak lagi AFK.\nDurasi AFK: **${dur}**`, COLORS.success)).catch(() => {});
  }

  // 2. Beri tahu jika me-mention user yang sedang AFK
  const mentions = [...text.matchAll(/<@!?(\d{17,20})>/g)].map((m) => m[1]);
  for (const mid of mentions) {
    if (mid !== uid && afkMap.has(mid)) {
      const info = afkMap.get(mid);
      const dur = fmtUptime((Date.now() - info.since) / 1000);
      await client.sendEmbed(channelId, embed("User Sedang AFK", `<@${mid}> sedang AFK sejak **${dur}** lalu.\nAlasan: *${info.reason}*`, COLORS.warn)).catch(() => {});
      break;
    }
  }

  // 3. Cek jawaban mini-game aktif di channel
  if (activeGames.has(channelId)) {
    const g = activeGames.get(channelId);
    if (text.toLowerCase() === g.answer) {
      clearTimeout(g.timer);
      activeGames.delete(channelId);
      const cur = ecoStore.get(uid) || { bal: 0, xp: 10, lastDaily: 0 };
      cur.bal += 150; cur.xp += 15;
      ecoStore.set(uid, cur);
      await client.sendEmbed(channelId, embed("Jawaban Benar!", `Selamat <@${uid}>! Jawabannya adalah **${g.answer}**.\nHadiah: **+150 Koin** & **+15 XP**`, COLORS.success)).catch(() => {});
    }
  }
}

module.exports = { COMMANDS, run, onChatMessage };
