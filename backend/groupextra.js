// Fitur grup tambahan: delete, grup, mute/unmute, antibadword/addbadword, antitoxic,
// antilinkch, poll, closetime/opentime, reminder/addreminder, addalarm.
// Data per bot di DATA_DIR/users/<uid>/groupextra.json:
//   { groups: { "<jid>": { muted, antibadword, antitoxic, antilinkch, badwords: [] } },
//     jobs: [ { id, type: "open"|"close"|"reminder"|"alarm", jid, at?, time?, text?, by?, lastRun? } ] }
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");
const U = require("./userdata");
const groupadmin = require("./groupadmin");

const ACTIONS = new Set([
  "delete", "grup", "mute", "unmute", "antibadword", "addbadword", "antitoxic",
  "antilinkch", "poll", "closetime", "opentime", "reminder", "addreminder", "addalarm",
]);
const TOGGLES = ["antibadword", "antitoxic", "antilinkch"];
const TOGGLE_LABEL = { antibadword: "Antibadword", antitoxic: "Antitoxic", antilinkch: "Antilinkch" };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WIB = 7 * HOUR;
const MAX_BADWORDS = 200;
const MAX_REMINDERS_PER_USER = 5;
const MAX_ALARMS = 10;
const MAX_SCHEDULE = 7 * DAY;
const STALE_JOB = 6 * HOUR;
const CHANNEL_RE = /whatsapp\.com\/channel\/[A-Za-z0-9]+/i;
const TOXIC = [
  "anjing", "bangsat", "bajingan", "kontol", "memek", "ngentot", "babi", "goblok", "tolol", "kampret",
  "brengsek", "jancok", "jancuk", "keparat", "pantek", "asu", "tai", "idiot", "bedebah", "sialan",
];

const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "groupextra.json");

const cache = new Map();
function load(uid) {
  if (!cache.has(uid)) {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch (_) {}
    d.groups ??= {};
    d.jobs ??= [];
    cache.set(uid, d);
  }
  return cache.get(uid);
}
function save(uid) {
  const f = fileOf(uid);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(load(uid)));
  fs.renameSync(tmp, f);
}
const group = (uid, jid) => (load(uid).groups[jid] ??= {});
const peek = (uid, jid) => load(uid).groups[jid] || {};
const isMuted = (uid, jid) => !!peek(uid, jid).muted;

// Admin grup + status admin bot, di-cache 60 detik.
const metaCache = new Map();
async function adminsOf(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.at < 60000) return c;
  const meta = await sock.groupMetadata(jid);
  const admins = new Set();
  const botPhone = phoneOf(sock.user?.id);
  let botAdmin = false;
  for (const p of meta.participants) {
    const ids = [phoneOf(p.id), phoneOf(p.phoneNumber)].filter(Boolean);
    if (p.admin) ids.forEach((i) => admins.add(i));
    if (p.admin && ids.includes(botPhone)) botAdmin = true;
  }
  const info = { at: Date.now(), admins, botAdmin, meta };
  metaCache.set(jid, info);
  return info;
}

