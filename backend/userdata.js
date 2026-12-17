// Data bot per user: pengaturan config, pesan (mess), override command, menu, dan log statistik.
const fs = require("fs");
const path = require("path");

const { DATA_DIR } = require("./config");
const DATA_ROOT = path.join(DATA_DIR, "users");
const DEFAULTS = require("./defaults.json");

const DEFAULT_SETTINGS = {
  botName: "Aya Bot",
  packname: "AyaSoft",
  author: "Aya Team",
  footer: "",
  limitDaily: 100,
  balancePerLimit: 100,
  transferTax: 5,               // pajak transfer balance, dalam persen
  prefixMode: "multi",          // multi | single | none
  prefixChars: "!#$./?",
  owners: [],                   // [{ name, phone }] maks 5
  autoread: false,              // bot membaca semua pesan
  autotyping: false,            // bot menampilkan status mengetik
  anticall: false,              // bot menolak panggilan masuk
  joinOn: false,
  joinId: "",
  joinCooldown: 0,
  joinNoCache: false,
  joinPrivOnly: false,
  joinBypassPremium: false,
  allow: { nOnline: false, nPremium: false, nGroup: false, nOwner: false },
  autostickerGroups: [],        // JID grup yang autosticker-nya aktif
  sewaRequired: true,           // command grup hanya jalan di grup yang masa sewanya aktif
  linkedPhone: "",              // nomor WhatsApp asli bot (diisi otomatis saat terhubung)
};

const dirOf = (uid) => path.join(DATA_ROOT, uid);
fs.mkdirSync(DATA_ROOT, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  const text = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    if (err.code === "EPERM" || err.code === "EBUSY") {
      fs.writeFileSync(file, text);
      try { fs.unlinkSync(tmp); } catch {}
    } else {
      throw err;
    }
  }
}

const _botCache = new Map();
function loadBot(uid) {
  if (_botCache.has(uid)) return _botCache.get(uid);
  const data = readJson(path.join(dirOf(uid), "bot.json"), {});
  _botCache.set(uid, data);
  return data;
}
function saveBot(uid, data) {
  _botCache.set(uid, data);
  writeJson(path.join(dirOf(uid), "bot.json"), data);
}

// Status jalan bot (agar bisa dinyalakan lagi otomatis setelah server restart).
function getRunning(uid) {
  return !!loadBot(uid).running;
}
// Waktu mulai sesi bot yang sedang berjalan. Tetap ada saat server/panel restart,
// dan dihapus hanya saat user menghentikan atau keluar dari bot (lihat server.js).
function getSessionStart(uid) {
  return loadBot(uid).sessionStartedAt || 0;
}
function setSessionStart(uid, ts) {
  const bot = loadBot(uid);
  if (ts) bot.sessionStartedAt = ts;
  else delete bot.sessionStartedAt;
  saveBot(uid, bot);
}
function setRunning(uid, value) {
  const bot = loadBot(uid);
  bot.running = !!value;
  saveBot(uid, bot);
}

// ---------- Config ----------
function getSettings(uid) {
  const s = { ...DEFAULT_SETTINGS, ...(loadBot(uid).settings || {}) };
  // Batasi limit harian sesuai paket pemilik bot (Free/Nitro), termasuk setelah paket habis.
  try {
    const auth = require("./auth");
    const cap = auth.maxLimitDaily(auth.findUserById(uid));
    if (s.limitDaily > cap) s.limitDaily = cap;
  } catch {}
  return s;
}
function setSettings(uid, patch) {
  const bot = loadBot(uid);
  bot.settings = { ...getSettings(uid), ...patch };
  saveBot(uid, bot);
  return bot.settings;
}

// ---------- Mess ----------
function getMess(uid) {
  const saved = { ...(loadBot(uid).mess || {}) };
  // Pesan sewaEnd lama menulis nomor owner langsung; pakai default ({ownerList}) agar ikut daftar owner.
  if (typeof saved.sewaEnd === "string" && saved.sewaEnd.includes("+6289581093901 wa owner")) delete saved.sewaEnd;
  return { ...DEFAULTS.mess, ...saved };
}
function setMess(uid, patch) {
  const bot = loadBot(uid);
  const known = Object.keys(DEFAULTS.mess);
  bot.mess = { ...(bot.mess || {}) };
  for (const k of known) if (typeof patch[k] === "string") bot.mess[k] = patch[k].slice(0, 2000);
  saveBot(uid, bot);
  return getMess(uid);
}

