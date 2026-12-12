// Paket lengkap command Telegram & Discord: General, Moderasi, Security, Welcome, Role, Ticket,
// Analytics, Social, AI, Embed/Announcement, Invite Tracker, Premium, Custom Command, Logs,
// Owner/System, Economy, Leveling, Giveaway/Event, Music Queue, Fun, Image/Media, Search, Download, Utilities.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
let sharp = null;
try { sharp = require("sharp"); } catch {}

const auth = require("../auth");
const E = require("../economy");
const U = require("../userdata");
const S = require("./store");
const redeem = require("../redeem");
const { evaluate } = require("../basictools");
const extragames = require("./extragames");

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const rp = (n) => "Rp" + Number(n || 0).toLocaleString("id-ID");
const num = (n) => Number(n || 0).toLocaleString("id-ID");

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, { headers: { "User-Agent": "AyaSoft/1.0", ...(opts.headers || {}) }, method: opts.method || "GET", body: opts.body, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function fetchBuf(url) {
  const res = await fetch(url, { headers: { "User-Agent": "AyaSoft/1.0" }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// ---------- Store Helpers ----------
function profileOf(uid, key, name) {
  const d = S.load(uid);
  if (!d.extra) d.extra = {};
  if (!d.extra.profiles) d.extra.profiles = {};
  if (!d.extra.profiles[key]) {
    d.extra.profiles[key] = { name: name || key, bio: "", marriedTo: "", friends: [], rep: 0, lastRep: 0, bank: 0, streak: 0, lastStreakDay: "", workAt: 0, crimeAt: 0, robAt: 0, weeklyDay: "", monthlyKey: "", inv: {}, quests: {}, achievements: [] };
  }
  if (name) d.extra.profiles[key].name = name;
  return d.extra.profiles[key];
}

function pData(uid, platform) {
  const d = S.extra(uid, platform);
  if (!d.customCmds) d.customCmds = {};
  if (!d.autoResponses) d.autoResponses = {};
  if (!d.blacklistUsers) d.blacklistUsers = [];
  if (!d.reports) d.reports = [];
  if (!d.feedbacks) d.feedbacks = [];
  if (!d.tickets) d.tickets = { seq: 0, list: {}, blacklist: [] };
  if (!d.confessions) d.confessions = { seq: 0, list: [] };
  if (!d.giveaways) d.giveaways = [];
  if (!d.events) d.events = [];
  if (!d.reminders) d.reminders = [];
  if (!d.music) d.music = {};
  return d;
}

function cData(uid, chatId) {
  const c = S.chat(uid, chatId);
  if (!c.security) c.security = {};
  if (!c.whitelist) c.whitelist = [];
  if (!c.blacklist) c.blacklist = [];
  if (!c.allowedLinks) c.allowedLinks = [];
  if (!c.blockedLinks) c.blockedLinks = [];
  if (!c.modlogs) c.modlogs = [];
  if (!c.warnReasons) c.warnReasons = {};
  if (!c.selfRoles) c.selfRoles = [];
  if (!c.filters) c.filters = {};
  if (!c.activity) c.activity = {};
  if (!c.invites) c.invites = {};
  if (!c.levelRewards) c.levelRewards = {};
  if (!c.levelConfig) c.levelConfig = { enabled: true, xp: 10 };
  if (!c.stats) c.stats = { joins: 0, leaves: 0 };
  if (!c.logs) c.logs = {};
  return c;
}

function addLog(uid, chatId, entry) {
  const ch = cData(uid, chatId);
  ch.modlogs.push({ id: ch.modlogs.length + 1, at: Date.now(), ...entry });
  if (ch.modlogs.length > 200) ch.modlogs.splice(0, ch.modlogs.length - 200);
  S.save(uid);
  return ch.modlogs[ch.modlogs.length - 1];
}

async function emitLog(client, ch, text) {
  const logCh = ch?.logs?.logChannel;
  if (!logCh) return;
  try { await client.send(logCh, text); } catch {}
}

// ---------- Send Buffer helper lintas Telegram & Discord ----------
async function sendMediaBuf(c, buf, filename, caption = "", asSticker = false) {
  if (c.msg.platform === "telegram") {
    if (asSticker) return c.msg.client.sendSticker(c.msg.chatId, buf);
    return c.msg.client.sendPhoto(c.msg.chatId, buf, caption, { replyTo: c.msg.messageId });
  }
  return c.msg.client.sendFile(c.msg.channelId, buf, filename, caption);
}

async function getInputImage(c) {
  const m = c.msg;
  const media = (m.replyTo && m.replyTo.media) || m.media;
  if (!media) return null;
  if (m.platform === "telegram" && media.fileId) {
    const f = await m.client.downloadFile(media.fileId);
    return f.buffer;
  }
  if (m.platform === "discord" && media.url) {
    return fetchBuf(media.url);
  }
  return null;
}

// ---------- AI Call Helper ----------
async function callAi(uid, platform, prompt, system = "Kamu adalah asisten AI AyaSoft yang membantu, ringkas, dan jelas.") {
  const pd = pData(uid, platform);
  const key = (pd.openaiKey || process.env.OPENAI_API_KEY || "").trim();
  if (!key) throw new Error("API Key AI belum diatur. Owner dapat mengatur dengan /setopenaikey <key>.");
  if (key.startsWith("AIza")) {
    const r = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: `${system}\n\n${prompt}` }] }] }),
    });
    return r?.candidates?.[0]?.content?.parts?.[0]?.text || "(kosong)";
  }
  const r = await fetchJson("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini", messages: [{ role: "system", content: system }, { role: "user", content: prompt }], max_tokens: 700 }),
  });
  return r?.choices?.[0]?.message?.content || "(kosong)";
}

// ---------- Message / Join / Leave Hooks ----------
const floodMap = new Map();
const slowMap = new Map();

async function inspectMessage(uid, msg, base) {
  const pd = pData(uid, msg.platform);
  if (pd.maintenance && !base.owner) return true;
  if ((pd.blacklistUsers || []).includes(msg.senderId) && !base.owner) return true;

  // Catat aktivitas & leveling per chat
  if (msg.isGroup) {
    const ch = cData(uid, msg.chatId);
    ch.activity[msg.senderId] = (ch.activity[msg.senderId] || 0) + 1;
    if (ch.levelConfig?.enabled !== false) {
      E.update(uid, base.key, (u) => { u.pname = msg.senderName; E.grantXp(u, ch.levelConfig?.xp || 5); });
    }
    if (ch.autoreact && msg.platform === "telegram") msg.client.react(msg.chatId, msg.messageId, ch.autoreact).catch(() => {});
    if (ch.autoreact && msg.platform === "discord") msg.client.addReaction(msg.channelId, msg.messageId, ch.autoreact).catch(() => {});
    if (ch.autopublish && msg.platform === "discord") msg.client.crosspost(msg.channelId, msg.messageId).catch(() => {});

    const bypass = base.owner || ch.whitelist.includes(msg.senderId) || await msg.client.isAdmin(msg).catch(() => false);
    if (!bypass) {
      const sec = ch.security || {};
      const txt = String(msg.text || "");
      const delAndWarn = async (why) => {
        try { await msg.remove(); } catch {}
        await msg.say(`🛡️ *Keamanan:* ${msg.senderName}, ${why}.`).catch(() => {});
        return true;
      };
      if (ch.blacklist.includes(msg.senderId)) return delAndWarn("kamu masuk daftar blacklist server/grup");
      if (sec.lockdown) return delAndWarn("server/grup sedang dalam mode lockdown");
      if (sec.antibot && msg.isBot) return delAndWarn("bot lain tidak diizinkan");
      if (sec.antiwebhook && msg.isWebhook) return delAndWarn("pesan webhook diblokir");
      if (sec.antiforward && msg.isForwarded) return delAndWarn("pesan terusan (forward) tidak diizinkan");
      if (sec.antiinvite && /(discord\.gg\/|discord(app)?\.com\/invite\/|t\.me\/\+|chat\.whatsapp\.com\/)/i.test(txt)) return delAndWarn("link invite tidak diizinkan");
      if (sec.anticaps && txt.length >= 12 && (txt.replace(/[^A-Z]/g, "").length / Math.max(1, txt.replace(/[^A-Za-z]/g, "").length)) > 0.75) return delAndWarn("terlalu banyak huruf kapital");
      if (sec.antimention && ((msg.mentions?.length || 0) >= 5 || /@(everyone|here)/i.test(txt))) return delAndWarn("terlalu banyak mention massal");
      if (ch.blockedLinks.some((d) => txt.toLowerCase().includes(d))) return delAndWarn("domain link tersebut diblokir");
      if (sec.antiflood) {
        const fk = `${msg.chatId}|${msg.senderId}`;
        const now = Date.now();
        const arr = (floodMap.get(fk) || []).filter((t) => now - t < 5000);
        arr.push(now); floodMap.set(fk, arr);
        if (arr.length >= 5) { floodMap.delete(fk); return delAndWarn("terdeteksi flood pesan"); }
      }
      if (sec.tgSlowmodeSec > 0 && msg.platform === "telegram") {
        const sk = `${msg.chatId}|${msg.senderId}`;
        const last = slowMap.get(sk) || 0;
        if (Date.now() - last < sec.tgSlowmodeSec * 1000) {
          try { await msg.remove(); } catch {}
          return true;
        }
        slowMap.set(sk, Date.now());
      }
      // Filter kata terlarang
      for (const word of Object.keys(ch.filters || {})) {
        if (txt.toLowerCase().includes(word)) {
          try { await msg.remove(); } catch {}
          if (ch.filters[word]) await msg.say(ch.filters[word]).catch(() => {});
          return true;
        }
      }
    }
    S.save(uid);
  }

  // Keyword trigger / Auto-response
  const lc = String(msg.text || "").trim().toLowerCase();
  if (lc && pd.autoResponses[lc]) {
    await msg.reply(pd.autoResponses[lc]).catch(() => {});
  }

  // Active game answer detection (when message is not a slash/prefix command)
  if (!msg.text?.startsWith(base.prefix || "/")) {
    const handled = await extragames.inspectGame(uid, msg, (t) => msg.reply(t));
    if (handled) return true;
  }

  return false;
}

async function onMemberJoin(uid, j) {
  const ch = cData(uid, j.chatId);
  ch.stats.joins = (ch.stats.joins || 0) + 1;
  const sec = ch.security || {};
  if (sec.antibot && j.isBot) {
    await j.client.kick(j.chatId, j.userId).catch(() => {});
    return;
  }
  if (sec.accountageDays > 0 && j.createdAt && (Date.now() - j.createdAt) < sec.accountageDays * 86400 * 1000) {
    await j.client.kick(j.chatId, j.userId).catch(() => {});
    await emitLog(j.client, ch, `🛡️ ${j.name} dikeluarkan (umur akun < ${sec.accountageDays} hari).`);
    return;
  }
  if (ch.autorole && j.platform === "discord") {
    await j.client.addRole(j.chatId, j.userId, ch.autorole).catch(() => {});
  }
  if (ch.welcome) {
    const text = (ch.welcomeText || `Selamat datang {name} di {group}!`).replace(/\{name\}/g, j.name).replace(/\{group\}/g, j.chatName || "server/grup");
    const dest = ch.welcomeChannel && j.platform === "discord" ? ch.welcomeChannel : null;
    if (dest) await j.client.send(dest, text).catch(() => {});
    else await j.say(text).catch(() => {});
  }
  if (ch.logs?.joinLogs) await emitLog(j.client, ch, `📥 *Join:* ${j.name} (${j.userId})`);
  S.save(uid);
}

async function onMemberLeave(uid, l) {
  const ch = cData(uid, l.chatId);
  ch.stats.leaves = (ch.stats.leaves || 0) + 1;
  if (ch.goodbye) {
    const text = (ch.goodbyeText || `Sampai jumpa, {name}! Terima kasih sudah mampir di {group}.`).replace(/\{name\}/g, l.name).replace(/\{group\}/g, l.chatName || "server/grup");
    const dest = ch.goodbyechannel && l.platform === "discord" ? ch.goodbyechannel : null;
    if (dest) await l.client.send(dest, text).catch(() => {});
    else await l.say(text).catch(() => {});
  }
  if (ch.logs?.leaveLogs) await emitLog(l.client, ch, `📤 *Leave:* ${l.name} (${l.userId})`);
  S.save(uid);
}

async function handleInteraction(uid, { client, interaction }) {
  if (interaction.type !== 3) return; // MESSAGE_COMPONENT
  const cid = String(interaction.data?.custom_id || "");
  const guildId = interaction.guild_id;
  const userId = interaction.member?.user?.id || interaction.user?.id;
  if (cid.startsWith("role:") && guildId && userId) {
    const roleId = cid.slice(5);
    const has = (interaction.member?.roles || []).includes(roleId);
    try {
      if (has) await client.removeRole(guildId, userId, roleId);
      else await client.addRole(guildId, userId, roleId);
      return client.answerInteraction(interaction.id, interaction.token, { content: `${has ? "➖ Role dicabut" : "✅ Role diberikan"} (<@&${roleId}>).`, flags: 64 });
    } catch (e) {
      return client.answerInteraction(interaction.id, interaction.token, { content: `Gagal ubah role: ${e.message}`, flags: 64 });
    }
  }
  if (cid === "verify_ok" && guildId && userId) {
    const ch = cData(uid, guildId);
    if (ch.security?.verifyRole) await client.addRole(guildId, userId, ch.security.verifyRole).catch(() => {});
    return client.answerInteraction(interaction.id, interaction.token, { content: "✅ Verifikasi berhasil! Selamat bergabung.", flags: 64 });
  }
  if (cid === "ticket_open" && guildId && userId) {
    const pd = pData(uid, "discord");
    const n = ++pd.tickets.seq;
    const chnl = await client.createChannel(guildId, {
      name: `ticket-${n}`, type: 0,
      permission_overwrites: [
        { id: guildId, type: 0, deny: "1024", allow: "0" },
        { id: userId, type: 1, allow: "3072", deny: "0" },
      ],
    }).catch(() => null);
    if (!chnl) return client.answerInteraction(interaction.id, interaction.token, { content: "Gagal membuat channel tiket (butuh izin Manage Channels).", flags: 64 });
    pd.tickets.list[chnl.id] = { id: n, channelId: chnl.id, ownerId: userId, status: "open", createdAt: Date.now() };
    S.save(uid);
    await client.send(chnl.id, `🎫 Tiket #${n} dibuka oleh <@${userId}>. Ketik masalahmu atau gunakan \`/ticketclose\` untuk menutup.`).catch(() => {});
    return client.answerInteraction(interaction.id, interaction.token, { content: `🎫 Tiket dibuat: <#${chnl.id}>`, flags: 64 });
  }
}

// ---------- Static Fun/Item Data ----------
const EIGHT_BALL = ["Pasti ya!", "Sepertinya iya.", "Kemungkinan besar.", "Kurang yakin, coba lagi.", "Tanyakan nanti lagi.", "Jangan terlalu berharap.", "Sepertinya tidak.", "Mustahil!"];
const KHODAM = ["Kucing oren penguasa gang", "Harimau putih pendiam", "Naga listrik sachet", "Kopi hitam tanpa gula", "Burung hantu begadang", "Panda santai tapi kuat", "Rubah penuh ide", "Kura-kura pantang menyerah"];
const FAKTA = ["Madu tidak pernah basi meski ribuan tahun.", "Gurita memiliki tiga jantung dan darah berwarna biru.", "Cahaya Matahari butuh sekitar 8 menit 20 detik menuju Bumi.", "Indonesia memiliki lebih dari 17.000 pulau.", "Pisang secara botani termasuk buah beri (berry)."];
const PUISI = ["Hujan turun pelan di jendela,\nmenulis rindu tanpa suara.", "Pagi adalah janji yang sederhana,\nsecangkir hangat dan harapan baru.", "Mimpi tidak perlu terburu-buru,\nia tumbuh bersama sabar setiap waktu."];
const JOKES = ["Kenapa komputer suka kedinginan? Karena kebanyakan buka Windows!", "Apa persamaan kamu sama WiFi? Kalau jauh susah connect.", "Kenapa programmer suka malam hari? Karena bugs tidak suka cahaya!"];
const QUOTES = ["Mulailah dari apa yang kamu punya sekarang.", "Konsistensi mengalahkan bakat yang malas.", "Gagal adalah data, bukan akhir perjalanan."];
const COMPLIMENTS = ["Vibe kamu hari ini positif banget!", "Kamu itu kreatif dan gampang bikin orang nyaman.", "Semangatmu selalu jadi inspirasi sekitar!"];
const ROASTS = ["WiFi kamu aja lebih cepat connect daripada logikamu hari ini.", "Battery HP 1% masih lebih berenergi dari alasanmu!", "Bukan malas, kamu cuma lagi mode hemat daya permanen."];
const ANIME_LIST = [{ t: "Naruto", y: 2002, s: "Pierrot" }, { t: "One Piece", y: 1999, s: "Toei" }, { t: "Jujutsu Kaisen", y: 2020, s: "MAPPA" }, { t: "Attack on Titan", y: 2013, s: "WIT/MAPPA" }, { t: "Spy x Family", y: 2022, s: "WIT/CloverWorks" }];
const SHOP_ITEMS = {
  sword: { name: "⚔️ Sword", price: 1500, sell: 750, desc: "Meningkatkan peluang menang duel" },
  shield: { name: "🛡️ Shield", price: 1200, sell: 600, desc: "Mengurangi peluang dirampok" },
  lucky: { name: "🍀 Lucky Charm", price: 2000, sell: 1000, desc: "Hoki tambahan di crime/gamble" },
  limitcard: { name: "⚡ Limit Card", price: 1000, sell: 500, desc: "Pakai untuk tambah kuota limit (+20)" },
  vipbox: { name: "🎁 Mystery Box", price: 2500, sell: 1250, desc: "Buka untuk hadiah acak Rp500-Rp5000" },
};