const pad = (n) => String(n).padStart(2, "0");
const fmtWib = (ts) => {
  const d = new Date(ts + WIB);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
};
function fmtLeft(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d} hari`);
  if (h) parts.push(`${h} jam`);
  if (m) parts.push(`${m} menit`);
  if (!parts.length) parts.push(`${s} detik`);
  return parts.join(" ");
}

// Durasi seperti 30m, 2h, "2 jam", 45s, 1d. Mengembalikan { ms, used } (used = jumlah argumen yang terpakai).
function takeDuration(args) {
  const units = { detik: 1000, dtk: 1000, s: 1000, menit: MIN, mnt: MIN, m: MIN, jam: HOUR, j: HOUR, h: HOUR, hari: DAY, d: DAY };
  const first = String(args[0] || "").toLowerCase();
  let m = first.match(/^(\d+)(detik|dtk|s|menit|mnt|m|jam|j|h|hari|d)$/);
  if (m) return { ms: Number(m[1]) * units[m[2]], used: 1 };
  m = first.match(/^(\d+)$/);
  const unit = String(args[1] || "").toLowerCase();
  if (m && units[unit]) return { ms: Number(m[1]) * units[unit], used: 2 };
  return null;
}

// Jam seperti 18:00 atau 18.30 (WIB). Mengembalikan waktu berikutnya (ms epoch) dan teks jam.
function takeClock(token) {
  const m = String(token || "").match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
  if (!m) return null;
  const now = Date.now();
  const dayStartWib = Math.floor((now + WIB) / DAY) * DAY;
  let at = dayStartWib + Number(m[1]) * HOUR + Number(m[2]) * MIN - WIB;
  if (at <= now) at += DAY;
  return { at, time: `${pad(m[1])}:${pad(m[2])}` };
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const senderJidOf = (m, sender) => m.key?.participant || `${sender}@s.whatsapp.net`;

// ---------- deteksi kata kasar ----------
const collapse = (s) => s.replace(/(.)\1+/g, "$1");
function tokensOf(text) {
  const norm = String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/4/g, "a").replace(/3/g, "e").replace(/1/g, "i").replace(/0/g, "o").replace(/@/g, "a").replace(/\$/g, "s");
  return new Set((norm.match(/[a-z]+/g) || []).map(collapse));
}
const hitsWords = (text, list) => {
  const tokens = tokensOf(text);
  return list.some((w) => tokens.has(collapse(String(w).toLowerCase())));
};

const noticeLog = new Map(); // cooldown pesan peringatan moderasi

async function run({ sock, jid, m, uid, name, args, sender, owner, say, prefix }) {
  const p = prefix || "!";
  const g = group(uid, jid);
  const info = await adminsOf(sock, jid).catch(() => null);
  const isAdmin = owner || !!info?.admins.has(sender);
  const botPhone = phoneOf(sock.user?.id);
  const needAdmin = () => say("Perintah ini khusus admin grup.");
  const needBotAdmin = () => say("Jadikan bot admin grup dulu supaya bisa menjalankan perintah ini.");

  // ---------- on/off ----------
  if (TOGGLES.includes(name)) {
    const v = (args[0] || "").toLowerCase();
    if (!["on", "off"].includes(v)) return say(`${TOGGLE_LABEL[name]} grup ini: ${g[name] ? "AKTIF" : "mati"}.\nPakai: ${p}${name} on atau ${p}${name} off`);
    g[name] = v === "on";
    save(uid);
    return say("Success!");
  }

  switch (name) {
    case "addbadword": {
      g.badwords ??= [];
      const sub = (args[0] || "").toLowerCase();
      if (sub === "list") return say(g.badwords.length ? `Kata terlarang (${g.badwords.length}):\n${g.badwords.join(", ")}` : "Belum ada kata terlarang tambahan.");
      if (sub === "del" || sub === "hapus") {
        const words = args.slice(1).map((w) => w.toLowerCase());
        if (!words.length) return say(`Tulis kata yang mau dihapus.\nContoh: ${p}addbadword del kata`);
        g.badwords = g.badwords.filter((w) => !words.includes(w));
        save(uid);
        return say("Kata dihapus dari daftar.");
      }
      const words = args.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, "")).filter((w) => w.length >= 2);
      if (!words.length) return say(`Tulis kata terlarang.\nContoh: ${p}addbadword kata1 kata2\nLihat daftar: ${p}addbadword list\nHapus: ${p}addbadword del kata`);
      const next = [...new Set([...g.badwords, ...words])];
      if (next.length > MAX_BADWORDS) return say(`Daftar penuh (maksimal ${MAX_BADWORDS} kata).`);
      g.badwords = next;
      save(uid);
      return say(`${words.length} kata ditambahkan. Total ${g.badwords.length}.${g.antibadword ? "" : `\nAntibadword masih mati, aktifkan dengan ${p}antibadword on`}`);
    }

    case "mute":
      if (!isAdmin) return needAdmin();
      g.muted = true;
      save(uid);
      return say(`Bot dibisukan di grup ini. Semua command diabaikan sampai admin mengetik ${p}unmute.`);

    case "unmute":
      if (!isAdmin) return needAdmin();
      g.muted = false;
      save(uid);
      return say("Bot kembali aktif di grup ini.");

    case "grup": {
      const sub = (args[0] || "").toLowerCase();
      const open = ["open", "buka"].includes(sub);
      const close = ["close", "tutup"].includes(sub);
      if (!open && !close) {
        const meta = info?.meta || await sock.groupMetadata(jid);
        return say(`Grup ini: ${meta.announce ? "DITUTUP (hanya admin yang bisa kirim pesan)" : "DIBUKA (semua anggota bisa kirim pesan)"}.\nPakai: ${p}grup open atau ${p}grup close`);
      }
      if (!isAdmin) return needAdmin();
      if (!info?.botAdmin) return needBotAdmin();
      await sock.groupSettingUpdate(jid, open ? "not_announcement" : "announcement");
      metaCache.delete(jid);
      return say("Success!");
    }

    case "delete": {
      const ctx = m.message?.extendedTextMessage?.contextInfo || {};
      if (!ctx.stanzaId) return say(`Reply pesan yang mau dihapus, lalu kirim ${p}delete.`);
      const quotedPhone = phoneOf(ctx.participant);
      const fromBot = quotedPhone === botPhone;
      if (!fromBot && !isAdmin && quotedPhone !== sender) return say("Kamu hanya bisa menghapus pesanmu sendiri. Admin bisa menghapus pesan siapa pun.");
      if (!fromBot && !info?.botAdmin) return needBotAdmin();
      await sock.sendMessage(jid, { delete: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: fromBot } });
      return;
    }

    case "poll": {
      const parts = args.join(" ").split("|").map((x) => x.trim()).filter(Boolean);
      if (parts.length < 3) return say(`Tulis pertanyaan dan minimal 2 opsi, dipisah tanda |.\nContoh: ${p}poll Makan apa? | Nasi | Mie`);
      if (parts.length > 13) return say("Maksimal 12 opsi.");
      const [question, ...options] = parts;
      return sock.sendMessage(jid, { poll: { name: question.slice(0, 255), values: options.map((o) => o.slice(0, 100)), selectableCount: 1 } });
    }

    case "closetime":
    case "opentime": {
      if (!isAdmin) return needAdmin();
      const type = name === "closetime" ? "close" : "open";
      const label = type === "close" ? "ditutup" : "dibuka";
      const jobs = load(uid).jobs;
      const sub = (args[0] || "").toLowerCase();
      const existing = jobs.find((j) => j.type === type && j.jid === jid);
      if (["batal", "off", "cancel"].includes(sub)) {
        if (!existing) return say("Tidak ada jadwal yang aktif.");
        load(uid).jobs = jobs.filter((j) => j !== existing);
        save(uid);
        return say("Jadwal dibatalkan.");
      }
      const d = takeDuration(args);
      if (!d || d.ms <= 0) {
        return say(`Tulis durasinya.\nContoh: ${p}${name} 30m atau ${p}${name} 2h\nBatalkan: ${p}${name} batal${existing ? `\n\nJadwal aktif: grup akan ${label} ${fmtWib(existing.at)}` : ""}`);
      }
      if (d.ms > MAX_SCHEDULE) return say("Durasi maksimal 7 hari.");
      if (!info?.botAdmin) return needBotAdmin();
      load(uid).jobs = jobs.filter((j) => !(j.type === type && j.jid === jid));
      const at = Date.now() + d.ms;
      load(uid).jobs.push({ id: newId(), type, jid, at });
      save(uid);
      return say(`Grup akan ${label} otomatis ${fmtWib(at)} (${fmtLeft(d.ms)} lagi).`);
    }

    case "reminder":
    case "addreminder": {
      const jobs = load(uid).jobs;
      const mine = jobs.filter((j) => j.type === "reminder" && j.jid === jid && (isAdmin || j.by === sender));
      const sub = (args[0] || "").toLowerCase();
      if (sub === "list" || (name === "reminder" && !args.length)) {
        if (!mine.length) return say(`Belum ada pengingat.\nBuat: ${p}${name} <jam|durasi> <pesan>\nContoh: ${p}${name} 18:00 Rapat mingguan atau ${p}${name} 10m Minum obat`);
        return say(`Pengingat aktif:\n${mine.map((j, i) => `${i + 1}. ${fmtWib(j.at)} — ${j.text}`).join("\n")}\n\nHapus: ${p}${name} del <nomor>`);
      }
      if (sub === "del" || sub === "hapus") {
        const target = mine[Number(args[1]) - 1];
        if (!target) return say(`Nomor tidak ditemukan. Lihat daftar dengan ${p}${name} list`);
        load(uid).jobs = jobs.filter((j) => j !== target);
        save(uid);
        return say("Pengingat dihapus.");
      }
      let at, used;
      const clock = takeClock(args[0]);
      if (clock) { at = clock.at; used = 1; }
      else {
        const d = takeDuration(args);
        if (d && d.ms > 0) { at = Date.now() + d.ms; used = d.used; }
      }
      const text = args.slice(used || 0).join(" ").trim();
      if (!at || !text) return say(`Tulis waktu dan pesannya.\nContoh: ${p}${name} 18:00 Rapat mingguan\nAtau: ${p}${name} 10m Minum obat`);
      if (at - Date.now() > 30 * DAY) return say("Pengingat maksimal 30 hari ke depan.");
      if (jobs.filter((j) => j.type === "reminder" && j.jid === jid && j.by === sender).length >= MAX_REMINDERS_PER_USER) {
        return say(`Kamu sudah punya ${MAX_REMINDERS_PER_USER} pengingat aktif di grup ini. Hapus salah satu dulu.`);
      }
      jobs.push({ id: newId(), type: "reminder", jid, at, text: text.slice(0, 300), by: sender, byJid: senderJidOf(m, sender) });
      save(uid);
      return say(`Pengingat dibuat untuk ${fmtWib(at)} (${fmtLeft(at - Date.now())} lagi).`);
    }

    case "addalarm": {
      if (!isAdmin) return needAdmin();
      const jobs = load(uid).jobs;
      const mine = jobs.filter((j) => j.type === "alarm" && j.jid === jid);
      const sub = (args[0] || "").toLowerCase();
      if (sub === "list") {
        return say(mine.length ? `Alarm harian:\n${mine.map((j, i) => `${i + 1}. ${j.time} WIB — ${j.text}`).join("\n")}\n\nHapus: ${p}addalarm del <nomor>` : "Belum ada alarm.");
      }
      if (sub === "del" || sub === "hapus") {
        const target = mine[Number(args[1]) - 1];
        if (!target) return say(`Nomor tidak ditemukan. Lihat daftar dengan ${p}addalarm list`);
        load(uid).jobs = jobs.filter((j) => j !== target);
        save(uid);
        return say("Alarm dihapus.");
      }
      const clock = takeClock(args[0]);
      const text = args.slice(1).join(" ").trim();
      if (!clock || !text) return say(`Tulis jam (WIB) dan pesannya.\nContoh: ${p}addalarm 05:30 Waktunya sahur\nLihat daftar: ${p}addalarm list`);
      if (mine.length >= MAX_ALARMS) return say(`Alarm penuh (maksimal ${MAX_ALARMS} per grup).`);
      jobs.push({ id: newId(), type: "alarm", jid, time: clock.time, text: text.slice(0, 300), by: sender });
      save(uid);
      return say(`Alarm harian dibuat: setiap ${clock.time} WIB bot akan mengirim pesan itu di grup ini.`);
    }

    default:
      return;
  }
}

// Dipanggil dari handler untuk setiap pesan grup. Menangani antilinkch, antibadword, dan antitoxic.
// Mengembalikan true jika pesan sudah ditangani (dihapus).
async function inspect({ sock, uid, jid, m, sender, text, isOwner, fromMe, bot }) {
  if (fromMe || isOwner) return false;
  const g = peek(uid, jid);
  if (g.muted || !TOGGLES.some((k) => g[k])) return false;

  const cmds = U.getCommands(uid);
  const on = (n) => { const c = cmds.find((x) => x.name === n); return !!c && c.active && !c.maintenance; };

  const info = await adminsOf(sock, jid).catch(() => null);
  if (!info || info.admins.has(sender) || !info.botAdmin) return false;

  let reason = null;
  if (g.antilinkch && on("antilinkch") && CHANNEL_RE.test(text || "")) reason = "link channel tidak diizinkan di sini";
  else if (g.antibadword && on("antibadword") && g.badwords?.length && hitsWords(text, g.badwords)) reason = "kata terlarang tidak diizinkan di sini";
  else if (g.antitoxic && on("antitoxic") && hitsWords(text, TOXIC)) reason = "kata kasar tidak diizinkan di sini";
  if (!reason) return false;

  try {
    await sock.sendMessage(jid, { delete: m.key });
    const nk = `${jid}|${sender}|${reason}`;
    if (Date.now() - (noticeLog.get(nk) || 0) > 30000) {
      noticeLog.set(nk, Date.now());
      if (noticeLog.size > 5000) noticeLog.clear();
      await sock.sendMessage(jid, { text: `@${sender} ${reason}.`, mentions: [m.key.participant || `${sender}@s.whatsapp.net`] });
    }
  } catch (err) {
    bot?.log?.(`Moderasi grup gagal menghapus pesan: ${err.message}`, "warn");
  }
  return true;
}

// ---------- penjadwal: open/close grup, pengingat, alarm ----------
async function tick(bot) {
  const sock = bot.sock;
  const uid = bot.userId;
  if (!sock || !uid) return;
  const db = load(uid);
  if (!db.jobs.length) return;
  const now = Date.now();
  const wib = new Date(now + WIB);
  const today = wib.toISOString().slice(0, 10);
  const hhmm = `${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
  const mess = U.getMess(uid);
  let dirty = false;

  for (const job of [...db.jobs]) {
    try {
      if (job.type === "alarm") {
        if (job.time !== hhmm || job.lastRun === today) continue;
        job.lastRun = today;
        dirty = true;
        await sock.sendMessage(job.jid, { text: `⏰ Alarm ${job.time} WIB\n${String(mess.alarm || "{text}").replace("{text}", job.text)}` });
        continue;
      }
      if (job.at > now) continue;
      db.jobs = db.jobs.filter((j) => j !== job);
      dirty = true;
      if (now - job.at > STALE_JOB) continue; // bot lama mati, jangan kirim pesan basi
      if (job.type === "reminder") {
        const jidBy = job.byJid || `${job.by}@s.whatsapp.net`;
        await sock.sendMessage(job.jid, { text: `⏰ Pengingat untuk @${job.by}\n${String(mess.reminder || "{text}").replace("{text}", job.text)}`, mentions: [jidBy] });
      } else if (job.type === "open" || job.type === "close") {
        metaCache.delete(job.jid);
        const info = await adminsOf(sock, job.jid).catch(() => null);
        if (!info?.botAdmin) {
          await sock.sendMessage(job.jid, { text: `Jadwal ${job.type === "close" ? "tutup" : "buka"} grup gagal karena bot bukan admin.` });
          continue;
        }
        await sock.groupSettingUpdate(job.jid, job.type === "close" ? "announcement" : "not_announcement");
        metaCache.delete(job.jid);
        await sock.sendMessage(job.jid, { text: job.type === "close" ? "Grup ditutup sesuai jadwal. Hanya admin yang bisa mengirim pesan." : "Grup dibuka sesuai jadwal. Semua anggota bisa mengirim pesan." });
      }
    } catch (err) {
      bot.log?.(`Penjadwal grup gagal (${job.type}): ${err.message}`, "warn");
    }
  }
  if (dirty) save(uid);
}

// Jalankan penjadwal untuk satu bot. Aman dipanggil berulang.
function startScheduler(bot) {
  if (!bot || bot.slot || bot._gxTimer) return;
  bot._gxTimer = setInterval(() => { tick(bot).catch(() => {}); }, 15000);
  bot._gxTimer.unref?.();
}

module.exports = { ACTIONS, run, inspect, isMuted, startScheduler };