// ---------- Command yang sudah dihapus dari bawaan ----------
// Dibersihkan dari data tersimpan (menu dan override) supaya tidak muncul lagi di bot yang sudah berjalan.
const REMOVED_COMMANDS = new Set(["banchat", "dungeon", "bingung", "ceknomor"]);
const REMOVED_LINE = new RegExp(`^\\|➤ \\{prefix\\}(${[...REMOVED_COMMANDS].join("|")})\\s*$`, "i");
function pruneMenuText(text) {
  return String(text).split("\n").filter((line) => !REMOVED_LINE.test(line)).join("\n");
}

// ---------- Commands ----------
function defaultCommands() {
  return DEFAULTS.commands.map((c) => JSON.parse(JSON.stringify(c)));
}
// Pengaturan command dipisah per platform. WhatsApp tetap memakai field lama "commandOverrides";
// Telegram dan Discord punya salinan sendiri di "commandOverridesByPlatform". Saat pertama kali dibaca,
// salinan itu diisi dari pengaturan WhatsApp yang berlaku saat ini, jadi perilaku tidak berubah sampai diedit.
const CMD_PLATFORMS = ["whatsapp", "telegram", "discord"];
const cmdPlatform = (p) => (p === "telegram" || p === "discord" ? p : "whatsapp");
function pruneOverrides(ov) {
  const out = { ...(ov || {}) };
  for (const name of REMOVED_COMMANDS) delete out[name];
  return out;
}
function getCommandOverrides(uid, platform) {
  const plat = cmdPlatform(platform);
  const bot = loadBot(uid);
  if (plat === "whatsapp") return pruneOverrides(bot.commandOverrides);
  const by = bot.commandOverridesByPlatform || {};
  if (!by[plat]) {
    by[plat] = JSON.parse(JSON.stringify(pruneOverrides(bot.commandOverrides)));
    bot.commandOverridesByPlatform = by;
    saveBot(uid, bot);
  }
  return pruneOverrides(by[plat]);
}
function getCommands(uid, platform) {
  const ov = getCommandOverrides(uid, platform);
  return defaultCommands().map((c) => ({ ...c, ...(ov[c.name] || {}) }));
}
function setCommandOverride(uid, name, fields, platform) {
  const plat = cmdPlatform(platform);
  const def = DEFAULTS.commands.find((c) => c.name === name);
  if (!def) return null;
  const current = getCommandOverrides(uid, plat); // memastikan salinan platform sudah terisi
  const bot = loadBot(uid);
  const ov = { ...current };
  const clean = {};
  for (const k of ["limit", "level", "cd"]) {
    if (fields[k] !== undefined) clean[k] = Math.max(0, parseInt(fields[k], 10) || 0);
  }
  if (typeof fields.active === "boolean") clean.active = fields.active;
  if (Array.isArray(fields.aliases)) clean.aliases = fields.aliases.map(String).slice(0, 20);
  if (Array.isArray(fields.cons)) clean.cons = fields.cons.map(String);
  // Simpan hanya yang berbeda dari bawaan.
  const diff = {};
  for (const k of Object.keys(clean)) {
    if (JSON.stringify(clean[k]) !== JSON.stringify(def[k])) diff[k] = clean[k];
  }
  // Nilai yang kembali sama dengan bawaan dihapus dari override.
  const merged = { ...(ov[name] || {}) };
  for (const k of Object.keys(clean)) delete merged[k];
  Object.assign(merged, diff);
  if (Object.keys(merged).length) ov[name] = merged;
  else delete ov[name];
  if (plat === "whatsapp") bot.commandOverrides = ov;
  else bot.commandOverridesByPlatform = { ...(bot.commandOverridesByPlatform || {}), [plat]: ov };
  saveBot(uid, bot);
  return getCommands(uid, plat).find((c) => c.name === name);
}
function resetCommandOverrides(uid, platform) {
  const plat = cmdPlatform(platform);
  const bot = loadBot(uid);
  if (plat === "whatsapp") bot.commandOverrides = {};
  else bot.commandOverridesByPlatform = { ...(bot.commandOverridesByPlatform || {}), [plat]: {} };
  saveBot(uid, bot);
}