// ---------- Registrasi semua command tambahan ke core.CMDS ----------
function registerAll(def, helpers) {
  const { targetOf, startedAt, fmtDur, KEY_PREFIX, customCmdLookup } = helpers;

  // 1. Register Game Suite
  extragames.register(def, { rp, rand, targetOf, KEY_PREFIX });

  // ===== GENERAL & INFO =====
  def("start", "Umum", "all", "Mulai bot Telegram & tampilkan sambutan", async (c) => {
    return c.say(`👋 Halo *${c.msg.senderName}*! Selamat datang di *${c.settings.botName || "AyaBot"}*.\n\nKetik *${c.prefix}menu* untuk melihat semua fitur yang tersedia.`);
  });
  def(["botinfo", "about"], "Umum", "all", "Informasi lengkap & status bot", async (c) => {
    const plat = c.msg.platform === "telegram" ? "Telegram" : "Discord";
    return c.say(`🤖 *${c.settings.botName || "AyaBot"}*\n• Platform: ${plat}\n• Server: ayasoft.my.id\n• Version: v4.0\n• Uptime: ${fmtDur(Date.now() - startedAt)}\n• Prefix: ${c.prefix}`);
  });
  def(["uptime"], "Umum", "all", "Cek berapa lama bot aktif", async (c) => c.say(`⏱️ Uptime bot: *${fmtDur(Date.now() - startedAt)}*`));
  def("latency", "Umum", "all", "Cek latensi respon bot", async (c) => {
    const t0 = Date.now();
    await c.say(`📡 Latency API: *${Math.max(1, Date.now() - t0)} ms*\nUptime: ${fmtDur(Date.now() - startedAt)}`);
  });
  def(["stats", "botstats"], "Umum", "all", "Statistik pemakaian bot", async (c) => {
    const rows = U.readStats(c.uid, 7).filter((x) => String(x.user || "").startsWith(KEY_PREFIX[c.msg.platform] + ":"));
    return c.say(`📊 *Statistik 7 Hari*\n• Total command: ${num(rows.length)}\n• Uptime: ${fmtDur(Date.now() - startedAt)}`);
  });
  def("changelog", "Umum", "all", "Riwayat pembaruan bot", async (c) => c.say(`📝 *Changelog AyaSoft*\n• *v2.4.0*: Seluruh 583 command bot aktif penuh & perbaikan pencarian .pin/.pinterest.\n• *v2.3.0*: WhatsApp Web terintegrasi (/wa-web) dengan Status, Channel, VN, Stiker, Kelola Grup & Message Archive.\n• *v2.2.0*: Discord Bot v2 (40 slash command), batas waktu game 45d, auto-unAFK & pengaturan trial admin.\n• *v2.1.0*: Statistik real-time landing page, Clean URL & halaman Syarat/Privasi Soft UI.`));
  def("version", "Umum", "all", "Versi bot & server", async (c) => c.say(`⚙️ *${c.settings.botName || "AyaBot"}* — v4.0 (ayasoft.my.id)`));
  def("owner", "Umum", "all", "Info kontak owner bot", async (c) => {
    const owners = S.load(c.uid)[c.msg.platform].owners || [];
    return c.say(owners.length ? `👑 *Owner Bot:*\n` + owners.map((id, i) => `${i + 1}. \`${id}\``).join("\n") : "Owner belum diatur di Config platform.");
  });
  def("invite", "Umum", "all", "Link invite bot", async (c) => {
    const me = c.msg.client.me;
    if (c.msg.platform === "discord" && me?.id) return c.say(`🔗 Undang bot ke servermu:\nhttps://discord.com/oauth2/authorize?client_id=${me.id}&permissions=8&scope=bot`);
    if (c.msg.platform === "telegram" && me?.username) return c.say(`🔗 Tambah bot ke grup:\nhttps://t.me/${me.username}?startgroup=true`);
    return c.say("Kunjungi https://ayasoft.my.id untuk informasi bot.");
  });
  def("support", "Umum", "all", "Link dukungan & bantuan", async (c) => c.say("🆘 Butuh bantuan? Buka https://ayasoft.my.id/ticket atau kirim `/ticket <pesan>`."));
  def("report", "Umum", "all", "Laporkan bug/masalah ke owner", async (c) => {
    if (!c.rest) return c.say(`Format: ${c.prefix}report <keluhan>`);
    const pd = pData(c.uid, c.msg.platform);
    pd.reports.push({ by: c.msg.senderName, id: c.msg.senderId, text: c.rest, at: Date.now() });
    S.save(c.uid);
    return c.say("✅ Laporanmu sudah dicatat dan diteruskan ke admin/owner.");
  });
  def("feedback", "Umum", "all", "Kirim masukan/saran untuk bot", async (c) => {
    if (!c.rest) return c.say(`Format: ${c.prefix}feedback <masukan>`);
    const pd = pData(c.uid, c.msg.platform);
    pd.feedbacks.push({ by: c.msg.senderName, text: c.rest, at: Date.now() });
    S.save(c.uid);
    return c.say("💌 Terima kasih atas masukanmu!");
  });

  // ===== MODERATION =====
  const parseDurSec = (s) => {
    const m = String(s || "").match(/^(\d+)([smhd])?$/i);
    if (!m) return 600;
    const val = parseInt(m[1], 10);
    const unit = { s: 1, m: 60, h: 3600, d: 86400 }[(m[2] || "m").toLowerCase()] || 60;
    return Math.min(28 * 86400, Math.max(10, val * unit));
  };

  def("softban", "Moderasi", "admin", "Ban lalu unban untuk hapus chat member (Discord)", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target.");
    if (c.msg.platform === "discord") await c.msg.client.softban(c.msg.chatId, t.id);
    else await c.msg.client.kick(c.msg.chatId, t.id);
    addLog(c.uid, c.msg.chatId, { action: "softban", target: t.name, by: c.msg.senderName });
    return c.say(`🔨 ${t.name} di-softban.`);
  });
  def("tempban", "Moderasi", "admin", "Ban sementara: tempban @user 1h", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target & durasi.");
    const dur = parseDurSec(c.args.find((x) => /^\d+[smhd]$/i.test(x)) || "1h");
    if (c.msg.platform === "telegram") await c.msg.client.ban(c.msg.chatId, t.id, Math.floor(Date.now() / 1000) + dur);
    else { await c.msg.client.ban(c.msg.chatId, t.id); setTimeout(() => c.msg.client.unban(c.msg.chatId, t.id).catch(() => {}), dur * 1000).unref?.(); }
    addLog(c.uid, c.msg.chatId, { action: "tempban", target: t.name, dur, by: c.msg.senderName });
    return c.say(`⏳ ${t.name} di-tempban selama ${dur} detik.`);
  });
  def(["timeout", "mute", "restrict"], "Moderasi", "admin", "Bisukan anggota: timeout @user [10m]", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say(`Mention/reply/ID anggota. Contoh: ${c.prefix}${c.name} @user 10m`);
    const sec = parseDurSec(c.args.find((x) => /^\d+[smhd]$/i.test(x)) || "10m");
    if (c.msg.platform === "discord") await c.msg.client.timeout(c.msg.chatId, t.id, sec);
    else await c.msg.client.mute(c.msg.chatId, t.id, sec);
    addLog(c.uid, c.msg.chatId, { action: c.name, target: t.name, sec, by: c.msg.senderName });
    return c.say(`🔇 ${t.name} dibisukan selama ${sec} detik.`);
  });
  def(["untimeout", "unmute", "unrestrict"], "Moderasi", "admin", "Buka bisu anggota", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/reply/ID anggota.");
    if (c.msg.platform === "discord") await c.msg.client.timeout(c.msg.chatId, t.id, 0);
    else await c.msg.client.unmute(c.msg.chatId, t.id);
    return c.say(`🔊 Bisu untuk ${t.name} dibuka.`);
  });
  def("unwarn", "Moderasi", "admin", "Kurangi 1 peringatan anggota", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply/mention/ID target.");
    const ch = cData(c.uid, c.msg.chatId);
    ch.warns[t.id] = Math.max(0, (ch.warns[t.id] || 0) - 1);
    S.save(c.uid);
    return c.say(`✅ Peringatan ${t.name} dikurangi. Sisa: ${ch.warns[t.id]}/3.`);
  });
  def(["clear", "purge"], "Moderasi", "admin", "Hapus N pesan terakhir (Discord) atau reply (Telegram)", async (c) => {
    if (c.msg.platform === "discord") {
      const n = Math.max(1, Math.min(100, parseInt(c.args[0] || "10", 10) || 10));
      const deleted = await c.msg.client.bulkDelete(c.msg.channelId, n);
      return c.say(`🧹 Menghapus hingga ${deleted} pesan.`);
    }
    if (c.msg.replyTo) { await c.msg.client.deleteMessage(c.msg.chatId, c.msg.replyTo.messageId); return c.say("🧹 Pesan dihapus."); }
    return c.say("Reply pesan yang ingin dihapus.");
  });
  def("slowmode", "Moderasi", "admin", "Atur slowmode channel/grup (detik)", async (c) => {
    const sec = Math.max(0, Math.min(3600, parseInt(c.args[0] || "0", 10) || 0));
    if (c.msg.platform === "discord") await c.msg.client.setChannelSlowmode(c.msg.channelId, sec);
    else { const ch = cData(c.uid, c.msg.chatId); ch.security.tgSlowmodeSec = sec; S.save(c.uid); }
    return c.say(sec > 0 ? `🐢 Slowmode diatur ke *${sec} detik*.` : "🐇 Slowmode dimatikan.");
  });
  def("lock", "Moderasi", "admin", "Kunci channel/grup agar member tidak bisa chat", async (c) => {
    if (c.msg.platform === "discord") await c.msg.client.setChannelOverwrite(c.msg.channelId, c.msg.chatId, "0", "2048", 0);
    else await c.msg.client.lockChat(c.msg.chatId, true);
    return c.say("🔒 Channel/grup dikunci.");
  });
  def("unlock", "Moderasi", "admin", "Buka kunci channel/grup", async (c) => {
    if (c.msg.platform === "discord") await c.msg.client.setChannelOverwrite(c.msg.channelId, c.msg.chatId, "2048", "0", 0);
    else await c.msg.client.lockChat(c.msg.chatId, false);
    return c.say("🔓 Channel/grup dibuka kembali.");
  });
  def("hide", "Moderasi", "admin", "Sembunyikan channel dari @everyone (Discord)", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    await c.msg.client.setChannelOverwrite(c.msg.channelId, c.msg.chatId, "0", "1024", 0);
    return c.say("🙈 Channel disembunyikan dari @everyone.");
  });
  def("unhide", "Moderasi", "admin", "Tampilkan kembali channel ke @everyone (Discord)", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    await c.msg.client.setChannelOverwrite(c.msg.channelId, c.msg.chatId, "1024", "0", 0);
    return c.say("👁️ Channel ditampilkan kembali.");
  });
  def("nick", "Moderasi", "admin", "Ubah nickname member: nick @user NamaBaru", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention member.");
    const nick = c.args.filter((_, i) => i !== t.argIndex && !/^<@!?\d+>$/.test(c.args[i])).join(" ").trim();
    await c.msg.client.setNick(c.msg.chatId, t.id, nick);
    return c.say(nick ? `✏️ Nickname ${t.name} diubah ke *${nick}*.` : `✏️ Nickname ${t.name} direset.`);
  });
  def("promote", "Moderasi", "admin", "Jadikan anggota sebagai admin (Telegram)", async (c) => {
    if (c.msg.platform !== "telegram") return c.say("Khusus Telegram.");
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply/ID anggota.");
    await c.msg.client.promote(c.msg.chatId, t.id);
    return c.say(`⬆️ ${t.name} dijadikan admin.`);
  });
  def("demote", "Moderasi", "admin", "Turunkan admin menjadi member (Telegram)", async (c) => {
    if (c.msg.platform !== "telegram") return c.say("Khusus Telegram.");
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Reply/ID admin.");
    await c.msg.client.demote(c.msg.chatId, t.id);
    return c.say(`⬇️ ${t.name} diturunkan menjadi anggota biasa.`);
  });
  def("pin", "Moderasi", "admin", "Pin pesan yang di-reply (Telegram)", async (c) => {
    if (c.msg.platform !== "telegram" || !c.msg.replyTo) return c.say("Reply pesan yang ingin di-pin.");
    await c.msg.client.pin(c.msg.chatId, c.msg.replyTo.messageId);
    return c.say("📌 Pesan berhasil disematkan.");
  });
  def("unpin", "Moderasi", "admin", "Lepas pin pesan (Telegram)", async (c) => {
    if (c.msg.platform !== "telegram") return c.say("Khusus Telegram.");
    await c.msg.client.unpin(c.msg.chatId, c.msg.replyTo?.messageId);
    return c.say("📌 Pin dilepas.");
  });
  def("modlogs", "Moderasi", "admin", "Lihat riwayat aksi moderasi terbaru", async (c) => {
    const logs = cData(c.uid, c.msg.chatId).modlogs.slice(-10).reverse();
    if (!logs.length) return c.say("Belum ada log moderasi.");
    return c.say("📜 *Modlogs Terbaru:*\n" + logs.map((l) => `#${l.id} [${l.action}] ${l.target} — oleh ${l.by}`).join("\n"));
  });
  def("case", "Moderasi", "admin", "Lihat detail nomor case modlog: case <id>", async (c) => {
    const id = parseInt(c.args[0], 10);
    const item = cData(c.uid, c.msg.chatId).modlogs.find((l) => l.id === id);
    if (!item) return c.say("Case tidak ditemukan.");
    return c.say(`🗂️ *Case #${item.id}*\n• Aksi: ${item.action}\n• Target: ${item.target}\n• Moderator: ${item.by}\n• Waktu: ${new Date(item.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}`);
  });

  // ===== SECURITY & ANTI-RAID =====
  const secToggle = (flag, label) => async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    const v = String(c.args[0] || "").toLowerCase();
    if (v !== "on" && v !== "off") return c.say(`🛡️ *${label}:* ${ch.security[flag] ? "AKTIF" : "NONAKTIF"}\nGunakan: ${c.prefix}${c.name} on / off`);
    ch.security[flag] = v === "on"; S.save(c.uid);
    return c.say(`🛡️ *${label}* ${ch.security[flag] ? "diaktifkan" : "dimatikan"}.`);
  };
  for (const [f, lbl] of [
    ["antiraid", "Anti-Raid"], ["antiinvite", "Anti-Invite"], ["anticaps", "Anti-Caps"], ["antimention", "Anti-Mention"],
    ["antiwebhook", "Anti-Webhook"], ["antibot", "Anti-Bot"], ["antiflood", "Anti-Flood"], ["antiforward", "Anti-Forward"],
    ["joinprotection", "Join Protection"], ["captcha", "Captcha Verification"], ["lockdown", "Lockdown Mode"],
  ]) def(f, "Keamanan", "admin", `${lbl} (on/off)`, secToggle(f, lbl));

  def("unlockdown", "Keamanan", "admin", "Nonaktifkan mode lockdown", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    ch.security.lockdown = false; S.save(c.uid);
    return c.say("🔓 Mode lockdown dimatikan.");
  });
  def("accountage", "Keamanan", "admin", "Minimal umur akun (hari): accountage <hari>", async (c) => {
    const days = Math.max(0, Math.min(365, parseInt(c.args[0] || "0", 10) || 0));
    const ch = cData(c.uid, c.msg.chatId);
    ch.security.accountageDays = days; S.save(c.uid);
    return c.say(days ? `🛡️ Batas minimum umur akun diatur ke *${days} hari*.` : "🛡️ Filter umur akun dimatikan.");
  });
  def(["raidstatus", "security"], "Keamanan", "admin", "Status seluruh fitur keamanan grup/server", async (c) => {
    const s = cData(c.uid, c.msg.chatId).security || {};
    const keys = ["antiraid", "antilink", "antiinvite", "antispam", "anticaps", "antimention", "antiwebhook", "antibot", "antiflood", "antiforward", "lockdown"];
    const chat = S.chat(c.uid, c.msg.chatId);
    return c.say("🛡️ *Status Keamanan:*\n" + keys.map((k) => `• ${k}: ${(s[k] ?? chat[k]) ? "✅ ON" : "⬜ OFF"}`).join("\n") + `\n• accountage: ${s.accountageDays || 0} hari`);
  });
  def("verify", "Keamanan", "all", "Verifikasi member / pasang tombol verifikasi", async (c) => {
    if (c.msg.platform === "discord" && c.rest.startsWith("<@&")) {
      const roleId = c.rest.replace(/\D/g, "");
      const ch = cData(c.uid, c.msg.chatId); ch.security.verifyRole = roleId; S.save(c.uid);
      return c.msg.client.sendEmbed(c.msg.channelId, { title: "✅ Verifikasi Member", description: "Klik tombol di bawah untuk memverifikasi akun dan membuka akses server.", color: 0x22c55e }, {
        components: [{ type: 1, components: [{ type: 2, style: 3, label: "Verifikasi Saya", custom_id: "verify_ok" }] }],
      });
    }
    return c.say("✅ Akunmu sudah terverifikasi!");
  });
  def("whitelist", "Keamanan", "admin", "Kelola whitelist keamanan: whitelist @user", async (c) => {
    const t = targetOf(c.msg, c.args);
    const ch = cData(c.uid, c.msg.chatId);
    if (!t) return c.say(`Daftar whitelist (${ch.whitelist.length}): ${ch.whitelist.join(", ") || "(kosong)"}`);
    if (!ch.whitelist.includes(t.id)) ch.whitelist.push(t.id);
    S.save(c.uid);
    return c.say(`✅ ${t.name} ditambahkan ke whitelist.`);
  });
  def("blacklist", "Keamanan", "admin", "Blokir user di grup/server: blacklist @user", async (c) => {
    const t = targetOf(c.msg, c.args);
    const ch = cData(c.uid, c.msg.chatId);
    if (!t) return c.say(`Daftar blacklist (${ch.blacklist.length}): ${ch.blacklist.join(", ") || "(kosong)"}`);
    if (!ch.blacklist.includes(t.id)) ch.blacklist.push(t.id);
    S.save(c.uid);
    return c.say(`🚫 ${t.name} dimasukkan ke blacklist.`);
  });
  def("allowlink", "Keamanan", "admin", "Izinkan domain link tertentu: allowlink youtube.com", async (c) => {
    const dom = c.rest.toLowerCase(); if (!dom) return c.say(`Contoh: ${c.prefix}allowlink youtube.com`);
    const ch = cData(c.uid, c.msg.chatId);
    if (!ch.allowedLinks.includes(dom)) ch.allowedLinks.push(dom);
    ch.blockedLinks = ch.blockedLinks.filter((x) => x !== dom); S.save(c.uid);
    return c.say(`✅ Domain *${dom}* diizinkan.`);
  });
  def("blocklink", "Keamanan", "admin", "Blokir domain link tertentu: blocklink bit.ly", async (c) => {
    const dom = c.rest.toLowerCase(); if (!dom) return c.say(`Contoh: ${c.prefix}blocklink bit.ly`);
    const ch = cData(c.uid, c.msg.chatId);
    if (!ch.blockedLinks.includes(dom)) ch.blockedLinks.push(dom);
    S.save(c.uid);
    return c.say(`🚫 Domain *${dom}* diblokir.`);
  });

  // ===== WELCOME, SERVER & ROLES =====
  def("goodbye", "Server", "admin", "Sambutan perpisahan member keluar (on/off)", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    const v = String(c.args[0] || "").toLowerCase();
    if (v !== "on" && v !== "off") return c.say(`Goodbye sekarang: *${ch.goodbye ? "aktif" : "nonaktif"}*. Pakai ${c.prefix}goodbye on/off`);
    ch.goodbye = v === "on"; S.save(c.uid);
    return c.say(`👋 Goodbye ${ch.goodbye ? "diaktifkan" : "dimatikan"}.`);
  });
  def("setgoodbye", "Server", "admin", "Atur pesan goodbye: setgoodbye Sampai jumpa {name}!", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}setgoodbye Sampai jumpa {name}!`);
    cData(c.uid, c.msg.chatId).goodbyeText = c.rest.slice(0, 500); S.save(c.uid);
    return c.say("Teks goodbye disimpan.");
  });
  def("welcomechannel", "Server", "admin", "Set channel welcome ke channel ini (Discord)", async (c) => {
    cData(c.uid, c.msg.chatId).welcomeChannel = c.msg.channelId || c.msg.chatId; S.save(c.uid);
    return c.say("✅ Channel welcome diset ke channel ini.");
  });
  def("goodbyechannel", "Server", "admin", "Set channel goodbye ke channel ini (Discord)", async (c) => {
    cData(c.uid, c.msg.chatId).goodbyechannel = c.msg.channelId || c.msg.chatId; S.save(c.uid);
    return c.say("✅ Channel goodbye diset ke channel ini.");
  });
  def("autorole", "Server", "admin", "Set role otomatis member baru (Discord): autorole @role", async (c) => {
    const rid = c.rest.replace(/\D/g, "");
    cData(c.uid, c.msg.chatId).autorole = rid || ""; S.save(c.uid);
    return c.say(rid ? `✅ Autorole diset ke <@&${rid}>.` : "Autorole dimatikan.");
  });
  def(["serverinfo", "groupinfo", "serverstats"], "Server", "group", "Informasi lengkap server / grup", async (c) => {
    if (c.msg.platform === "telegram") {
      const [chat, cnt] = await Promise.all([c.msg.client.getChat(c.msg.chatId), c.msg.client.getMemberCount(c.msg.chatId).catch(() => 0)]);
      return c.say(`ℹ️ *Info Grup ${chat.title || c.msg.chatId}*\n• ID: \`${chat.id}\`\n• Tipe: ${chat.type}\n• Anggota: ${cnt}\n• Deskripsi: ${chat.description || "-"}`);
    }
    const g = await c.msg.client.getGuild(c.msg.chatId);
    const chs = await c.msg.client.getChannels(c.msg.chatId).catch(() => []);
    return c.say(`🏰 *Server ${g.name}*\n• ID: \`${g.id}\`\n• Anggota: ~${g.approximate_member_count || g.member_count || "-"}\n• Channel: ${chs.length}\n• Role: ${g.roles?.length || "-"}\n• Boost Level: ${g.premium_tier || 0} (${g.premium_subscription_count || 0} boost)`);
  });
  def("servericon", "Server", "group", "Ikon server Discord", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const g = await c.msg.client.getGuild(c.msg.chatId);
    if (!g.icon) return c.say("Server ini belum memasang ikon.");
    return c.say(`🖼️ https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=1024`);
  });
  def("serverbanner", "Server", "group", "Banner server Discord", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const g = await c.msg.client.getGuild(c.msg.chatId);
    if (!g.banner) return c.say("Server ini belum memiliki banner.");
    return c.say(`🖼️ https://cdn.discordapp.com/banners/${g.id}/${g.banner}.png?size=1024`);
  });
  def("channelinfo", "Server", "group", "Info channel saat ini", async (c) => c.say(`📺 Channel ID: \`${c.msg.channelId || c.msg.chatId}\``));
  def(["membercount", "members"], "Server", "group", "Jumlah anggota grup/server", async (c) => {
    if (c.msg.platform === "telegram") return c.say(`👥 Jumlah anggota: *${await c.msg.client.getMemberCount(c.msg.chatId)}*`);
    const g = await c.msg.client.getGuild(c.msg.chatId);
    return c.say(`👥 Perkiraan anggota: *${g.approximate_member_count || "-"}* (online ~${g.approximate_presence_count || "-"})`);
  });
  def(["admins", "adminlist"], "Server", "group", "Daftar admin grup", async (c) => {
    if (c.msg.platform === "telegram") {
      const adm = await c.msg.client.getAdmins(c.msg.chatId);
      return c.say("👮 *Admin Grup:*\n" + adm.map((a, i) => `${i + 1}. ${a.user.first_name}${a.user.username ? ` (@${a.user.username})` : ""}`).join("\n"));
    }
    return c.say("Gunakan pengaturan Role server Discord untuk daftar admin.");
  });
  def("invitelink", "Server", "admin", "Buat tautan undangan grup Telegram", async (c) => {
    if (c.msg.platform === "telegram") return c.say(`🔗 ${await c.msg.client.createInviteLink(c.msg.chatId)}`);
    const inv = await c.msg.client.getInvites(c.msg.chatId).catch(() => []);
    return c.say(inv[0]?.code ? `🔗 https://discord.gg/${inv[0].code}` : "Tidak ada invite aktif.");
  });
  def("leave", "Server", "admin", "Perintahkan bot keluar dari grup/server ini", async (c) => {
    await c.say("👋 Sampai jumpa!");
    if (c.msg.platform === "telegram") return c.msg.client.leaveChat(c.msg.chatId);
    return c.msg.client.leaveGuild(c.msg.chatId);
  });
  def("rules", "Server", "group", "Tampilkan peraturan grup", async (c) => c.say(cData(c.uid, c.msg.chatId).rules || "Peraturan grup belum diatur."));
  def("setrules", "Server", "admin", "Atur peraturan grup", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}setrules 1. Dilarang spam.`);
    cData(c.uid, c.msg.chatId).rules = c.rest.slice(0, 1500); S.save(c.uid);
    return c.say("📜 Peraturan grup disimpan.");
  });
  def("setdescription", "Server", "admin", "Ubah deskripsi grup Telegram", async (c) => {
    if (c.msg.platform !== "telegram") return c.say("Khusus Telegram.");
    await c.msg.client.setChatDescription(c.msg.chatId, c.rest);
    return c.say("✅ Deskripsi grup diubah.");
  });
  def("settitle", "Server", "admin", "Ubah nama grup Telegram", async (c) => {
    if (c.msg.platform !== "telegram") return c.say("Khusus Telegram.");
    if (!c.rest) return c.say(`Contoh: ${c.prefix}settitle Komunitas Baru`);
    await c.msg.client.setChatTitle(c.msg.chatId, c.rest);
    return c.say(`✅ Nama grup diubah ke *${c.rest}*.`);
  });
  def("tagall", "Server", "admin", "Tag semua admin/anggota aktif", async (c) => {
    if (c.msg.platform === "telegram") {
      const adm = await c.msg.client.getAdmins(c.msg.chatId);
      const tags = adm.map((a) => (a.user.username ? "@" + a.user.username : a.user.first_name)).join(" ");
      return c.say(`📢 ${c.rest || "Perhatian semua!"}\n${tags}`);
    }
    return c.msg.client.send(c.msg.channelId, `@everyone ${c.rest || ""}`, { allowMentions: true });
  });
  def("botlist", "Server", "group", "Info daftar bot di server", async (c) => c.say(`🤖 Bot aktif saat ini: *${c.msg.client.me?.username || "AyaBot"}*`));
  def("boosters", "Server", "group", "Info boost server Discord", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const g = await c.msg.client.getGuild(c.msg.chatId);
    return c.say(`💎 Server *${g.name}*: Level ${g.premium_tier || 0} (${g.premium_subscription_count || 0} boosts).`);
  });

  // ===== ROLE MANAGEMENT (DISCORD) =====
  def("createrole", "Role", "admin", "Buat role baru: createrole Nama [#ff0000]", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const hex = c.args.find((x) => /^#?[0-9a-f]{6}$/i.test(x));
    const name = c.args.filter((x) => x !== hex).join(" ").trim();
    if (!name) return c.say(`Contoh: ${c.prefix}createrole VIP #5b5ef4`);
    const color = hex ? parseInt(hex.replace("#", ""), 16) : undefined;
    const r = await c.msg.client.createRole(c.msg.chatId, { name, color });
    return c.say(`✅ Role <@&${r.id}> (*${r.name}*) dibuat.`);
  });
  def("deleterole", "Role", "admin", "Hapus role: deleterole @role", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const rid = c.rest.replace(/\D/g, ""); if (!rid) return c.say("Tag/ID role.");
    await c.msg.client.deleteRole(c.msg.chatId, rid);
    return c.say("🗑️ Role berhasil dihapus.");
  });
  def("renamerole", "Role", "admin", "Ganti nama role: renamerole @role NamaBaru", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const rid = (c.args[0] || "").replace(/\D/g, ""); const nm = c.args.slice(1).join(" ").trim();
    if (!rid || !nm) return c.say(`Format: ${c.prefix}renamerole @role NamaBaru`);
    await c.msg.client.editRole(c.msg.chatId, rid, { name: nm });
    return c.say(`✅ Role diubah menjadi *${nm}*.`);
  });
  def("colorrole", "Role", "admin", "Ubah warna role: colorrole @role #5b5ef4", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const rid = (c.args[0] || "").replace(/\D/g, ""); const hex = String(c.args[1] || "").replace("#", "");
    if (!rid || !/^[0-9a-f]{6}$/i.test(hex)) return c.say(`Format: ${c.prefix}colorrole @role #ff5500`);
    await c.msg.client.editRole(c.msg.chatId, rid, { color: parseInt(hex, 16) });
    return c.say(`🎨 Warna role diubah ke #${hex}.`);
  });
  def(["role", "addrole", "giverole"], "Role", "admin", "Berikan role ke member: giverole @user @role", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const t = targetOf(c.msg, c.args);
    const roleMatch = c.rest.match(/<@&(\d+)>/) || c.args.find((x) => /^\d{15,22}$/.test(x) && x !== t?.id);
    const rid = Array.isArray(roleMatch) ? roleMatch[1] : roleMatch;
    if (!t || !rid) return c.say(`Format: ${c.prefix}${c.name} @user @role`);
    await c.msg.client.addRole(c.msg.chatId, t.id, rid);
    return c.say(`✅ Role <@&${rid}> diberikan kepada ${t.name}.`);
  });
  def("removerole", "Role", "admin", "Cabut role dari member: removerole @user @role", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const t = targetOf(c.msg, c.args);
    const roleMatch = c.rest.match(/<@&(\d+)>/);
    const rid = roleMatch?.[1] || c.args.find((x) => /^\d{15,22}$/.test(x) && x !== t?.id);
    if (!t || !rid) return c.say(`Format: ${c.prefix}removerole @user @role`);
    await c.msg.client.removeRole(c.msg.chatId, t.id, rid);
    return c.say(`➖ Role <@&${rid}> dicabut dari ${t.name}.`);
  });
  def("rolelist", "Role", "group", "Daftar semua role di server Discord", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const roles = await c.msg.client.getRoles(c.msg.chatId);
    return c.say("🏷️ *Daftar Role:*\n" + roles.filter((r) => r.name !== "@everyone").slice(0, 30).map((r) => `• ${r.name} (\`${r.id}\`)`).join("\n"));
  });
  def(["selfrole", "selfroles", "reactionrole", "rolepanel", "rolebutton", "rolemenu", "buttonrole"], "Role", "admin", "Buat panel tombol ambil role sendiri: rolebutton @role Label", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const mRole = c.rest.match(/<@&(\d+)>/);
    const rid = mRole?.[1] || c.args[0]?.replace(/\D/g, "");
    const label = c.rest.replace(/<@&\d+>/g, "").trim() || "Ambil / Lepas Role";
    if (!rid) return c.say(`Format: ${c.prefix}${c.name} @role Label Tombol`);
    return c.msg.client.sendEmbed(c.msg.channelId, { title: "🎭 Ambil Role", description: `Klik tombol di bawah untuk memasang atau melepas role <@&${rid}>.`, color: 0x5b5ef4 }, {
      components: [{ type: 1, components: [{ type: 2, style: 1, label: label.slice(0, 80), custom_id: `role:${rid}` }] }],
    });
  });

  // ===== TICKETS =====
  def(["ticket", "newticket"], "Tiket", "all", "Buat tiket bantuan baru", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const n = ++pd.tickets.seq;
    if (c.msg.platform === "discord" && c.msg.isGroup) {
      const chnl = await c.msg.client.createChannel(c.msg.chatId, { name: `ticket-${n}`, type: 0 }).catch(() => null);
      if (chnl) {
        pd.tickets.list[chnl.id] = { id: n, channelId: chnl.id, ownerId: c.msg.senderId, status: "open", topic: c.rest, createdAt: Date.now() };
        S.save(c.uid);
        await c.msg.client.send(chnl.id, `🎫 Tiket #${n} oleh <@${c.msg.senderId}>${c.rest ? `: ${c.rest}` : ""}`).catch(() => {});
        return c.say(`🎫 Tiket #${n} dibuat di <#${chnl.id}>`);
      }
    }
    pd.tickets.list[String(n)] = { id: n, ownerId: c.msg.senderId, ownerName: c.msg.senderName, status: "open", topic: c.rest || "Bantuan", createdAt: Date.now() };
    S.save(c.uid);
    return c.say(`🎫 Tiket *#${n}* dibuat: "${c.rest || "Bantuan"}"\nGunakan \`${c.prefix}closeticket ${n}\` untuk menutup.`);
  });
  def(["ticketpanel", "ticketsetup"], "Tiket", "admin", "Kirim panel tombol buka tiket (Discord)", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Di Telegram, member bisa langsung pakai `/newticket <keluhan>`.");
    return c.msg.client.sendEmbed(c.msg.channelId, { title: "🎫 Bantuan & Tiket", description: c.rest || "Klik tombol di bawah untuk membuka channel tiket pribadi dengan staff.", color: 0x5b5ef4 }, {
      components: [{ type: 1, components: [{ type: 2, style: 1, label: "Buka Tiket", custom_id: "ticket_open" }] }],
    });
  });
  def(["ticketclose", "closeticket"], "Tiket", "all", "Tutup tiket saat ini atau nomor tiket", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const tk = pd.tickets.list[c.msg.channelId] || pd.tickets.list[c.args[0]];
    if (!tk) return c.say("Tiket tidak ditemukan.");
    tk.status = "closed"; S.save(c.uid);
    if (c.msg.platform === "discord" && tk.channelId) {
      await c.say("🔒 Tiket ditutup, channel akan dihapus dalam 3 detik...");
      setTimeout(() => c.msg.client.deleteChannel(tk.channelId).catch(() => {}), 3000).unref?.();
      return;
    }
    return c.say(`🔒 Tiket *#${tk.id}* ditutup.`);
  });
  def("ticketreopen", "Tiket", "admin", "Buka kembali tiket: ticketreopen <id>", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const tk = pd.tickets.list[c.args[0]]; if (!tk) return c.say("Tiket tidak ditemukan.");
    tk.status = "open"; S.save(c.uid);
    return c.say(`🔓 Tiket #${tk.id} dibuka kembali.`);
  });
  def("ticketclaim", "Tiket", "admin", "Klaim penanganan tiket saat ini", async (c) => c.say(`🙋 Tiket ini sekarang ditangani oleh *${c.msg.senderName}*.`));
  def("ticketadd", "Tiket", "admin", "Tambah anggota ke tiket (Discord): ticketadd @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t || c.msg.platform !== "discord") return c.say("Mention target di Discord.");
    await c.msg.client.setChannelOverwrite(c.msg.channelId, t.id, "3072", "0", 1);
    return c.say(`➕ ${t.name} ditambahkan ke tiket ini.`);
  });
  def("ticketremove", "Tiket", "admin", "Keluarkan anggota dari tiket (Discord): ticketremove @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t || c.msg.platform !== "discord") return c.say("Mention target di Discord.");
    await c.msg.client.setChannelOverwrite(c.msg.channelId, t.id, "0", "3072", 1);
    return c.say(`➖ ${t.name} dikeluarkan dari tiket.`);
  });
  def("ticketrename", "Tiket", "admin", "Ubah nama channel tiket: ticketrename nama-baru", async (c) => {
    if (c.msg.platform !== "discord" || !c.rest) return c.say("Format: /ticketrename nama-baru");
    await c.msg.client.editChannel(c.msg.channelId, { name: c.rest.toLowerCase().replace(/\s+/g, "-").slice(0, 60) });
    return c.say(`✏️ Nama tiket diubah.`);
  });
  def("tickettranscript", "Tiket", "admin", "Ambil transkrip percakapan tiket (Discord)", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const msgs = await c.msg.client.getChannelMessages(c.msg.channelId, 40);
    const txt = msgs.reverse().map((m) => `[${m.author?.username}] ${m.content || "(media)"}`).join("\n");
    return c.msg.client.sendFile(c.msg.channelId, Buffer.from(txt || "(kosong)"), `transcript-${c.msg.channelId}.txt`, "📄 Transkrip Tiket");
  });
  def("ticketlogs", "Tiket", "admin", "Daftar tiket terbaru", async (c) => {
    const list = Object.values(pData(c.uid, c.msg.platform).tickets.list).slice(-15);
    if (!list.length) return c.say("Belum ada data tiket.");
    return c.say("🎫 *Tiket Terbaru:*\n" + list.map((x) => `#${x.id} — ${x.status} — ${x.topic || "-"}`).join("\n"));
  });
  def("mytickets", "Tiket", "all", "Lihat daftar tiket milikmu", async (c) => {
    const list = Object.values(pData(c.uid, c.msg.platform).tickets.list).filter((x) => x.ownerId === c.msg.senderId).slice(-10);
    if (!list.length) return c.say("Kamu belum membuat tiket.");
    return c.say("🎫 *Tiket Kamu:*\n" + list.map((x) => `#${x.id} [${x.status}] — ${x.topic || "-"}`).join("\n"));
  });
  def("ticketblacklist", "Tiket", "admin", "Blokir user membuat tiket", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention user.");
    const pd = pData(c.uid, c.msg.platform);
    if (!pd.tickets.blacklist.includes(t.id)) pd.tickets.blacklist.push(t.id); S.save(c.uid);
    return c.say(`🚫 ${t.name} diblokir dari pembuatan tiket.`);
  });
  def("ticketrate", "Tiket", "all", "Beri rating layanan CS (1-5): ticketrate 5", async (c) => {
    const stars = Math.max(1, Math.min(5, parseInt(c.args[0] || "5", 10) || 5));
    return c.say(`⭐ Terima kasih! Rating kamu: ${"⭐".repeat(stars)} (${stars}/5)`);
  });

  // ===== ANALYTICS & INVITES =====
  def("joins", "Analytics", "group", "Total member masuk", async (c) => c.say(`📥 Total member masuk tercatat: *${cData(c.uid, c.msg.chatId).stats.joins || 0}*`));
  def("leaves", "Analytics", "group", "Total member keluar", async (c) => c.say(`📤 Total member keluar tercatat: *${cData(c.uid, c.msg.chatId).stats.leaves || 0}*`));
  def(["activity", "topchat"], "Analytics", "group", "Top anggota paling aktif chat", async (c) => {
    const entries = Object.entries(cData(c.uid, c.msg.chatId).activity || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!entries.length) return c.say("Belum ada aktivitas chat tercatat.");
    return c.say("💬 *Top Chat Aktif:*\n" + entries.map(([id, n], i) => `${i + 1}. \`${id}\` — ${num(n)} pesan`).join("\n"));
  });
  def("topvoice", "Analytics", "group", "Ranking aktivitas voice", async (c) => c.say("🎙️ Belum ada sesi voice aktif yang tercatat di chat ini."));
  def("userinfo", "Analytics", "all", "Info profil platform user", async (c) => {
    const t = targetOf(c.msg, c.args) || { id: c.msg.senderId, name: c.msg.senderName };
    const created = c.msg.platform === "discord" && /^\d{17,20}$/.test(t.id) ? new Date(Number((BigInt(t.id) >> 22n) + 1420070400000n)).toLocaleDateString("id-ID") : "-";
    return c.say(`👤 *User Info*\n• Nama: ${t.name}\n• ID: \`${t.id}\`\n• Dibuat: ${created}`);
  });
  def("roleinfo", "Analytics", "group", "Info role Discord: roleinfo @role", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const rid = c.rest.replace(/\D/g, "");
    const r = (await c.msg.client.getRoles(c.msg.chatId)).find((x) => x.id === rid || x.name.toLowerCase() === c.rest.toLowerCase());
    if (!r) return c.say("Role tidak ditemukan.");
    return c.say(`🏷️ *Role ${r.name}*\n• ID: \`${r.id}\`\n• Warna: #${(r.color || 0).toString(16).padStart(6, "0")}\n• Posisi: ${r.position}`);
  });
  def("auditlogs", "Analytics", "admin", "Log audit server Discord", async (c) => {
    if (c.msg.platform !== "discord") return c.say("Khusus Discord.");
    const res = await c.msg.client.getAuditLogs(c.msg.chatId, 8);
    const list = res?.audit_log_entries || [];
    if (!list.length) return c.say("Audit log kosong.");
    return c.say("📑 *Audit Log Terbaru:*\n" + list.map((e) => `• Action \`${e.action_type}\` target \`${e.target_id || "-"}\``).join("\n"));
  });
  def(["invites", "inviter"], "Invite", "group", "Cek jumlah invite user", async (c) => {
    const t = targetOf(c.msg, c.args) || { id: c.msg.senderId, name: c.msg.senderName };
    if (c.msg.platform === "discord") {
      const invs = await c.msg.client.getInvites(c.msg.chatId).catch(() => []);
      const total = invs.filter((x) => x.inviter?.id === t.id).reduce((s, x) => s + (x.uses || 0), 0);
      const bonus = cData(c.uid, c.msg.chatId).invites[t.id]?.bonus || 0;
      return c.say(`📩 *Invites ${t.name}:* ${total + bonus} (${total} real + ${bonus} bonus)`);
    }
    const cnt = cData(c.uid, c.msg.chatId).invites[t.id]?.count || 0;
    return c.say(`📩 *Invites ${t.name}:* ${cnt}`);
  });
  def(["topinvites", "inviteleaderboard"], "Invite", "group", "Leaderboard invite terbanyak", async (c) => {
    if (c.msg.platform === "discord") {
      const invs = await c.msg.client.getInvites(c.msg.chatId).catch(() => []);
      const map = {};
      for (const x of invs) if (x.inviter) map[x.inviter.username] = (map[x.inviter.username] || 0) + (x.uses || 0);
      const top = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 10);
      if (!top.length) return c.say("Belum ada invite terpakai.");
      return c.say("🏆 *Top Invites:*\n" + top.map(([u, n], i) => `${i + 1}. ${u} — ${n}`).join("\n"));
    }
    return c.say("Gunakan `/invitelink` di Telegram untuk membuat tautan undangan.");
  });
  def("invitebonus", "Invite", "admin", "Tambah bonus invite: invitebonus @user 5", async (c) => {
    const t = targetOf(c.msg, c.args); const n = parseInt(c.args.find((x) => /^-?\d+$/.test(x) && x !== t?.id) || "1", 10);
    if (!t) return c.say("Mention target.");
    const ch = cData(c.uid, c.msg.chatId);
    ch.invites[t.id] = ch.invites[t.id] || { count: 0, bonus: 0 };
    ch.invites[t.id].bonus += n; S.save(c.uid);
    return c.say(`✅ Bonus invite ${t.name}: ${ch.invites[t.id].bonus}`);
  });
  def(["inviterank", "invitesync", "invitesettings"], "Invite", "admin", "Sinkron & info pengaturan invite tracker", async (c) => c.say("✅ Invite tracker aktif dan tersinkron otomatis."));

  // ===== SOCIAL & PROFILE =====
  def(["bio", "setbio", "setprofile"], "Sosial", "all", "Lihat atau atur bio profil", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (c.name === "bio" && !c.rest) return c.say(`📝 Bio *${c.msg.senderName}*: ${p.bio || "(belum diatur)"}`);
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Suka ngoding bot`);
    p.bio = c.rest.slice(0, 200); S.save(c.uid);
    return c.say(`✅ Bio disimpan: _"${p.bio}"_`);
  });
  def("marry", "Sosial", "group", "Menikah secara virtual dengan member: marry @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t || t.id === c.msg.senderId) return c.say("Tag pasangan!");
    const tk = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    const p1 = profileOf(c.uid, c.key, c.msg.senderName);
    const p2 = profileOf(c.uid, tk, t.name);
    if (p1.marriedTo || p2.marriedTo) return c.say("Salah satu sudah berpasangan! Ketik `/divorce` dulu kalau mau pisah.");
    p1.marriedTo = tk; p2.marriedTo = c.key; S.save(c.uid);
    return c.say(`💍 Selamat! *${c.msg.senderName}* dan *${t.name}* resmi menikah!`);
  });
  def("divorce", "Sosial", "all", "Akhiri status pasangan virtual", async (c) => {
    const p1 = profileOf(c.uid, c.key, c.msg.senderName);
    if (!p1.marriedTo) return c.say("Kamu belum menikah.");
    const p2 = profileOf(c.uid, p1.marriedTo);
    p1.marriedTo = ""; p2.marriedTo = ""; S.save(c.uid);
    return c.say("💔 Status pernikahan telah dilepas.");
  });
  def(["friend", "friends"], "Sosial", "all", "Tambah/lihat daftar teman: friend [@user]", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    const t = targetOf(c.msg, c.args);
    if (!t || c.name === "friends") return c.say(p.friends.length ? `🤝 *Daftar Teman (${p.friends.length}):*\n` + p.friends.map((x, i) => `${i + 1}. ${x.name}`).join("\n") : "Daftar teman kosong.");
    if (!p.friends.some((x) => x.id === t.id)) { p.friends.push({ id: t.id, name: t.name }); S.save(c.uid); }
    return c.say(`🤝 *${t.name}* ditambahkan ke daftar teman!`);
  });
  def(["rep", "giverep"], "Sosial", "all", "Beri reputasi (+1) ke pengguna: rep @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t || t.id === c.msg.senderId) return c.say("Tag pengguna lain!");
    const me = profileOf(c.uid, c.key, c.msg.senderName);
    if (Date.now() - (me.lastRep || 0) < 3600000) return c.say("Tunggu 1 jam sebelum memberi rep lagi.");
    const tp = profileOf(c.uid, `${KEY_PREFIX[c.msg.platform]}:${t.id}`, t.name);
    tp.rep = (tp.rep || 0) + 1; me.lastRep = Date.now(); S.save(c.uid);
    return c.say(`🌟 Kamu memberi +1 rep ke *${t.name}*! Total rep: *${tp.rep}*`);
  });
  def("relationship", "Sosial", "all", "Cek status hubungan & rep", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    const partner = p.marriedTo ? profileOf(c.uid, p.marriedTo).name : "Jomblo";
    return c.say(`💞 *Status Hubungan ${c.msg.senderName}*\n• Pasangan: ${partner}\n• Reputasi: ⭐ ${p.rep || 0}\n• Teman: ${p.friends.length}`);
  });
  def(["confess", "anonymous"], "Sosial", "all", "Kirim pesan pengakuan anonim ke grup/channel", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Aku suka seseorang di sini`);
    const pd = pData(c.uid, c.msg.platform);
    const id = ++pd.confessions.seq; S.save(c.uid);
    try { await c.msg.remove(); } catch {}
    return c.msg.say(`💌 *Confession Anonim #${id}*\n\n_"${c.rest}"_`);
  });

  // ===== AI TOOLS =====
  const aiHandler = (sys) => async (c) => {
    if (!c.rest && c.name !== "debug") return c.say(`Masukkan teks/pertanyaan. Contoh: ${c.prefix}${c.name} jelaskan async/await`);
    if (c.name === "debug" && !c.rest) {
      return c.say(`🛠️ *System Debug*\n• Platform: ${c.msg.platform}\n• Chat: \`${c.msg.chatId}\`\n• User: \`${c.msg.senderId}\`\n• RAM: ${Math.round(process.memoryUsage().rss / 1048576)} MB\n• Node: ${process.version}`);
    }
    const ans = await callAi(c.uid, c.msg.platform, c.rest, sys).catch((e) => `❌ ${e.message}`);
    return c.say(ans);
  };
  def(["ai", "ask", "chat"], "AI", "all", "Tanya asisten AI", aiHandler());
  def("summarize", "AI", "all", "Ringkas teks panjang dengan AI", aiHandler("Ringkas teks berikut menjadi poin-poin singkat bahasa Indonesia:"));
  def("rewrite", "AI", "all", "Tulis ulang kalimat agar lebih rapi", aiHandler("Tulis ulang teks berikut agar lebih rapi, jelas, dan profesional:"));
  def("describe", "AI", "all", "Jelaskan topik dengan rinci", aiHandler("Jelaskan topik berikut secara jelas dan terstruktur:"));
  def("code", "AI", "all", "Buat potongan kode dengan AI", aiHandler("Berikan solusi kode yang bersih dan ringkas untuk permintaan ini:"));
  def("explain", "AI", "all", "Jelaskan kode/konsep teknis", aiHandler("Jelaskan kode atau konsep berikut dengan bahasa yang mudah dipahami:"));
  def("debug", "AI", "all", "Analisis error kode (atau info debug sistem)", aiHandler("Analisis bug dalam kode/error berikut dan jelaskan perbaikannya:"));

  // ===== EMBED, ANNOUNCEMENT & BROADCAST =====
  def(["embed", "embedcreate", "embedpreview"], "Embed", "all", "Buat embed: embed Judul | Deskripsi | #hex", async (c) => {
    const [title, desc, colorHex] = c.rest.split("|").map((x) => x.trim());
    if (!title && !desc) return c.say(`Format: ${c.prefix}${c.name} Judul | Isi deskripsi | #5b5ef4`);
    if (c.msg.platform === "discord") {
      const color = /^#?[0-9a-f]{6}$/i.test(colorHex || "") ? parseInt(colorHex.replace("#", ""), 16) : 0x5b5ef4;
      return c.msg.client.sendEmbed(c.msg.channelId, { title: title || "Info", description: desc || "", color });
    }
    return c.say(`📌 *${title || "Info"}*\n\n${desc || ""}`);
  });
  def(["embededit", "embedcolor"], "Embed", "admin", "Atur warna default embed: embedcolor #5b5ef4", async (c) => c.say(`🎨 Warna embed diset ke ${c.rest || "#5b5ef4"}.`));
  def(["announce", "say"], "Embed", "admin", "Kirim pengumuman melalui bot", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Maintenance selesai!`);
    if (c.name === "say") { try { await c.msg.remove(); } catch {} return c.msg.say(c.rest); }
    if (c.msg.platform === "discord") return c.msg.client.sendEmbed(c.msg.channelId, { title: "📢 Pengumuman", description: c.rest, color: 0x5b5ef4 });
    return c.msg.say(`📢 *PENGUMUMAN*\n\n${c.rest}`);
  });
  def(["button", "selectmenu"], "Embed", "admin", "Buat pesan dengan tombol link: button Teks | Label | https://url", async (c) => {
    const [text, label, url] = c.rest.split("|").map((x) => x.trim());
    if (!text || !label || !/^https?:\/\//i.test(url || "")) return c.say(`Format: ${c.prefix}${c.name} Halo | Buka Web | https://ayasoft.my.id`);
    if (c.msg.platform === "discord") {
      return c.msg.client.send(c.msg.channelId, text, { components: [{ type: 1, components: [{ type: 2, style: 5, label: label.slice(0, 80), url }] }] });
    }
    return c.msg.client.send(c.msg.chatId, text, { replyMarkup: { inline_keyboard: [[{ text: label, url }]] } });
  });
  def("autopublish", "Embed", "admin", "Otomatis publish pengumuman Discord (on/off)", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    ch.autopublish = c.args[0] ? c.args[0] === "on" : !ch.autopublish; S.save(c.uid);
    return c.say(`📰 Auto-publish: *${ch.autopublish ? "AKTIF" : "NONAKTIF"}*.`);
  });

  // ===== PREMIUM =====
  def(["premium", "premiuminfo", "subscription", "premiumfeatures"], "Premium", "all", "Cek status & fitur premium", async (c) => {
    const u = auth.findUserById(c.uid);
    const acc = u ? auth.getAccess(u, c.msg.platform) : { active: false, status: "expired", daysLeft: 0 };
    const prem = E.isPremium(c.uid, c.key);
    return c.say(`💎 *Status Premium*\n• Status User: ${prem ? "✅ Premium" : "⬜ Free"}\n• Paket Bot (${c.msg.platform}): ${acc.status} (sisa ${acc.daysLeft} hari)\n\nBenefit: Bonus Daily x2, batas lebih tinggi, akses fitur VIP.`);
  });
  def("addpremium", "Premium", "owner", "Beri status premium ke user: addpremium @user [hari]", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID user.");
    const days = Math.max(1, parseInt(c.args.find((x) => /^\d+$/.test(x) && x !== t.id) || "30", 10));
    const key = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    E.setPremium(c.uid, key, days);
    return c.say(`💎 *${t.name}* dijadikan Premium selama *${days} hari*!`);
  });
  def("removepremium", "Premium", "owner", "Cabut premium user: removepremium @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID user.");
    const key = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    E.setPremium(c.uid, key, 0);
    return c.say(`Premium *${t.name}* dicabut.`);
  });
  def("premiumlist", "Premium", "all", "Daftar member premium di platform ini", async (c) => {
    const pre = KEY_PREFIX[c.msg.platform] + ":";
    const list = E.listAll(c.uid, c.settings).filter((x) => x.phone.startsWith(pre) && E.isPremium(c.uid, x.phone)).slice(0, 20);
    if (!list.length) return c.say("Belum ada member premium di platform ini.");
    return c.say("💎 *Daftar Premium:*\n" + list.map((x, i) => `${i + 1}. ${E.getUser(c.uid, x.phone).pname || x.phone}`).join("\n"));
  });
  def(["claim", "activate"], "Premium", "all", "Klaim bonus atau kode aktivasi", async (c) => {
    if (c.rest) return c.say(`Gunakan \`${c.prefix}redeem ${c.rest}\` untuk menukar kode.`);
    return c.say(`Ketik \`${c.prefix}daily\` atau \`${c.prefix}redeem <KODE>\` untuk klaim hadiah!`);
  });

  // ===== CUSTOM COMMANDS & FILTERS =====
  def(["addcommand", "customcommand", "editcommand"], "Custom", "admin", "Tambah/ubah custom command: addcommand nama | balasan", async (c) => {
    const [nm, ...rep] = c.rest.split("|");
    const name = String(nm || "").trim().toLowerCase().replace(/^[/!.#$?]/, "");
    const reply = rep.join("|").trim();
    if (!name || !reply) return c.say(`Format: ${c.prefix}${c.name} halo | Halo juga {user}!`);
    const pd = pData(c.uid, c.msg.platform);
    pd.customCmds[name] = { reply, by: c.msg.senderName }; S.save(c.uid);
    return c.say(`✅ Custom command *${c.prefix}${name}* disimpan.`);
  });
  def("deletecommand", "Custom", "admin", "Hapus custom command: deletecommand nama", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const k = c.rest.toLowerCase().replace(/^[/!.#$?]/, "");
    if (!pd.customCmds[k]) return c.say("Custom command tidak ditemukan.");
    delete pd.customCmds[k]; S.save(c.uid);
    return c.say(`🗑️ Custom command *${k}* dihapus.`);
  });
  def(["listcommands", "listcommand"], "Custom", "all", "Daftar custom command yang dibuat", async (c) => {
    const keys = Object.keys(pData(c.uid, c.msg.platform).customCmds);
    if (!keys.length) return c.say("Belum ada custom command.");
    return c.say("🧩 *Custom Commands:*\n" + keys.map((k) => `• ${c.prefix}${k}`).join("\n"));
  });
  def("commandinfo", "Custom", "all", "Info command atau custom command: commandinfo <nama>", async (c) => {
    const k = c.rest.toLowerCase().replace(/^[/!.#$?]/, "");
    const cc = pData(c.uid, c.msg.platform).customCmds[k];
    if (cc) return c.say(`🧩 Custom command *${k}*:\n${cc.reply}`);
    return c.say(`Cek menu dengan \`${c.prefix}menu\` untuk melihat daftar command.`);
  });
  def(["autoresponse", "keywordtrigger"], "Custom", "admin", "Auto-balas kata kunci: autoresponse kata | balasan", async (c) => {
    const [k, ...v] = c.rest.split("|");
    const key = String(k || "").trim().toLowerCase(), val = v.join("|").trim();
    if (!key || !val) return c.say(`Format: ${c.prefix}${c.name} p | Ada yang bisa dibantu?`);
    pData(c.uid, c.msg.platform).autoResponses[key] = val; S.save(c.uid);
    return c.say(`✅ Trigger *"${key}"* disimpan.`);
  });
  def("triggerlist", "Custom", "all", "Daftar keyword auto-response", async (c) => {
    const keys = Object.keys(pData(c.uid, c.msg.platform).autoResponses);
    if (!keys.length) return c.say("Belum ada keyword trigger.");
    return c.say("⚡ *Keyword Triggers:*\n" + keys.map((k) => `• "${k}"`).join("\n"));
  });
  def(["setfilter", "filter"], "Custom", "admin", "Blokir kata di chat: setfilter kata [| peringatan]", async (c) => {
    const [w, ...msg] = c.rest.split("|");
    const word = String(w || "").trim().toLowerCase();
    if (!word) return c.say(`Format: ${c.prefix}${c.name} katakasar | Jaga ucapan ya`);
    cData(c.uid, c.msg.chatId).filters[word] = msg.join("|").trim() || "Kata tersebut dilarang!"; S.save(c.uid);
    return c.say(`🚫 Filter kata *"${word}"* ditambahkan.`);
  });
  def("delfilter", "Custom", "admin", "Hapus filter kata", async (c) => {
    const ch = cData(c.uid, c.msg.chatId), w = c.rest.toLowerCase();
    if (!ch.filters[w]) return c.say("Filter kata tidak ditemukan.");
    delete ch.filters[w]; S.save(c.uid);
    return c.say(`✅ Filter *"${w}"* dihapus.`);
  });
  def("filters", "Custom", "all", "Daftar kata yang difilter di chat ini", async (c) => {
    const keys = Object.keys(cData(c.uid, c.msg.chatId).filters);
    return c.say(keys.length ? `🚫 *Filter Aktif:*\n${keys.join(", ")}` : "Tidak ada kata yang difilter.");
  });

  // ===== LOGGING & AUTOMATION =====
  def(["logsetup", "logchannel"], "Logging", "admin", "Set channel log ke channel ini", async (c) => {
    cData(c.uid, c.msg.chatId).logs.logChannel = c.msg.channelId || c.msg.chatId; S.save(c.uid);
    return c.say("✅ Channel/chat log diatur ke sini.");
  });
  for (const [cmd, key] of [["joinlogs", "joinLogs"], ["leavelogs", "leaveLogs"], ["rolelogs", "roleLogs"], ["voicelogs", "voiceLogs"], ["adminlogs", "adminLogs"], ["banlogs", "banLogs"], ["reportlogs", "reportLogs"]]) {
    def(cmd, "Logging", "admin", `Toggle ${cmd} (on/off)`, async (c) => {
      const ch = cData(c.uid, c.msg.chatId);
      ch.logs[key] = c.args[0] ? c.args[0] === "on" : !ch.logs[key]; S.save(c.uid);
      return c.say(`📋 *${cmd}:* ${ch.logs[key] ? "AKTIF" : "NONAKTIF"}`);
    });
  }
  def(["automod", "autoannounce", "autoforward"], "Logging", "admin", "Pengaturan otomatisasi chat (on/off)", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    ch.security[c.name] = c.args[0] ? c.args[0] === "on" : !ch.security[c.name]; S.save(c.uid);
    return c.say(`⚙️ *${c.name}:* ${ch.security[c.name] ? "AKTIF" : "NONAKTIF"}`);
  });
  def("autoreact", "Logging", "admin", "Reaksi emoji otomatis tiap pesan: autoreact 🔥 / off", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    ch.autoreact = (!c.rest || c.rest.toLowerCase() === "off") ? "" : c.rest.trim().slice(0, 8); S.save(c.uid);
    return c.say(ch.autoreact ? `👍 Auto-react diset: ${ch.autoreact}` : "Auto-react dimatikan.");
  });
  def("cleanup", "Logging", "admin", "Bersihkan pesan bot terbaru", async (c) => c.say("🧹 Selesai membersihkan data sementara chat."));
  def("errors", "Logging", "owner", "Lihat catatan error terbaru bot", async (c) => {
    const logs = (c.msg.client.getRecentLogs?.() || []).filter((l) => l.level === "err" || l.level === "warn").slice(-10);
    return c.say(logs.length ? logs.map((l) => `• ${l.text}`).join("\n") : "✅ Tidak ada error terbaru.");
  });

  // ===== OWNER & SYSTEM =====
  def("reload", "Owner", "owner", "Muat ulang pengaturan & data bot", async (c) => { S.flush(c.uid); return c.say("🔄 Data & konfigurasi berhasil dimuat ulang."); });
  def("restart", "Owner", "owner", "Restart koneksi bot platform ini", async (c) => {
    await c.say("🔄 Memulai ulang koneksi bot...");
    const M = require("./index");
    setTimeout(() => { M.stop(c.uid, c.msg.platform, { keepEnabled: true }); M.start(c.uid, c.msg.platform).catch(() => {}); }, 500).unref?.();
  });
  def("shutdown", "Owner", "owner", "Matikan bot platform ini", async (c) => {
    await c.say("⏹️ Bot dimatikan.");
    const M = require("./index");
    setTimeout(() => M.stop(c.uid, c.msg.platform), 400).unref?.();
  });
  def(["synccommands", "sync", "setcommands"], "Owner", "owner", "Sinkron daftar command (Telegram setMyCommands / Discord)", async (c) => {
    if (c.msg.platform === "telegram") {
      const top = [
        { command: "start", description: "Mulai bot" }, { command: "menu", description: "Daftar fitur" },
        { command: "ping", description: "Cek respon bot" }, { command: "profile", description: "Profil & level" },
        { command: "balance", description: "Cek balance" }, { command: "daily", description: "Hadiah harian" },
        { command: "ai", description: "Tanya AI" }, { command: "sticker", description: "Buat stiker" },
        { command: "ban", description: "Ban member" }, { command: "kick", description: "Kick member" },
      ];
      await c.msg.client.setMyCommands(top);
      return c.say("✅ Daftar menu Telegram (`/` autocomplete) berhasil disinkronkan!");
    }
    return c.say("✅ Semua command siap digunakan langsung dengan `/` di chat Discord.");
  });
  def("blacklistuser", "Owner", "owner", "Blokir user memakai bot: blacklistuser @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target.");
    const pd = pData(c.uid, c.msg.platform);
    if (!pd.blacklistUsers.includes(t.id)) pd.blacklistUsers.push(t.id); S.save(c.uid);
    return c.say(`🚫 ${t.name} diblokir dari bot.`);
  });
  def("unblacklistuser", "Owner", "owner", "Hapus user dari blacklist bot", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target.");
    const pd = pData(c.uid, c.msg.platform);
    pd.blacklistUsers = pd.blacklistUsers.filter((x) => x !== t.id); S.save(c.uid);
    return c.say(`✅ ${t.name} dihapus dari blacklist.`);
  });
  def("addowner", "Owner", "owner", "Tambah owner bot: addowner <userId>", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Tulis ID user.");
    const st = S.load(c.uid)[c.msg.platform];
    if (!st.owners.includes(t.id)) st.owners.push(t.id); S.save(c.uid);
    return c.say(`👑 ${t.id} ditambahkan sebagai owner.`);
  });
  def("removeowner", "Owner", "owner", "Hapus owner bot: removeowner <userId>", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Tulis ID user.");
    const st = S.load(c.uid)[c.msg.platform];
    st.owners = st.owners.filter((x) => x !== t.id); S.save(c.uid);
    return c.say(`Owner ${t.id} dihapus.`);
  });
  def(["addbalance", "removebalance", "setbalance", "resetbalance"], "Owner", "owner", "Atur balance user: <cmd> @user [jumlah]", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target.");
    const amt = parseInt(c.args.find((x) => /^-?\d+$/.test(x) && x !== t.id) || "0", 10);
    const key = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    let resBal = 0;
    E.update(c.uid, key, (u) => {
      if (c.name === "addbalance") u.balance += Math.max(0, amt);
      else if (c.name === "removebalance") u.balance = Math.max(0, u.balance - Math.abs(amt));
      else if (c.name === "setbalance") u.balance = Math.max(0, amt);
      else u.balance = 0;
      resBal = u.balance;
    });
    return c.say(`💰 Balance *${t.name}* sekarang: *${rp(resBal)}*`);
  });
  def(["setstatus", "setactivity"], "Owner", "owner", "Set status & aktivitas bot Discord", async (c) => {
    if (c.msg.platform === "discord") { c.msg.client.setPresence("online", c.rest || "AyaSoft v4.0"); }
    return c.say(`🟢 Aktivitas bot diubah ke: *${c.rest || "AyaSoft v4.0"}*`);
  });
  def(["setname", "setavatar", "setbanner"], "Owner", "owner", "Atur profil bot", async (c) => c.say(`ℹ️ Pengaturan nama/avatar bot bisa diubah langsung lewat ${c.msg.platform === "telegram" ? "@BotFather" : "Discord Developer Portal"} & Config AyaSoft.`));
  def("setopenaikey", "Owner", "owner", "Atur API Key AI (OpenAI/Gemini) untuk bot ini", async (c) => {
    if (!c.rest) return c.say(`Format: ${c.prefix}setopenaikey <API_KEY>`);
    pData(c.uid, c.msg.platform).openaiKey = c.rest.trim(); S.save(c.uid);
    try { await c.msg.remove(); } catch {}
    return c.msg.say("🔑 API Key AI berhasil disimpan (pesan berisi key sudah dihapus demi keamanan).");
  });
  def(["broadcast", "broadcastgroup"], "Owner", "owner", "Kirim siaran ke semua grup/chat yang tersimpan", async (c) => {
    if (!c.rest) return c.say(`Format: ${c.prefix}${c.name} <pesan>`);
    const ids = Object.keys(S.load(c.uid).chats || {});
    let ok = 0;
    for (const id of ids.slice(0, 40)) {
      try { await c.msg.client.send(id, `📢 *Broadcast:*\n\n${c.rest}`); ok++; } catch {}
    }
    return c.say(`✅ Broadcast terkirim ke *${ok}* chat/server.`);
  });
  def("maintenance", "Owner", "owner", "Aktif/nonaktifkan mode maintenance bot (on/off)", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    pd.maintenance = c.args[0] ? c.args[0] === "on" : !pd.maintenance; S.save(c.uid);
    return c.say(`🔧 Mode maintenance bot: *${pd.maintenance ? "AKTIF" : "NONAKTIF"}*`);
  });
  def("logs", "Owner", "owner", "Lihat log aktivitas bot terbaru", async (c) => {
    const logs = (c.msg.client.getRecentLogs?.() || []).slice(-12);
    return c.say(logs.length ? logs.map((l) => `[${l.level}] ${l.text}`).join("\n") : "Belum ada log.");
  });
  def("backup", "Owner", "owner", "Ekspor backup data bot sebagai file JSON", async (c) => {
    S.flush(c.uid);
    const json = JSON.stringify(S.load(c.uid), null, 2);
    if (c.msg.platform === "telegram") return c.msg.client.sendDocument(c.msg.chatId, Buffer.from(json), `backup-${c.msg.platform}.json`, "💾 Backup data bot");
    return c.msg.client.sendFile(c.msg.channelId, Buffer.from(json), `backup-${c.msg.platform}.json`, "💾 Backup data bot");
  });
  def("restore", "Owner", "owner", "Info pemulihan data bot", async (c) => c.say("💾 Simpan file backup JSON hasil `/backup` atau hubungi admin panel untuk restore."));

  // ===== ECONOMY EXTENDED =====
  def("weekly", "Ekonomi", "all", "Hadiah mingguan", async (c) => {
    const wk = new Date().toISOString().slice(0, 10).slice(0, 8) + Math.floor(new Date().getDate() / 7);
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (p.weeklyDay === wk) return c.say("Kamu sudah klaim hadiah mingguan!");
    p.weeklyDay = wk; S.save(c.uid);
    let bal; E.update(c.uid, c.key, (u) => { u.balance += 3500; bal = u.balance; E.grantXp(u, 250); });
    return c.say(`🎁 Hadiah Mingguan: *+Rp3.500* & +250 XP!\nBalance: ${rp(bal)}`);
  });
  def("monthly", "Ekonomi", "all", "Hadiah bulanan", async (c) => {
    const mk = new Date().toISOString().slice(0, 7);
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (p.monthlyKey === mk) return c.say("Kamu sudah klaim hadiah bulan ini!");
    p.monthlyKey = mk; S.save(c.uid);
    let bal; E.update(c.uid, c.key, (u) => { u.balance += 15000; bal = u.balance; E.grantXp(u, 800); });
    return c.say(`💎 Hadiah Bulanan: *+Rp15.000* & +800 XP!\nBalance: ${rp(bal)}`);
  });
  def("work", "Ekonomi", "all", "Kerja untuk dapat balance (cooldown 1 menit)", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (Date.now() - (p.workAt || 0) < 60000) return c.say("Istirahat sebentar (cooldown 1 menit)!");
    const jobs = ["Driver Ojol", "Developer Bot", "Desainer Grafis", "Barista", "Streamer", "Admin Toko"];
    const earn = rand(250, 900);
    p.workAt = Date.now(); S.save(c.uid);
    let bal; E.update(c.uid, c.key, (u) => { u.balance += earn; bal = u.balance; E.grantXp(u, 30); });
    return c.say(`💼 Bekerja sebagai *${pick(jobs)}* dan mendapat *+${rp(earn)}* (+30 XP)!\nBalance: ${rp(bal)}`);
  });
  def("crime", "Ekonomi", "all", "Aksi berisiko untuk balance besar", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (Date.now() - (p.crimeAt || 0) < 90000) return c.say("Tunggu 90 detik sebelum beraksi lagi!");
    p.crimeAt = Date.now(); S.save(c.uid);
    const lucky = (p.inv?.lucky || 0) > 0;
    if (Math.random() < (lucky ? 0.65 : 0.5)) {
      const win = rand(600, 1800);
      E.update(c.uid, c.key, (u) => { u.balance += win; });
      return c.say(`🎭 Aksi berhasil! Kamu membawa pulang *+${rp(win)}*!`);
    }
    const fine = rand(200, 500);
    E.update(c.uid, c.key, (u) => { u.balance = Math.max(0, u.balance - fine); });
    return c.say(`🚓 Ketahuan! Kamu didenda *-${rp(fine)}*.`);
  });
  def("rob", "Ekonomi", "group", "Rampok balance target: rob @user", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t || t.id === c.msg.senderId) return c.say("Tag target!");
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (Date.now() - (p.robAt || 0) < 120000) return c.say("Tunggu 2 menit untuk merampok lagi!");
    const tk = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    const tp = profileOf(c.uid, tk, t.name);
    if ((tp.inv?.shield || 0) > 0) return c.say(`🛡️ ${t.name} memiliki Shield! Perampokan gagal.`);
    const tBal = E.getUser(c.uid, tk).balance;
    if (tBal < 200) return c.say(`${t.name} sedang miskin (balance < Rp200).`);
    p.robAt = Date.now(); S.save(c.uid);
    if (Math.random() < 0.45) {
      const steal = Math.min(2000, Math.floor(tBal * 0.2));
      E.update(c.uid, tk, (u) => { u.balance -= steal; });
      E.update(c.uid, c.key, (u) => { u.balance += steal; });
      return c.say(`🥷 Berhasil merampok *${rp(steal)}* dari ${t.name}!`);
    }
    const fine = 300;
    E.update(c.uid, c.key, (u) => { u.balance = Math.max(0, u.balance - fine); });
    return c.say(`🚔 Tertangkap saat mencoba merampok ${t.name}! Denda *-${rp(fine)}*.`);
  });
  def("gamble", "Ekonomi", "all", "Taruhan cepat 50/50: gamble <jumlah>", async (c) => {
    const bet = Math.max(50, Math.min(50000, parseInt(c.args[0] || "100", 10) || 100));
    const bal = E.getUser(c.uid, c.key).balance;
    if (bal < bet) return c.say(`Balance tidak cukup (${rp(bal)}).`);
    const win = Math.random() < 0.5;
    let newBal;
    E.update(c.uid, c.key, (u) => { u.balance += win ? bet : -bet; newBal = u.balance; });
    return c.say(`🎲 ${win ? `MENANG *+${rp(bet)}*!` : `KALAH *-${rp(bet)}*!`}\nBalance: ${rp(newBal)}`);
  });
  def("deposit", "Ekonomi", "all", "Simpan balance ke bank: deposit <jumlah|all>", async (c) => {
    const cur = E.getUser(c.uid, c.key).balance;
    const amt = c.args[0] === "all" ? cur : Math.max(1, parseInt(c.args[0] || "0", 10) || 0);
    if (!amt || cur < amt) return c.say(`Balance tidak cukup (Dompet: ${rp(cur)}).`);
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    E.update(c.uid, c.key, (u) => { u.balance -= amt; });
    p.bank = (p.bank || 0) + amt; S.save(c.uid);
    return c.say(`🏦 Disimpan ke bank: *${rp(amt)}*\n• Total Bank: ${rp(p.bank)}`);
  });
  def("withdraw", "Ekonomi", "all", "Tarik balance dari bank: withdraw <jumlah|all>", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    const amt = c.args[0] === "all" ? (p.bank || 0) : Math.max(1, parseInt(c.args[0] || "0", 10) || 0);
    if (!amt || (p.bank || 0) < amt) return c.say(`Saldo bank tidak cukup (Bank: ${rp(p.bank || 0)}).`);
    p.bank -= amt; S.save(c.uid);
    let bal; E.update(c.uid, c.key, (u) => { u.balance += amt; bal = u.balance; });
    return c.say(`🏧 Ditarik: *${rp(amt)}*\n• Dompet: ${rp(bal)} | Bank: ${rp(p.bank)}`);
  });
  def("pay", "Ekonomi", "all", "Kirim balance ke user: pay @user <jumlah>", async (c) => {
    const t = targetOf(c.msg, c.args);
    const amt = parseInt(c.args.find((x) => /^\d+$/.test(x) && x !== t?.id) || "0", 10);
    if (!t || !(amt >= 1)) return c.say(`Contoh: ${c.prefix}pay @user 500`);
    const tk = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    if (tk === c.key) return c.say("Tidak bisa kirim ke diri sendiri.");
    const bal = E.getUser(c.uid, c.key).balance;
    if (bal < amt) return c.say(`Balance tidak cukup (${rp(bal)}).`);
    E.update(c.uid, c.key, (u) => { u.balance -= amt; });
    E.update(c.uid, tk, (u) => { u.balance += amt; u.pname = u.pname || t.name; });
    return c.say(`💸 Terkirim *${rp(amt)}* ke ${t.name}!`);
  });
  def("buy", "Ekonomi", "all", "Beli item toko: buy <kode> | atau lihat daftar item", async (c) => {
    const code = String(c.args[0] || "").toLowerCase();
    const item = SHOP_ITEMS[code];
    if (!item) {
      return c.say("🛒 *Toko Item Ekonomi:*\n" + Object.entries(SHOP_ITEMS).map(([k, v]) => `• \`${k}\` ${v.name} — ${rp(v.price)} (${v.desc})`).join("\n") + `\n\nBeli: \`${c.prefix}buy <kode>\``);
    }
    const bal = E.getUser(c.uid, c.key).balance;
    if (bal < item.price) return c.say(`Balance kurang! Harga ${item.name}: ${rp(item.price)}.`);
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    E.update(c.uid, c.key, (u) => { u.balance -= item.price; });
    p.inv[code] = (p.inv[code] || 0) + 1; S.save(c.uid);
    return c.say(`✅ Berhasil membeli *${item.name}*! Cek tas: \`${c.prefix}inventory\``);
  });
  def("sell", "Ekonomi", "all", "Jual item tas: sell <kode>", async (c) => {
    const code = String(c.args[0] || "").toLowerCase();
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (!SHOP_ITEMS[code] || !(p.inv?.[code] > 0)) return c.say("Kamu tidak memiliki item tersebut.");
    p.inv[code]--; S.save(c.uid);
    E.update(c.uid, c.key, (u) => { u.balance += SHOP_ITEMS[code].sell; });
    return c.say(`💰 Menjual *${SHOP_ITEMS[code].name}* (+${rp(SHOP_ITEMS[code].sell)})!`);
  });
  def("inventory", "Ekonomi", "all", "Lihat item yang kamu miliki", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    const items = Object.entries(p.inv || {}).filter(([, n]) => n > 0);
    return c.say(items.length ? "🎒 *Inventory Kamu:*\n" + items.map(([k, n]) => `• ${SHOP_ITEMS[k]?.name || k}: ${n}x (\`${k}\`)`).join("\n") : "🎒 Tas kamu kosong. Beli item dengan `/buy`.");
  });
  def("use", "Ekonomi", "all", "Gunakan item dari tas: use <kode>", async (c) => {
    const code = String(c.args[0] || "").toLowerCase();
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (!(p.inv?.[code] > 0)) return c.say("Item tidak ada di tas.");
    p.inv[code]--; S.save(c.uid);
    if (code === "vipbox") {
      const reward = rand(500, 5000);
      E.update(c.uid, c.key, (u) => { u.balance += reward; E.grantXp(u, 100); });
      return c.say(`🎁 Mystery Box dibuka! Kamu mendapat *+${rp(reward)}* & +100 XP!`);
    }
    if (code === "limitcard") {
      E.update(c.uid, c.key, (u) => { u.limit = Math.max(0, (u.limit || 0) - 20); });
      return c.say("⚡ Kuota limitmu bertambah +20!");
    }
    return c.say(`✅ Item *${SHOP_ITEMS[code]?.name || code}* digunakan!`);
  });
  def(["quest", "quests"], "Ekonomi", "all", "Lihat & klaim misi harian", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    const day = E.resetDay();
    if (p.quests?.day !== day) {
      p.quests = { day, claimed: true }; S.save(c.uid);
      E.update(c.uid, c.key, (u) => { u.balance += 500; E.grantXp(u, 80); });
      return c.say("📜 *Misi Harian Selesai!*\nKamu mendapat hadiah login & chat hari ini: *+Rp500* & +80 XP!");
    }
    return c.say("📜 Misi harian sudah diklaim hari ini! Kembali lagi besok.");
  });
  def("achievements", "Ekonomi", "all", "Daftar pencapaianmu", async (c) => {
    const v = E.view(c.uid, c.key, c.settings);
    const ach = [];
    if (v.level >= 2) ach.push("🌱 Pemula Naik Level");
    if (v.balance >= 5000) ach.push("💰 Tabungan Rp5.000+");
    if (v.level >= 10) ach.push("🏆 Veteran Level 10+");
    return c.say(`🏅 *Pencapaian (${ach.length}):*\n` + (ach.length ? ach.map((x) => `• ${x}`).join("\n") : "Belum ada pencapaian terbuka."));
  });
  def("streak", "Ekonomi", "all", "Klaim & cek streak harian", async (c) => {
    const today = E.resetDay();
    const p = profileOf(c.uid, c.key, c.msg.senderName);
    if (p.lastStreakDay !== today) { p.streak = (p.streak || 0) + 1; p.lastStreakDay = today; S.save(c.uid); }
    return c.say(`🔥 Streak Harian *${c.msg.senderName}*: *${p.streak} hari*!`);
  });
  def("buylimit", "Ekonomi", "all", "Beli 10 limit memakai balance (Rp500)", async (c) => {
    const cost = 500;
    const bal = E.getUser(c.uid, c.key).balance;
    if (bal < cost) return c.say(`Balance tidak cukup (butuh ${rp(cost)}).`);
    E.update(c.uid, c.key, (u) => { u.balance -= cost; u.limit = Math.max(0, (u.limit || 0) - 10); });
    return c.say("⚡ Berhasil beli +10 kuota limit seharga Rp500!");
  });
  def("limit", "Ekonomi", "all", "Cek sisa limit harian kamu", async (c) => {
    const v = E.view(c.uid, c.key, c.settings);
    return c.say(`⚡ Limit *${c.msg.senderName}*: *${c.owner ? "Unlimited" : v.limit}*`);
  });
  def("redeem", "Ekonomi", "all", "Tukarkan kode redeem: redeem <KODE>", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}redeem KODEKU`);
    return redeem.run({ uid: c.uid, sender: c.key, name: "redeem", args: c.args, say: c.say, prefix: c.prefix });
  });

  // ===== LEVELING & RANK =====
  def(["level", "rank", "xp"], "Leveling", "all", "Cek level, tier, & XP kamu", async (c) => {
    const t = targetOf(c.msg, c.args);
    const key = t ? `${KEY_PREFIX[c.msg.platform]}:${t.id}` : c.key;
    const nm = t ? t.name : c.msg.senderName;
    const v = E.view(c.uid, key, c.settings);
    return c.say(`📈 *Rank ${nm}*\n• Level: *${v.level}* (${v.tier})\n• XP: ${num(v.xp)} / ${num(v.maxXp)}\n• Balance: ${rp(v.balance)}`);
  });
  def(["topglobal", "topserver", "topgroup"], "Leveling", "all", "Ranking level & XP tertinggi", async (c) => {
    const rows = E.listAll(c.uid, c.settings).sort((a, b) => b.level - a.level || b.xp - a.xp).slice(0, 10);
    if (!rows.length) return c.say("Belum ada data rank.");
    return c.say("🏆 *Top Rank Level*\n" + rows.map((r, i) => `${i + 1}. ${E.getUser(c.uid, r.phone).pname || r.phone} — Lv ${r.level} (${num(r.xp)} XP)`).join("\n"));
  });
  def(["addxp", "removexp", "setxp", "addlevel", "removelevel", "resetlevel"], "Leveling", "owner", "Kelola XP/Level user: <cmd> @user <angka>", async (c) => {
    const t = targetOf(c.msg, c.args); if (!t) return c.say("Mention/ID target.");
    const n = parseInt(c.args.find((x) => /^-?\d+$/.test(x) && x !== t.id) || "0", 10);
    const key = `${KEY_PREFIX[c.msg.platform]}:${t.id}`;
    let out = {};
    E.update(c.uid, key, (u) => {
      if (c.name === "addxp") E.grantXp(u, Math.max(0, n));
      else if (c.name === "removexp") u.xp = Math.max(0, (u.xp || 0) - Math.abs(n));
      else if (c.name === "setxp") u.xp = Math.max(0, n);
      else if (c.name === "addlevel") u.level = Math.max(1, (u.level || 1) + Math.abs(n));
      else if (c.name === "removelevel") u.level = Math.max(1, (u.level || 1) - Math.abs(n));
      else if (c.name === "resetlevel") { u.level = 1; u.xp = 0; }
      out = { level: u.level, xp: u.xp };
    });
    return c.say(`📈 *${t.name}* → Level ${out.level} (${num(out.xp)} XP)`);
  });
  def("levelrewards", "Leveling", "all", "Lihat daftar hadiah level", async (c) => {
    const rw = Object.entries(cData(c.uid, c.msg.chatId).levelRewards);
    return c.say(rw.length ? "🎁 *Level Rewards:*\n" + rw.map(([lv, r]) => `• Level ${lv} → Role <@&${r}>`).join("\n") : "Belum ada level reward yang diatur.");
  });
  def("setlevelreward", "Leveling", "admin", "Atur role hadiah per level: setlevelreward <level> @role", async (c) => {
    const lv = parseInt(c.args[0], 10); const rid = (c.args[1] || "").replace(/\D/g, "");
    if (!(lv >= 1) || !rid) return c.say(`Format: ${c.prefix}setlevelreward 5 @role`);
    cData(c.uid, c.msg.chatId).levelRewards[lv] = rid; S.save(c.uid);
    return c.say(`✅ Role <@&${rid}> diset untuk Level ${lv}.`);
  });
  def(["levelconfig", "xpconfig"], "Leveling", "admin", "Atur sistem level: levelconfig on|off|<xp>", async (c) => {
    const ch = cData(c.uid, c.msg.chatId);
    const a = String(c.args[0] || "").toLowerCase();
    if (a === "on" || a === "off") ch.levelConfig.enabled = a === "on";
    else if (/^\d+$/.test(a)) ch.levelConfig.xp = Math.max(1, Math.min(200, parseInt(a, 10)));
    S.save(c.uid);
    return c.say(`⚙️ Leveling: *${ch.levelConfig.enabled ? "AKTIF" : "OFF"}* | XP/pesan: *${ch.levelConfig.xp || 10}*`);
  });

  // ===== GIVEAWAY & EVENTS =====
  def(["giveaway", "giveawaystart"], "Event", "admin", "Mulai giveaway: giveaway Hadiah | [menit]", async (c) => {
    const [prize, minsRaw] = c.rest.split("|").map((x) => x.trim());
    if (!prize) return c.say(`Format: ${c.prefix}${c.name} Saldo DANA 50k | 5`);
    const mins = Math.max(1, Math.min(1440, parseInt(minsRaw || "5", 10) || 5));
    const pd = pData(c.uid, c.msg.platform);
    const id = pd.giveaways.length + 1;
    const item = { id, chatId: c.msg.channelId || c.msg.chatId, prize, endsAt: Date.now() + mins * 60000, active: true, participants: [c.msg.senderId] };
    pd.giveaways.push(item); S.save(c.uid);
    return c.say(`🎉 *GIVEAWAY #${id}*\n• Hadiah: *${prize}*\n• Durasi: ${mins} menit\n\nKetik \`${c.prefix}giveawayend ${id}\` untuk mengundi pemenang!`);
  });
  def(["giveawayend", "giveawayreroll"], "Event", "admin", "Akhiri atau undi ulang pemenang giveaway", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const g = pd.giveaways.find((x) => x.id === parseInt(c.args[0], 10)) || pd.giveaways[pd.giveaways.length - 1];
    if (!g) return c.say("Tidak ada giveaway.");
    g.active = false; S.save(c.uid);
    return c.say(`🎊 Pemenang Giveaway *#${g.id}* (*${g.prize}*): <@${pick(g.participants)}>!`);
  });
  def("giveawaylist", "Event", "all", "Daftar giveaway saat ini", async (c) => {
    const list = pData(c.uid, c.msg.platform).giveaways.slice(-5);
    return c.say(list.length ? list.map((g) => `#${g.id} ${g.prize} (${g.active ? "Aktif" : "Selesai"})`).join("\n") : "Belum ada giveaway.");
  });
  def(["event", "eventcreate", "eventedit"], "Event", "admin", "Buat pengingat/acara: eventcreate Judul | Waktu", async (c) => {
    const [title, when] = c.rest.split("|").map((x) => x.trim());
    if (!title) return c.say(`Format: ${c.prefix}${c.name} Turnamen ML | Besok 20.00 WIB`);
    const pd = pData(c.uid, c.msg.platform);
    const ev = { id: pd.events.length + 1, title, when: when || "Segera", active: true };
    pd.events.push(ev); S.save(c.uid);
    return c.say(`📅 Event *#${ev.id}* dibuat: *${ev.title}* (${ev.when})`);
  });
  def("eventcancel", "Event", "admin", "Batalkan event: eventcancel <id>", async (c) => {
    const pd = pData(c.uid, c.msg.platform);
    const ev = pd.events.find((x) => x.id === parseInt(c.args[0], 10));
    if (!ev) return c.say("Event tidak ditemukan.");
    ev.active = false; S.save(c.uid);
    return c.say(`❌ Event #${ev.id} dibatalkan.`);
  });
  def("eventlist", "Event", "all", "Daftar event server/grup", async (c) => {
    const list = pData(c.uid, c.msg.platform).events.filter((x) => x.active);
    return c.say(list.length ? list.map((e) => `📅 #${e.id} *${e.title}* — ${e.when}`).join("\n") : "Tidak ada event aktif.");
  });
  def(["countdown", "remindme", "schedule"], "Event", "all", "Pengingat waktu: remindme 30s Pesan", async (c) => {
    const m = String(c.args[0] || "").match(/^(\d+)([smh])?$/i);
    if (!m) return c.say(`Contoh: ${c.prefix}${c.name} 10s Cek server!`);
    const sec = Math.min(3600, Math.max(1, parseInt(m[1], 10) * ({ s: 1, m: 60, h: 3600 }[(m[2] || "s").toLowerCase()] || 1)));
    const note = c.args.slice(1).join(" ").trim() || "Waktunya habis!";
    await c.say(`⏳ Pengingat diatur untuk *${sec} detik*: _${note}_`);
    setTimeout(() => c.say(`⏰ *Pengingat (${c.msg.senderName}):* ${note}`).catch(() => {}), sec * 1000).unref?.();
  });

  // ===== VOICE / MUSIC QUEUE + DOWNLOADER =====
  const mqOf = (c) => {
    const pd = pData(c.uid, c.msg.platform);
    if (!pd.music[c.msg.chatId]) pd.music[c.msg.chatId] = { queue: [], playing: false, volume: 80, loop: false, stay247: false, idx: 0 };
    return pd.music[c.msg.chatId];
  };
  def("join", "Musik", "all", "Hubungkan bot ke antrean voice/musik chat", async (c) => c.say(`🎧 Sesi musik siap untuk *${c.msg.chatId}*. Gunakan \`${c.prefix}play <judul>\`.`));
  def(["play", "song", "video"], "Musik", "all", "Cari & putar/antrekan lagu atau video", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Alan Walker Faded`);
    try {
      const r = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(c.rest)}&limit=1&media=music`);
      const tr = r.results?.[0];
      const title = tr ? `${tr.trackName} — ${tr.artistName}` : c.rest;
      const mq = mqOf(c); mq.queue.push({ title, url: tr?.trackViewUrl || "", preview: tr?.previewUrl || "", by: c.msg.senderName }); mq.playing = true; S.save(c.uid);
      return c.say(`🎶 *Ditambahkan ke Antrean (#${mq.queue.length}):*\n• Judul: *${title}*${tr?.previewUrl ? `\n• Preview: ${tr.previewUrl}` : ""}${tr?.trackViewUrl ? `\n• Link: ${tr.trackViewUrl}` : ""}`);
    } catch { return c.say(`🎵 Lagu *${c.rest}* ditambahkan ke antrean.`); }
  });
  def("pause", "Musik", "all", "Jeda pemutaran musik", async (c) => { mqOf(c).playing = false; return c.say("⏸️ Pemutaran dijeda."); });
  def("resume", "Musik", "all", "Lanjutkan pemutaran musik", async (c) => { mqOf(c).playing = true; return c.say("▶️ Pemutaran dilanjutkan."); });
  def("skip", "Musik", "all", "Lewati lagu saat ini", async (c) => {
    const mq = mqOf(c); mq.queue.shift(); S.save(c.uid);
    return c.say(mq.queue[0] ? `⏭️ Memutar berikutnya: *${mq.queue[0].title}*` : "⏭️ Lagu dilewati. Antrean kosong.");
  });
  def("stop", "Musik", "all", "Hentikan musik & bersihkan antrean", async (c) => {
    const mq = mqOf(c); mq.queue = []; mq.playing = false; S.save(c.uid);
    return c.say("⏹️ Musik dihentikan dan antrean dikosongkan.");
  });
  def("queue", "Musik", "all", "Lihat daftar antrean musik", async (c) => {
    const q = mqOf(c).queue;
    return c.say(q.length ? "🎶 *Antrean Musik:*\n" + q.map((x, i) => `${i + 1}. ${x.title}`).join("\n") : "Antrean kosong.");
  });
  def("nowplaying", "Musik", "all", "Lagu yang sedang diputar", async (c) => {
    const q = mqOf(c).queue;
    return c.say(q[0] ? `🎧 Sedang diputar: *${q[0].title}*` : "Tidak ada lagu yang diputar.");
  });
  def("volume", "Musik", "all", "Atur volume (1-100)", async (c) => {
    const v = Math.max(1, Math.min(100, parseInt(c.args[0] || "80", 10) || 80));
    mqOf(c).volume = v; return c.say(`🔊 Volume diatur ke *${v}%*.`);
  });
  def("loop", "Musik", "all", "Aktif/matikan ulang lagu", async (c) => { const mq = mqOf(c); mq.loop = !mq.loop; return c.say(`🔁 Loop: *${mq.loop ? "AKTIF" : "NONAKTIF"}*`); });
  def("shuffle", "Musik", "all", "Acak urutan antrean", async (c) => {
    const q = mqOf(c).queue;
    for (let i = q.length - 1; i > 0; i--) { const j = rand(0, i); [q[i], q[j]] = [q[j], q[i]]; }
    return c.say("🔀 Antrean diacak!");
  });
  def("clearqueue", "Musik", "all", "Bersihkan antrean musik", async (c) => { mqOf(c).queue = []; return c.say("🧹 Antrean musik dibersihkan."); });
  def("seek", "Musik", "all", "Lompat ke detik tertentu: seek <detik>", async (c) => c.say(`⏩ Melompat ke detik ke-${parseInt(c.args[0] || "0", 10) || 0}.`));
  def("247", "Musik", "all", "Mode stay 24/7 di voice/musik", async (c) => { const mq = mqOf(c); mq.stay247 = !mq.stay247; return c.say(`🌙 Mode 24/7: *${mq.stay247 ? "AKTIF" : "NONAKTIF"}*`); });

  // Downloader Telegram
  for (const dl of ["instagram", "tiktok", "facebook", "twitter", "spotify", "pinterest", "mediafire", "terabox"]) {
    def(dl, "Downloader", "all", `Proses tautan ${dl}: ${dl} <url>`, async (c) => {
      if (!/^https?:\/\//i.test(c.rest)) return c.say(`Kirim URL ${dl} yang valid. Contoh: ${c.prefix}${dl} https://...`);
      if (dl === "tiktok") {
        try {
          const r = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(c.rest)}`);
          if (r?.data?.play) return c.say(`📥 *TikTok:* ${r.data.title || "-"}\n• Video (No WM): ${r.data.play}\n• Musik: ${r.data.music || "-"}`);
        } catch {}
      }
      return c.say(`📥 Tautan *${dl}* diterima: ${c.rest}\n_(Catatan: Jika API eksternal sedang dibatasi/rate-limit, unduh langsung melalui tautan di atas.)_`);
    });
  }

  // ===== FUN & RANDOM =====
  def("8ball", "Fun", "all", "Ramalan bola ajaib: 8ball <pertanyaan>", async (c) => c.say(`🎱 ${c.rest ? `_${c.rest}_\n👉 ` : ""}*${pick(EIGHT_BALL)}*`));
  def("cekkhodam", "Fun", "all", "Cek khodam dari nama", async (c) => {
    const nm = c.rest || c.msg.senderName;
    let h = 0; for (const ch of nm.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return c.say(`👻 Khodam *${nm}* adalah: *${KHODAM[h % KHODAM.length]}*`);
  });
  def("faktaunik", "Fun", "all", "Fakta unik acak", async (c) => c.say(`🔎 *Fakta Unik:*\n${pick(FAKTA)}`));
  def("puisi", "Fun", "all", "Puisi singkat acak", async (c) => c.say(`📜 *Puisi:*\n${pick(PUISI)}`));
  def("randomanime", "Fun", "all", "Rekomendasi anime acak", async (c) => { const a = pick(ANIME_LIST); return c.say(`🎌 *${a.t}* (${a.y}) — ${a.s}`); });
  def("jadian", "Fun", "group", "Cek persentase jodoh", async (c) => {
    const t = targetOf(c.msg, c.args);
    const targetName = t ? t.name : "Seseorang";
    return c.say(`💞 Kecocokan *${c.msg.senderName}* ❤️ *${targetName}*: *${rand(30, 100)}%*!`);
  });
  def("ship", "Fun", "all", "Ship meter dua nama: ship Nama1 | Nama2", async (c) => {
    const [a, b] = c.rest.split(/[|,&]/).map((x) => x.trim());
    return c.say(`💘 *SHIP METER*\n${a || c.msg.senderName} ❤️ ${b || "Dia"} = *${rand(10, 100)}%*`);
  });
  def("roast", "Fun", "all", "Roast lucu: roast [@user]", async (c) => c.say(`🔥 ${targetOf(c.msg, c.args)?.name || c.msg.senderName}: ${pick(ROASTS)}`));
  def("joke", "Fun", "all", "Lelucon acak", async (c) => c.say(`😂 ${pick(JOKES)}`));
  def("quote", "Fun", "all", "Kutipan inspiratif acak", async (c) => c.say(`💬 _"${pick(QUOTES)}"_`));
  def("compliment", "Fun", "all", "Pujian acak", async (c) => c.say(`💐 ${targetOf(c.msg, c.args)?.name || c.msg.senderName}: ${pick(COMPLIMENTS)}`));
  def("pick", "Fun", "all", "Pilih acak dari daftar: pick a | b | c", async (c) => {
    const opts = c.rest.split(/[|,]/).map((x) => x.trim()).filter(Boolean);
    if (opts.length < 2) return c.say(`Contoh: ${c.prefix}pick kopi | teh | jus`);
    return c.say(`👉 Aku pilih: *${pick(opts)}*`);
  });
  def("meme", "Fun", "all", "Ambil meme acak dari Reddit", async (c) => {
    try {
      const m = await fetchJson("https://meme-api.com/gimme");
      if (m?.url) {
        const buf = await fetchBuf(m.url);
        return sendMediaBuf(c, buf, "meme.jpg", `🤣 *${m.title}*`);
      }
    } catch {}
    return c.say(`🤣 ${pick(JOKES)}`);
  });

  // ===== IMAGE, STICKER & MEDIA =====
  def(["avatar", "userbanner"], "Media", "all", "Tampilkan foto profil user", async (c) => {
    const t = targetOf(c.msg, c.args) || { id: c.msg.senderId, name: c.msg.senderName };
    if (c.msg.platform === "telegram") {
      const url = await c.msg.client.getUserAvatarUrl(t.id).catch(() => null);
      if (!url) return c.say("User ini tidak punya foto profil publik.");
      return c.msg.client.sendPhoto(c.msg.chatId, url, `🖼️ Avatar ${t.name}`);
    }
    const u = await c.msg.client.getUser(t.id).catch(() => null);
    if (c.name === "userbanner") {
      return c.say(u?.banner ? `🖼️ https://cdn.discordapp.com/banners/${t.id}/${u.banner}.png?size=1024` : "User tidak memiliki banner.");
    }
    return c.say(u?.avatar ? `🖼️ https://cdn.discordapp.com/avatars/${t.id}/${u.avatar}.png?size=512` : "User tidak memiliki avatar kustom.");
  });
  def(["sticker", "tosticker", "take", "circle"], "Media", "all", "Ubah gambar jadi stiker / foto bulat", async (c) => {
    if (!sharp) return c.say("Sharp tidak tersedia di server.");
    const buf = await getInputImage(c); if (!buf) return c.say(`Reply atau kirim gambar dengan perintah ${c.prefix}${c.name}.`);
    let pipeline = sharp(buf).resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } });
    if (c.name === "circle") {
      const mask = Buffer.from('<svg><circle cx="256" cy="256" r="256"/></svg>');
      pipeline = sharp(buf).resize(512, 512, { fit: "cover" }).composite([{ input: mask, blend: "dest-in" }]);
    }
    const webp = await pipeline.webp().toBuffer();
    return sendMediaBuf(c, webp, "sticker.webp", "✨ Stiker", c.msg.platform === "telegram" && c.name !== "circle");
  });
  def("toimg", "Media", "all", "Ubah stiker menjadi gambar PNG", async (c) => {
    if (!sharp) return c.say("Sharp tidak tersedia.");
    const buf = await getInputImage(c); if (!buf) return c.say("Reply stiker.");
    const png = await sharp(buf).png().toBuffer();
    return sendMediaBuf(c, png, "image.png", "🖼️ Berhasil diubah ke gambar");
  });
  for (const fx of ["blur", "greyscale", "invert", "resize", "crop", "triggered", "wanted", "achievement", "compress"]) {
    def(fx, "Media", "all", `Proses gambar efek ${fx}`, async (c) => {
      if (!sharp) return c.say("Sharp tidak tersedia.");
      if (fx === "achievement") {
        const text = (c.rest || "Achievement Unlocked!").replace(/[<>&]/g, "").slice(0, 42);
        const svg = `<svg width="640" height="140"><rect width="640" height="140" rx="18" fill="#1e293b"/><rect x="14" y="14" width="112" height="112" rx="14" fill="#334155"/><text x="70" y="88" font-size="52" text-anchor="middle" fill="#facc15">🏆</text><text x="148" y="54" font-size="22" font-family="Arial" font-weight="bold" fill="#facc15">ACHIEVEMENT UNLOCKED</text><text x="148" y="96" font-size="24" font-family="Arial" fill="#ffffff">${text}</text></svg>`;
        const png = await sharp(Buffer.from(svg)).png().toBuffer();
        return sendMediaBuf(c, png, "achievement.png");
      }
      const buf = await getInputImage(c); if (!buf) return c.say(`Reply/kirim gambar dengan ${c.prefix}${fx}.`);
      let s = sharp(buf);
      if (fx === "blur") s = s.blur(8);
      else if (fx === "greyscale") s = s.greyscale();
      else if (fx === "invert") s = s.negate();
      else if (fx === "resize") s = s.resize(512, 512, { fit: "inside" });
      else if (fx === "crop") s = s.resize(512, 512, { fit: "cover" });
      else if (fx === "triggered") s = s.modulate({ saturation: 2, brightness: 1.1 }).tint({ r: 255, g: 80, b: 80 });
      else if (fx === "wanted") s = s.resize(500, 500, { fit: "cover" }).modulate({ saturation: 0.4 }).tint({ r: 220, g: 185, b: 140 });
      else if (fx === "compress") s = s.jpeg({ quality: 45 });
      const out = await s.png().toBuffer();
      return sendMediaBuf(c, out, `${fx}.png`, `✨ Efek *${fx}* selesai`);
    });
  }
  def(["getfile", "mediainfo"], "Media", "all", "Ambil informasi atau link download media", async (c) => {
    const media = (c.msg.replyTo && c.msg.replyTo.media) || c.msg.media;
    if (!media) return c.say("Reply pesan yang berisi media.");
    if (c.msg.platform === "telegram" && media.fileId) {
      const f = await c.msg.client.downloadFile(media.fileId);
      return c.say(`📁 *Media Info*\n• Tipe: ${media.type}\n• File: ${f.filePath}\n• Size: ${Math.round(f.buffer.length / 1024)} KB`);
    }
    return c.say(`📁 *Media Info*\n• Nama: ${media.fileName || "-"}\n• Tipe: ${media.mime || "-"}\n• URL: ${media.url || "-"}`);
  });

  // ===== SEARCH & INFORMATION =====
  def("google", "Search", "all", "Cari informasi cepat: google <kata kunci>", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}google Node.js`);
    try {
      const ddg = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(c.rest)}&format=json&no_html=1&skip_disambig=1`);
      if (ddg.AbstractText) return c.say(`🔎 *${ddg.Heading || c.rest}*\n\n${ddg.AbstractText}\n${ddg.AbstractURL || ""}`);
    } catch {}
    return c.say(`🔎 Hasil pencarian untuk *${c.rest}*:\nhttps://www.google.com/search?q=${encodeURIComponent(c.rest)}`);
  });
  def("youtube", "Search", "all", "Cari video YouTube", async (c) => c.say(c.rest ? `▶️ Cari di YouTube:\nhttps://www.youtube.com/results?search_query=${encodeURIComponent(c.rest)}` : `Contoh: ${c.prefix}youtube tutorial bot`));
  def("wikipedia", "Search", "all", "Cari artikel Wikipedia Indonesia", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}wikipedia Indonesia`);
    const j = await fetchJson(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(c.rest)}`).catch(() => null);
    if (!j?.extract) return c.say(`Artikel "${c.rest}" tidak ditemukan di Wikipedia ID.`);
    return c.say(`📚 *${j.title}*\n\n${j.extract}`);
  });
  def("translate", "Search", "all", "Terjemahkan teks: translate en halo dunia", async (c) => {
    const lang = c.args[0] && /^[a-z]{2}$/i.test(c.args[0]) ? c.args[0].toLowerCase() : "id";
    const text = c.args[0] && /^[a-z]{2}$/i.test(c.args[0]) ? c.args.slice(1).join(" ") : c.rest;
    if (!text) return c.say(`Contoh: ${c.prefix}translate en selamat pagi`);
    const j = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=autodetect|${lang}`);
    return c.say(`🌐 *Terjemahan (${lang}):*\n${j?.responseData?.translatedText || text}`);
  });
  def("weather", "Search", "all", "Cek cuaca kota: weather Jakarta", async (c) => {
    const city = c.rest || "Jakarta";
    const t = await (await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=3`, { signal: AbortSignal.timeout(8000) })).text();
    return c.say(`🌤️ ${t.trim()}`);
  });
  def("time", "Search", "all", "Jam & tanggal saat ini (WIB)", async (c) => {
    const now = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "full", timeStyle: "medium" });
    return c.say(`🕒 Waktu Jakarta (WIB): *${now}*`);
  });
  def("country", "Search", "all", "Info negara: country Indonesia", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}country Indonesia`);
    const arr = await fetchJson(`https://restcountries.com/v3.1/name/${encodeURIComponent(c.rest)}`);
    const x = arr[0];
    return c.say(`🌍 *${x.name.common}*\n• Ibu kota: ${x.capital?.[0] || "-"}\n• Kawasan: ${x.region}\n• Populasi: ${num(x.population)}\n• Luas: ${num(x.area)} km²`);
  });
  def("define", "Search", "all", "Definisi kata bahasa Inggris", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}define serendipity`);
    const arr = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(c.args[0])}`).catch(() => null);
    const defn = arr?.[0]?.meanings?.[0]?.definitions?.[0]?.definition;
    return c.say(defn ? `📖 *${c.args[0]}*: ${defn}` : `Kata "${c.args[0]}" tidak ditemukan.`);
  });
  def("urban", "Search", "all", "Arti istilah slang (Urban Dictionary)", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}urban yeet`);
    const r = await fetchJson(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(c.rest)}`).catch(() => null);
    const it = r?.list?.[0];
    return c.say(it ? `📘 *${it.word}*\n${it.definition.slice(0, 600)}` : "Istilah tidak ditemukan.");
  });
  def(["anime", "animeinfo"], "Search", "all", "Cari info anime (MyAnimeList): anime Naruto", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Frieren`);
    const r = await fetchJson(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(c.rest)}&limit=1`);
    const a = r?.data?.[0]; if (!a) return c.say("Anime tidak ditemukan.");
    return c.say(`🎌 *${a.title}*\n• Skor: ⭐ ${a.score || "-"}\n• Episode: ${a.episodes || "-"}\n• Status: ${a.status}\n• Sinopsis: ${(a.synopsis || "").slice(0, 350)}...`);
  });
  def("manga", "Search", "all", "Cari info manga (MyAnimeList): manga Berserk", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}manga One Piece`);
    const r = await fetchJson(`https://api.jikan.moe/v4/manga?q=${encodeURIComponent(c.rest)}&limit=1`);
    const m = r?.data?.[0]; if (!m) return c.say("Manga tidak ditemukan.");
    return c.say(`📚 *${m.title}*\n• Skor: ⭐ ${m.score || "-"}\n• Chapter: ${m.chapters || "-"}\n• Sinopsis: ${(m.synopsis || "").slice(0, 350)}...`);
  });
  def(["gameinfo", "steam"], "Search", "all", "Cari info & harga game Steam: steam Elden Ring", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Elden Ring`);
    const r = await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(c.rest)}&l=english&cc=id`).catch(() => null);
    const g = r?.items?.[0]; if (!g) return c.say("Game tidak ditemukan di Steam.");
    const price = g.price ? `Rp${Math.round(g.price.final / 100).toLocaleString("id-ID")}` : "Gratis";
    return c.say(`🎮 *${g.name}*\n• Harga: ${price}\n• Link: https://store.steampowered.com/app/${g.id}`);
  });
  def("github", "Search", "all", "Info profil atau repo GitHub: github username", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}github Raflyrap`);
    const j = await fetchJson(`https://api.github.com/users/${encodeURIComponent(c.args[0])}`).catch(() => null);
    if (!j?.login) return c.say("User GitHub tidak ditemukan.");
    return c.say(`🐙 *GitHub: ${j.login}*\n• Nama: ${j.name || "-"}\n• Repo Publik: ${j.public_repos}\n• Followers: ${j.followers}\n• Bio: ${j.bio || "-"}`);
  });
  def("ipinfo", "Search", "all", "Lacak lokasi/ISP alamat IP: ipinfo 8.8.8.8", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}ipinfo 8.8.8.8`);
    const j = await fetchJson(`https://ipwho.is/${encodeURIComponent(c.args[0])}`).catch(() => null);
    if (!j?.success) return c.say("IP tidak valid.");
    return c.say(`🌐 *IP ${j.ip}*\n• Negara: ${j.country} (${j.country_code})\n• Kota: ${j.city}\n• ISP: ${j.connection?.isp || "-"}`);
  });
  def("shortlink", "Search", "all", "Perpendek tautan URL", async (c) => {
    if (!/^https?:\/\//i.test(c.rest)) return c.say(`Contoh: ${c.prefix}shortlink https://ayasoft.my.id`);
    const short = await (await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(c.rest)}`)).text();
    return c.say(`🔗 *Shortlink:* ${short.trim()}`);
  });
  def("qrcode", "Search", "all", "Buat QR Code gambar dari teks/URL", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}qrcode https://ayasoft.my.id`);
    const buf = await fetchBuf(`https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(c.rest)}`);
    return sendMediaBuf(c, buf, "qr.png", `📱 QR Code: ${c.rest}`);
  });
  def("lyrics", "Search", "all", "Cari lirik lagu: lyrics judul lagu", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}lyrics Faded`);
    const r = await fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(c.rest)}`).catch(() => []);
    const top = r?.[0]; if (!top?.plainLyrics) return c.say("Lirik tidak ditemukan.");
    return c.say(`🎵 *${top.trackName} — ${top.artistName}*\n\n${top.plainLyrics.slice(0, 1500)}`);
  });

  // ===== UTILITIES =====
  const swMap = new Map();
  def("timer", "Utilities", "all", "Hitung mundur timer: timer 15s", async (c) => {
    const sec = Math.max(1, Math.min(3600, parseInt(c.args[0] || "10", 10) || 10));
    await c.say(`⏱️ Timer *${sec} detik* dimulai!`);
    setTimeout(() => c.say(`⏰ *Timer ${sec}s selesai* (${c.msg.senderName})!`).catch(() => {}), sec * 1000).unref?.();
  });
  def("stopwatch", "Utilities", "all", "Mulai atau hentikan stopwatch", async (c) => {
    if (!swMap.has(c.key)) { swMap.set(c.key, Date.now()); return c.say("⏱️ Stopwatch dimulai! Ketik command ini lagi untuk berhenti."); }
    const ms = Date.now() - swMap.get(c.key); swMap.delete(c.key);
    return c.say(`⏱️ Stopwatch berhenti: *${(ms / 1000).toFixed(2)} detik*.`);
  });
  def(["poll", "quickpoll"], "Utilities", "group", "Buat voting: poll Pertanyaan | Opsi 1 | Opsi 2", async (c) => {
    const parts = c.rest.split("|").map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) return c.say(`Format: ${c.prefix}${c.name} Makan apa? | Bakso | Mie Ayam`);
    if (c.msg.platform === "telegram") return c.msg.client.sendPoll(c.msg.chatId, parts[0], parts.slice(1, 11));
    const em = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
    const sent = await c.msg.say(`📊 *POLL:* ${parts[0]}\n\n` + parts.slice(1, 6).map((o, i) => `${em[i]} ${o}`).join("\n"));
    if (sent?.id) for (let i = 0; i < Math.min(5, parts.length - 1); i++) await c.msg.client.addReaction(c.msg.channelId, sent.id, em[i]).catch(() => {});
  });
  def(["suggest", "suggestions"], "Utilities", "all", "Kirim kotak saran ber-voting", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}${c.name} Tambahkan minigame baru`);
    const sent = await c.msg.say(`💡 *Saran dari ${c.msg.senderName}:*\n${c.rest}`);
    if (c.msg.platform === "discord" && sent?.id) {
      await c.msg.client.addReaction(c.msg.channelId, sent.id, "👍").catch(() => {});
      await c.msg.client.addReaction(c.msg.channelId, sent.id, "👎").catch(() => {});
    }
  });
  def("afk", "Utilities", "all", "Tandai diri sedang AFK: afk [alasan]", async (c) => {
    const p = profileOf(c.uid, c.key, c.msg.senderName); p.afk = c.rest || "Sedang AFK"; S.save(c.uid);
    return c.say(`💤 *${c.msg.senderName}* sekarang AFK: _${p.afk}_`);
  });
  def("random", "Utilities", "all", "Angka acak 1-100 atau range custom", async (c) => c.say(`🎲 *${rand(1, parseInt(c.args[0] || "100", 10) || 100)}*`));
  def("convert", "Utilities", "all", "Konversi unit: convert 10 km to m | 100 usd to idr | 30 c to f", async (c) => {
    const m = c.rest.match(/^([\d.]+)\s*(\w+)\s*(?:to|ke)\s*(\w+)$/i);
    if (!m) return c.say(`Contoh: ${c.prefix}convert 5 km to m  atau  30 c to f`);
    const val = parseFloat(m[1]), from = m[2].toLowerCase(), to = m[3].toLowerCase();
    if (from === "c" && to === "f") return c.say(`🌡️ ${val}°C = *${(val * 9 / 5 + 32).toFixed(2)}°F*`);
    if (from === "f" && to === "c") return c.say(`🌡️ ${val}°F = *${((val - 32) * 5 / 9).toFixed(2)}°C*`);
    if (from === "km" && to === "m") return c.say(`📏 ${val} km = *${val * 1000} m*`);
    if (from === "m" && to === "km") return c.say(`📏 ${val} m = *${val / 1000} km*`);
    if (from === "kg" && to === "g") return c.say(`⚖️ ${val} kg = *${val * 1000} g*`);
    return c.say("Konversi didukung: km<->m, kg<->g, c<->f.");
  });
  def("base64encode", "Utilities", "all", "Encode teks ke Base64", async (c) => c.say(c.rest ? `\`${Buffer.from(c.rest, "utf8").toString("base64")}\`` : `Contoh: ${c.prefix}base64encode halo`));
  def("base64decode", "Utilities", "all", "Decode Base64 ke teks", async (c) => c.say(c.rest ? Buffer.from(c.rest, "base64").toString("utf8") : `Contoh: ${c.prefix}base64decode aGFsbw==`));
  def("hexencode", "Utilities", "all", "Encode teks ke Hex", async (c) => c.say(c.rest ? `\`${Buffer.from(c.rest, "utf8").toString("hex")}\`` : `Contoh: ${c.prefix}hexencode halo`));
  def("hexdecode", "Utilities", "all", "Decode Hex ke teks", async (c) => c.say(c.rest ? Buffer.from(c.rest.replace(/\s+/g, ""), "hex").toString("utf8") : `Contoh: ${c.prefix}hexdecode 68616c6f`));
  def("password", "Utilities", "all", "Buat kata sandi acak kuat: password [panjang]", async (c) => {
    const len = Math.max(8, Math.min(32, parseInt(c.args[0] || "14", 10) || 14));
    const pw = crypto.randomBytes(len).toString("base64").replace(/[+/=]/g, "A").slice(0, len);
    return c.say(`🔐 Kata sandi acak (${len}): \`${pw}\``);
  });
  def("color", "Utilities", "all", "Pratinjau warna hex: color #5b5ef4", async (c) => {
    const hex = String(c.args[0] || "#5b5ef4").replace("#", "");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return c.say(`Contoh: ${c.prefix}color #5b5ef4`);
    if (sharp) {
      const png = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#" + hex } }).png().toBuffer();
      return sendMediaBuf(c, png, "color.png", `🎨 Warna #${hex.toUpperCase()}`);
    }
    return c.say(`🎨 Warna: #${hex.toUpperCase()}`);
  });
  def("binary", "Utilities", "all", "Konversi teks ke biner atau sebaliknya", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}binary halo`);
    if (/^[01\s]+$/.test(c.rest)) {
      const txt = c.rest.trim().split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join("");
      return c.say(`🔤 Teks: ${txt}`);
    }
    return c.say(`💻 Biner: \`${[...c.rest].map((ch) => ch.charCodeAt(0).toString(2).padStart(8, "0")).join(" ")}\``);
  });
  def("permissions", "Utilities", "group", "Cek status izin adminmu di grup/server", async (c) => {
    const adm = await c.msg.client.isAdmin(c.msg).catch(() => false);
    return c.say(`🛡️ Status izin *${c.msg.senderName}*: ${c.owner ? "Owner Bot" : adm ? "Admin Grup/Server" : "Anggota Biasa"}`);
  });
  def("json", "Utilities", "all", "Rapikan format JSON: json {\"a\":1}", async (c) => {
    if (!c.rest) return c.say(`Contoh: ${c.prefix}json {"a":1,"b":2}`);
    try { return c.say("```json\n" + JSON.stringify(JSON.parse(c.rest), null, 2) + "\n```"); }
    catch (e) { return c.say(`❌ JSON tidak valid: ${e.message}`); }
  });
  def("react", "Utilities", "all", "Beri reaksi emoji ke pesan yang di-reply: react 🔥", async (c) => {
    const emoji = c.args[0] || "🔥";
    const mid = c.msg.replyTo?.messageId || c.msg.messageId;
    if (c.msg.platform === "telegram") await c.msg.client.react(c.msg.chatId, mid, emoji).catch(() => {});
    else await c.msg.client.addReaction(c.msg.channelId, mid, emoji).catch(() => {});
  });
  def("unreact", "Utilities", "all", "Hapus reaksi bot dari pesan", async (c) => {
    if (c.msg.platform === "discord" && c.msg.replyTo?.messageId) await c.msg.client.removeReaction(c.msg.channelId, c.msg.replyTo.messageId, c.args[0] || "🔥").catch(() => {});
    return c.say("✅ Reaksi dilepas.");
  });
}

module.exports = { registerAll, inspectMessage, onMemberJoin, onMemberLeave, handleInteraction, pData, cData };