// ---------- Menu ----------
// Telegram dan Discord punya teks menu sendiri (plain text, tanpa tipe/gambar/tombol).
// WhatsApp tetap memakai field "menu" yang lama.
const BOT_MENU_PLATFORMS = ["telegram", "discord"];
// Menu default Telegram & Discord: seluruh command yang aktif di tiap platform (lihat multibot/core.js).
const TELEGRAM_MENU_DEFAULT = `╭─❖ {namebot} ❖
│ Platform : Telegram
│ Server   : ayasoft.my.id
│ Halo {pushname}, {ucapan}!
│ Status   : {status}
│ Balance  : {balance}
│ Level    : {level}
│ Runtime  : {runtime}
╰──────────────

┌──────⌈ GENERAL ⌋
|➤ {prefix}start
|➤ {prefix}help
|➤ {prefix}menu
|➤ {prefix}ping
|➤ {prefix}botinfo
|➤ {prefix}owner
|➤ {prefix}about
|➤ {prefix}version
|➤ {prefix}uptime
|➤ {prefix}stats
|➤ {prefix}report
|➤ {prefix}feedback
└──────────────

┌──────⌈ GROUP ADMIN ⌋
|➤ {prefix}ban
|➤ {prefix}unban
|➤ {prefix}kick
|➤ {prefix}mute
|➤ {prefix}unmute
|➤ {prefix}restrict
|➤ {prefix}unrestrict
|➤ {prefix}promote
|➤ {prefix}demote
|➤ {prefix}warn
|➤ {prefix}unwarn
|➤ {prefix}warnings
|➤ {prefix}resetwarn
|➤ {prefix}purge
|➤ {prefix}pin
|➤ {prefix}unpin
|➤ {prefix}lock
|➤ {prefix}unlock
|➤ {prefix}slowmode
|➤ {prefix}adminlist
|➤ {prefix}invitelink
└──────────────

┌──────⌈ SECURITY & ANTI-SPAM ⌋
|➤ {prefix}antilink
|➤ {prefix}antiflood
|➤ {prefix}antiforward
|➤ {prefix}antibot
|➤ {prefix}antiraid
|➤ {prefix}antimention
|➤ {prefix}captcha
|➤ {prefix}verify
|➤ {prefix}lockdown
|➤ {prefix}unlockdown
|➤ {prefix}allowlink
|➤ {prefix}blocklink
|➤ {prefix}whitelist
|➤ {prefix}blacklist
|➤ {prefix}security
└──────────────

┌──────⌈ WELCOME & GROUP ⌋
|➤ {prefix}welcome
|➤ {prefix}setwelcome
|➤ {prefix}goodbye
|➤ {prefix}setgoodbye
|➤ {prefix}rules
|➤ {prefix}setrules
|➤ {prefix}setdescription
|➤ {prefix}settitle
|➤ {prefix}groupinfo
|➤ {prefix}id
|➤ {prefix}members
|➤ {prefix}admins
|➤ {prefix}tagall
|➤ {prefix}leave
└──────────────

┌──────⌈ GAMES ⌋
|➤ {prefix}asahotak
|➤ {prefix}caklontong
|➤ {prefix}family100
|➤ {prefix}math
|➤ {prefix}suit
|➤ {prefix}tictactoe
|➤ {prefix}werewolf
|➤ {prefix}tebakbendera
|➤ {prefix}tebakemoji
|➤ {prefix}tebakkata
|➤ {prefix}tekateki
|➤ {prefix}susunkata
|➤ {prefix}susunkalimat
|➤ {prefix}susunlirik
|➤ {prefix}tebakbom
|➤ {prefix}truth
|➤ {prefix}dare
|➤ {prefix}hint
|➤ {prefix}nyerah
|➤ {prefix}quiz
|➤ {prefix}trivia
|➤ {prefix}wordle
|➤ {prefix}akinator
|➤ {prefix}connect4
|➤ {prefix}blackjack
|➤ {prefix}slots
|➤ {prefix}dice
|➤ {prefix}coinflip
|➤ {prefix}duel
|➤ {prefix}battle
└──────────────

┌──────⌈ ECONOMY & LEVELING ⌋
|➤ {prefix}balance
|➤ {prefix}daily
|➤ {prefix}weekly
|➤ {prefix}monthly
|➤ {prefix}work
|➤ {prefix}crime
|➤ {prefix}rob
|➤ {prefix}gamble
|➤ {prefix}deposit
|➤ {prefix}withdraw
|➤ {prefix}pay
|➤ {prefix}transfer
|➤ {prefix}shop
|➤ {prefix}buy
|➤ {prefix}sell
|➤ {prefix}inventory
|➤ {prefix}use
|➤ {prefix}quest
|➤ {prefix}achievements
|➤ {prefix}streak
|➤ {prefix}buylimit
|➤ {prefix}redeem
|➤ {prefix}level
|➤ {prefix}rank
|➤ {prefix}xp
|➤ {prefix}leaderboard
|➤ {prefix}topglobal
|➤ {prefix}topgroup
|➤ {prefix}levelrewards
|➤ {prefix}levelconfig
└──────────────

┌──────⌈ EVENT & FUN ⌋
|➤ {prefix}giveaway
|➤ {prefix}giveawayend
|➤ {prefix}giveawayreroll
|➤ {prefix}giveawaylist
|➤ {prefix}event
|➤ {prefix}eventcreate
|➤ {prefix}eventcancel
|➤ {prefix}eventlist
|➤ {prefix}countdown
|➤ {prefix}remindme
|➤ {prefix}schedule
|➤ {prefix}8ball
|➤ {prefix}apakah
|➤ {prefix}cekkhodam
|➤ {prefix}faktaunik
|➤ {prefix}jadian
|➤ {prefix}kapankah
|➤ {prefix}katabijak
|➤ {prefix}pantun
|➤ {prefix}puisi
|➤ {prefix}rate
|➤ {prefix}ship
|➤ {prefix}roast
|➤ {prefix}joke
|➤ {prefix}quote
|➤ {prefix}compliment
|➤ {prefix}randomnumber
|➤ {prefix}randomanime
|➤ {prefix}pick
└──────────────

┌──────⌈ MEDIA, SEARCH & DOWNLOADER ⌋
|➤ {prefix}sticker
|➤ {prefix}toimg
|➤ {prefix}tosticker
|➤ {prefix}take
|➤ {prefix}circle
|➤ {prefix}blur
|➤ {prefix}greyscale
|➤ {prefix}invert
|➤ {prefix}meme
|➤ {prefix}avatar
|➤ {prefix}getfile
|➤ {prefix}mediainfo
|➤ {prefix}compress
|➤ {prefix}google
|➤ {prefix}youtube
|➤ {prefix}wikipedia
|➤ {prefix}translate
|➤ {prefix}weather
|➤ {prefix}time
|➤ {prefix}country
|➤ {prefix}define
|➤ {prefix}lyrics
|➤ {prefix}anime
|➤ {prefix}manga
|➤ {prefix}animeinfo
|➤ {prefix}gameinfo
|➤ {prefix}github
|➤ {prefix}ipinfo
|➤ {prefix}shortlink
|➤ {prefix}qrcode
|➤ {prefix}instagram
|➤ {prefix}tiktok
|➤ {prefix}facebook
|➤ {prefix}twitter
|➤ {prefix}spotify
|➤ {prefix}pinterest
|➤ {prefix}mediafire
|➤ {prefix}terabox
|➤ {prefix}play
|➤ {prefix}song
|➤ {prefix}video
└──────────────

┌──────⌈ UTILITIES, SOCIAL, AI & SUPPORT ⌋
|➤ {prefix}calculator
|➤ {prefix}timer
|➤ {prefix}stopwatch
|➤ {prefix}poll
|➤ {prefix}choose
|➤ {prefix}random
|➤ {prefix}convert
|➤ {prefix}base64encode
|➤ {prefix}base64decode
|➤ {prefix}hexencode
|➤ {prefix}hexdecode
|➤ {prefix}password
|➤ {prefix}color
|➤ {prefix}binary
|➤ {prefix}json
|➤ {prefix}profile
|➤ {prefix}setprofile
|➤ {prefix}bio
|➤ {prefix}setbio
|➤ {prefix}marry
|➤ {prefix}divorce
|➤ {prefix}friend
|➤ {prefix}friends
|➤ {prefix}rep
|➤ {prefix}giverep
|➤ {prefix}confess
|➤ {prefix}anonymous
|➤ {prefix}relationship
|➤ {prefix}support
|➤ {prefix}ticket
|➤ {prefix}newticket
|➤ {prefix}closeticket
|➤ {prefix}mytickets
|➤ {prefix}suggest
|➤ {prefix}suggestions
|➤ {prefix}ai
|➤ {prefix}ask
|➤ {prefix}chat
|➤ {prefix}summarize
|➤ {prefix}rewrite
|➤ {prefix}describe
|➤ {prefix}code
|➤ {prefix}debug
|➤ {prefix}explain
|➤ {prefix}premium
|➤ {prefix}premiuminfo
|➤ {prefix}claim
|➤ {prefix}activate
|➤ {prefix}subscription
|➤ {prefix}premiumfeatures
|➤ {prefix}addpremium
|➤ {prefix}removepremium
|➤ {prefix}premiumlist
└──────────────

┌──────⌈ CUSTOM, LOGS & OWNER ⌋
|➤ {prefix}addcommand
|➤ {prefix}editcommand
|➤ {prefix}deletecommand
|➤ {prefix}listcommands
|➤ {prefix}commandinfo
|➤ {prefix}keywordtrigger
|➤ {prefix}triggerlist
|➤ {prefix}autoresponse
|➤ {prefix}autoforward
|➤ {prefix}autoreact
|➤ {prefix}filter
|➤ {prefix}filters
|➤ {prefix}setfilter
|➤ {prefix}delfilter
|➤ {prefix}logsetup
|➤ {prefix}logchannel
|➤ {prefix}adminlogs
|➤ {prefix}banlogs
|➤ {prefix}joinlogs
|➤ {prefix}leavelogs
|➤ {prefix}reportlogs
|➤ {prefix}botstats
|➤ {prefix}errors
|➤ {prefix}broadcast
|➤ {prefix}broadcastgroup
|➤ {prefix}reload
|➤ {prefix}restart
|➤ {prefix}shutdown
|➤ {prefix}setcommands
|➤ {prefix}sync
|➤ {prefix}blacklistuser
|➤ {prefix}unblacklistuser
|➤ {prefix}addowner
|➤ {prefix}removeowner
|➤ {prefix}addbalance
|➤ {prefix}removebalance
|➤ {prefix}setbalance
|➤ {prefix}resetbalance
|➤ {prefix}addxp
|➤ {prefix}removexp
|➤ {prefix}setxp
|➤ {prefix}addlevel
|➤ {prefix}resetlevel
|➤ {prefix}setname
|➤ {prefix}setavatar
|➤ {prefix}setstatus
|➤ {prefix}maintenance
|➤ {prefix}logs
|➤ {prefix}backup
|➤ {prefix}restore
└──────────────`;

const DISCORD_MENU_DEFAULT = `╭─❖ {namebot} ❖
│ Platform : Discord
│ Server   : ayasoft.my.id
│ Halo {pushname}, {ucapan}!
│ Status   : {status}
│ Balance  : {balance}
│ Level    : {level}
│ Runtime  : {runtime}
╰──────────────

┌──────⌈ GENERAL ⌋
|➤ {prefix}help
|➤ {prefix}menu
|➤ {prefix}ping
|➤ {prefix}botinfo
|➤ {prefix}invite
|➤ {prefix}support
|➤ {prefix}uptime
|➤ {prefix}latency
|➤ {prefix}stats
|➤ {prefix}changelog
|➤ {prefix}version
|➤ {prefix}owner
|➤ {prefix}report
|➤ {prefix}feedback
└──────────────

┌──────⌈ MODERATION & SECURITY ⌋
|➤ {prefix}ban
|➤ {prefix}unban
|➤ {prefix}kick
|➤ {prefix}softban
|➤ {prefix}tempban
|➤ {prefix}timeout
|➤ {prefix}untimeout
|➤ {prefix}mute
|➤ {prefix}unmute
|➤ {prefix}warn
|➤ {prefix}unwarn
|➤ {prefix}warnings
|➤ {prefix}clear
|➤ {prefix}purge
|➤ {prefix}slowmode
|➤ {prefix}lock
|➤ {prefix}unlock
|➤ {prefix}hide
|➤ {prefix}unhide
|➤ {prefix}nick
|➤ {prefix}role
|➤ {prefix}addrole
|➤ {prefix}removerole
|➤ {prefix}modlogs
|➤ {prefix}case
|➤ {prefix}antiraid
|➤ {prefix}antilink
|➤ {prefix}antiinvite
|➤ {prefix}anticaps
|➤ {prefix}antimention
|➤ {prefix}antiwebhook
|➤ {prefix}antibot
|➤ {prefix}verify
|➤ {prefix}lockdown
|➤ {prefix}joinprotection
|➤ {prefix}accountage
|➤ {prefix}raidstatus
|➤ {prefix}whitelist
|➤ {prefix}blacklist
|➤ {prefix}allowlink
|➤ {prefix}blocklink
└──────────────

┌──────⌈ WELCOME, SERVER & ROLES ⌋
|➤ {prefix}welcome
|➤ {prefix}goodbye
|➤ {prefix}setwelcome
|➤ {prefix}setgoodbye
|➤ {prefix}welcomechannel
|➤ {prefix}goodbyechannel
|➤ {prefix}autorole
|➤ {prefix}serverinfo
|➤ {prefix}servericon
|➤ {prefix}serverbanner
|➤ {prefix}channelinfo
|➤ {prefix}membercount
|➤ {prefix}botlist
|➤ {prefix}boosters
|➤ {prefix}serverstats
|➤ {prefix}createrole
|➤ {prefix}deleterole
|➤ {prefix}renamerole
|➤ {prefix}colorrole
|➤ {prefix}selfrole
|➤ {prefix}selfroles
|➤ {prefix}rolepanel
|➤ {prefix}rolebutton
|➤ {prefix}rolemenu
|➤ {prefix}giverole
|➤ {prefix}reactionrole
|➤ {prefix}rolelist
└──────────────

┌──────⌈ TICKET & ANALYTICS ⌋
|➤ {prefix}ticket
|➤ {prefix}ticketpanel
|➤ {prefix}ticketsetup
|➤ {prefix}ticketclose
|➤ {prefix}ticketreopen
|➤ {prefix}ticketclaim
|➤ {prefix}ticketadd
|➤ {prefix}ticketremove
|➤ {prefix}ticketrename
|➤ {prefix}tickettranscript
|➤ {prefix}ticketlogs
|➤ {prefix}ticketblacklist
|➤ {prefix}ticketrate
|➤ {prefix}joins
|➤ {prefix}leaves
|➤ {prefix}activity
|➤ {prefix}topchat
|➤ {prefix}topvoice
|➤ {prefix}topinvites
|➤ {prefix}invites
|➤ {prefix}inviter
|➤ {prefix}inviterank
|➤ {prefix}inviteleaderboard
|➤ {prefix}invitebonus
|➤ {prefix}invitesync
|➤ {prefix}invitesettings
|➤ {prefix}userinfo
|➤ {prefix}roleinfo
|➤ {prefix}auditlogs
└──────────────

┌──────⌈ GAMES & QUIZ ⌋
|➤ {prefix}asahotak
|➤ {prefix}caklontong
|➤ {prefix}family100
|➤ {prefix}math
|➤ {prefix}suit
|➤ {prefix}tictactoe
|➤ {prefix}werewolf
|➤ {prefix}tebakbendera
|➤ {prefix}tebakemoji
|➤ {prefix}tebakkata
|➤ {prefix}tekateki
|➤ {prefix}susunkata
|➤ {prefix}susunkalimat
|➤ {prefix}susunlirik
|➤ {prefix}tebakbom
|➤ {prefix}truth
|➤ {prefix}dare
|➤ {prefix}hint
|➤ {prefix}nyerah
|➤ {prefix}quiz
|➤ {prefix}trivia
|➤ {prefix}wordle
|➤ {prefix}akinator
|➤ {prefix}rps
|➤ {prefix}connect4
|➤ {prefix}2048
|➤ {prefix}blackjack
|➤ {prefix}slots
|➤ {prefix}dice
|➤ {prefix}coinflip
|➤ {prefix}duel
|➤ {prefix}battle
└──────────────

┌──────⌈ ECONOMY & LEVELING ⌋
|➤ {prefix}balance
|➤ {prefix}daily
|➤ {prefix}weekly
|➤ {prefix}monthly
|➤ {prefix}work
|➤ {prefix}crime
|➤ {prefix}rob
|➤ {prefix}gamble
|➤ {prefix}deposit
|➤ {prefix}withdraw
|➤ {prefix}pay
|➤ {prefix}transfer
|➤ {prefix}shop
|➤ {prefix}buy
|➤ {prefix}sell
|➤ {prefix}inventory
|➤ {prefix}use
|➤ {prefix}quest
|➤ {prefix}quests
|➤ {prefix}achievements
|➤ {prefix}streak
|➤ {prefix}buylimit
|➤ {prefix}redeem
|➤ {prefix}level
|➤ {prefix}rank
|➤ {prefix}xp
|➤ {prefix}leaderboard
|➤ {prefix}topglobal
|➤ {prefix}topserver
|➤ {prefix}levelrewards
|➤ {prefix}setlevelreward
|➤ {prefix}levelconfig
|➤ {prefix}xpconfig
└──────────────

┌──────⌈ SOCIAL, AI, EMBED & MUSIC ⌋
|➤ {prefix}profile
|➤ {prefix}setprofile
|➤ {prefix}bio
|➤ {prefix}setbio
|➤ {prefix}marry
|➤ {prefix}divorce
|➤ {prefix}friend
|➤ {prefix}friends
|➤ {prefix}rep
|➤ {prefix}giverep
|➤ {prefix}confess
|➤ {prefix}anonymous
|➤ {prefix}relationship
|➤ {prefix}ai
|➤ {prefix}ask
|➤ {prefix}chat
|➤ {prefix}summarize
|➤ {prefix}rewrite
|➤ {prefix}describe
|➤ {prefix}code
|➤ {prefix}debug
|➤ {prefix}explain
|➤ {prefix}embedcreate
|➤ {prefix}embededit
|➤ {prefix}embedpreview
|➤ {prefix}embedcolor
|➤ {prefix}announce
|➤ {prefix}say
|➤ {prefix}button
|➤ {prefix}buttonrole
|➤ {prefix}selectmenu
|➤ {prefix}autopublish
|➤ {prefix}join
|➤ {prefix}leave
|➤ {prefix}play
|➤ {prefix}pause
|➤ {prefix}resume
|➤ {prefix}skip
|➤ {prefix}stop
|➤ {prefix}queue
|➤ {prefix}nowplaying
|➤ {prefix}volume
|➤ {prefix}loop
|➤ {prefix}shuffle
|➤ {prefix}clearqueue
|➤ {prefix}seek
|➤ {prefix}lyrics
|➤ {prefix}247
└──────────────

┌──────⌈ GIVEAWAY, FUN, IMAGE, SEARCH & UTILS ⌋
|➤ {prefix}giveaway
|➤ {prefix}giveawaystart
|➤ {prefix}giveawayend
|➤ {prefix}giveawayreroll
|➤ {prefix}giveawaylist
|➤ {prefix}eventcreate
|➤ {prefix}eventedit
|➤ {prefix}eventcancel
|➤ {prefix}eventlist
|➤ {prefix}countdown
|➤ {prefix}remindme
|➤ {prefix}schedule
|➤ {prefix}8ball
|➤ {prefix}apakah
|➤ {prefix}cekkhodam
|➤ {prefix}faktaunik
|➤ {prefix}jadian
|➤ {prefix}kapankah
|➤ {prefix}katabijak
|➤ {prefix}pantun
|➤ {prefix}puisi
|➤ {prefix}rate
|➤ {prefix}ship
|➤ {prefix}roast
|➤ {prefix}joke
|➤ {prefix}meme
|➤ {prefix}quote
|➤ {prefix}compliment
|➤ {prefix}randomnumber
|➤ {prefix}randomanime
|➤ {prefix}pick
|➤ {prefix}avatar
|➤ {prefix}userbanner
|➤ {prefix}triggered
|➤ {prefix}blur
|➤ {prefix}greyscale
|➤ {prefix}invert
|➤ {prefix}resize
|➤ {prefix}crop
|➤ {prefix}achievement
|➤ {prefix}wanted
|➤ {prefix}google
|➤ {prefix}youtube
|➤ {prefix}wikipedia
|➤ {prefix}translate
|➤ {prefix}weather
|➤ {prefix}time
|➤ {prefix}country
|➤ {prefix}define
|➤ {prefix}urban
|➤ {prefix}anime
|➤ {prefix}manga
|➤ {prefix}animeinfo
|➤ {prefix}gameinfo
|➤ {prefix}steam
|➤ {prefix}github
|➤ {prefix}ipinfo
|➤ {prefix}shortlink
|➤ {prefix}qrcode
|➤ {prefix}calculator
|➤ {prefix}timer
|➤ {prefix}stopwatch
|➤ {prefix}poll
|➤ {prefix}quickpoll
|➤ {prefix}suggest
|➤ {prefix}afk
|➤ {prefix}choose
|➤ {prefix}random
|➤ {prefix}convert
|➤ {prefix}base64encode
|➤ {prefix}base64decode
|➤ {prefix}hexencode
|➤ {prefix}hexdecode
|➤ {prefix}password
|➤ {prefix}embed
|➤ {prefix}color
|➤ {prefix}binary
|➤ {prefix}permissions
└──────────────

┌──────⌈ PREMIUM, CUSTOM, LOGS & OWNER ⌋
|➤ {prefix}premium
|➤ {prefix}premiuminfo
|➤ {prefix}claim
|➤ {prefix}activate
|➤ {prefix}subscription
|➤ {prefix}premiumfeatures
|➤ {prefix}addpremium
|➤ {prefix}removepremium
|➤ {prefix}premiumlist
|➤ {prefix}customcommand
|➤ {prefix}addcommand
|➤ {prefix}editcommand
|➤ {prefix}deletecommand
|➤ {prefix}listcommands
|➤ {prefix}commandinfo
|➤ {prefix}autoresponse
|➤ {prefix}keywordtrigger
|➤ {prefix}triggerlist
|➤ {prefix}logsetup
|➤ {prefix}logchannel
|➤ {prefix}joinlogs
|➤ {prefix}leavelogs
|➤ {prefix}rolelogs
|➤ {prefix}voicelogs
|➤ {prefix}automod
|➤ {prefix}autoannounce
|➤ {prefix}autoreact
|➤ {prefix}cleanup
|➤ {prefix}reload
|➤ {prefix}restart
|➤ {prefix}shutdown
|➤ {prefix}synccommands
|➤ {prefix}blacklistuser
|➤ {prefix}unblacklistuser
|➤ {prefix}addowner
|➤ {prefix}removeowner
|➤ {prefix}addbalance
|➤ {prefix}removebalance
|➤ {prefix}setbalance
|➤ {prefix}resetbalance
|➤ {prefix}addxp
|➤ {prefix}removexp
|➤ {prefix}setxp
|➤ {prefix}addlevel
|➤ {prefix}removelevel
|➤ {prefix}resetlevel
|➤ {prefix}setstatus
|➤ {prefix}setactivity
|➤ {prefix}setavatar
|➤ {prefix}setbanner
|➤ {prefix}broadcast
|➤ {prefix}maintenance
|➤ {prefix}logs
|➤ {prefix}backup
|➤ {prefix}restore
└──────────────`;

function defaultPlatformMenu(platform) {
  return platform === "telegram" ? TELEGRAM_MENU_DEFAULT : DISCORD_MENU_DEFAULT;
}

function getMenu(uid, platform) {
  if (BOT_MENU_PLATFORMS.includes(platform)) {
    const pm = (loadBot(uid).platformMenus || {})[platform];
    return { text: pm && typeof pm.text === "string" ? pm.text.slice(0, 30000) : defaultPlatformMenu(platform), type: null };
  }
  const m = loadBot(uid).menu || {};
  return {
    text: typeof m.text === "string" ? pruneMenuText(m.text) : DEFAULTS.menuText,
    type: m.type || null,
  };
}
function setMenu(uid, patch, platform) {
  const bot = loadBot(uid);
  if (BOT_MENU_PLATFORMS.includes(platform)) {
    if (patch && patch.reset) {
      if (bot.platformMenus) delete bot.platformMenus[platform];
      saveBot(uid, bot);
      return { text: defaultPlatformMenu(platform), type: null };
    }
    const cur = getMenu(uid, platform);
    bot.platformMenus = { ...(bot.platformMenus || {}), [platform]: {
      text: typeof patch.text === "string" ? patch.text.slice(0, 30000) : cur.text,
    } };
    saveBot(uid, bot);
    return { text: bot.platformMenus[platform].text, type: null };
  }
  const cur = getMenu(uid);
  bot.menu = {
    text: typeof patch.text === "string" ? patch.text.slice(0, 30000) : cur.text,
    // "type" hanya diubah bila dikirim: simpan teks saja tidak menghapus tipe menu.
    type: "type" in patch ? (patch.type && typeof patch.type === "object" ? patch.type : null) : cur.type,
  };
  saveBot(uid, bot);
  return bot.menu;
}

// ---------- Statistik ----------
function appendStat(uid, row) {
  const file = path.join(dirOf(uid), "stats.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + "\n");
}
function readStats(uid, days) {
  const file = path.join(dirOf(uid), "stats.jsonl");
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { return []; }
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && r.t >= since);
}

module.exports = {
  DEFAULTS, DEFAULT_SETTINGS,
  getSettings, setSettings,
  getMess, setMess,
  getCommands, setCommandOverride, resetCommandOverrides, CMD_PLATFORMS,
  getMenu, setMenu,
  appendStat, readStats,
  dirOf, getRunning, setRunning, getCommandOverrides, getSessionStart, setSessionStart,
};
