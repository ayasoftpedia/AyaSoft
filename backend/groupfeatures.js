// Fitur grup: absen, welcome/setwelcome, antilink, dan warn.
// Absen (versi sederhana):
//  - `mulaiabsen` (admin): bot men-tag seluruh anggota grup dan membuka sesi baru. Bisa dijalankan berulang;
//    setiap kali dijalankan, seluruh anggota di-tag lagi dan daftar kehadiran dimulai dari awal.
//  - `absen`: anggota mencatat kehadiran. Tidak ada daftar, tidak ada penutupan sesi, dan tidak wajib ada yang absen.
// Data per bot di DATA_DIR/users/<uid>/groups.json:
//   { "<jid grup>": { welcome, welcomeText, antilink, warns: { nomor: n }, absen: { startedAt, list: [nomor] } } }
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");
const groupadmin = require("./groupadmin");

const ACTIONS = new Set(["absen", "mulaiabsen", "welcome", "setwelcome", "antilink", "warn"]);
const MAX_WARN = 3; // bawaan; bisa diubah per grup lewat setwarn (g.maxWarn)
const maxWarnOf = (g) => Math.min(10, Math.max(1, parseInt(g && g.maxWarn, 10) || MAX_WARN));
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "groups.json");
const LINK_RE = /chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i;

const cache = new Map();
function load(uid) {
  if (!cache.has(uid)) {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch (_) {}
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
const group = (uid, jid) => (load(uid)[jid] ??= {});
const peek = (uid, jid) => load(uid)[jid] || {};

// Admin grup + status admin bot, di-cache 60 detik.
const metaCache = new Map();
async function adminsOf(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.at < 60000) return c;
  const meta = await sock.groupMetadata(jid);
  const admins = new Set();
  const members = new Set();
  const botPhone = phoneOf(sock.user?.id);
  let botAdmin = false;
  for (const p of meta.participants) {
    const ids = [phoneOf(p.id), phoneOf(p.phoneNumber)].filter(Boolean);
    ids.forEach((i) => members.add(i));
    if (p.admin) ids.forEach((i) => admins.add(i));
    if (p.admin && ids.includes(botPhone)) botAdmin = true;
  }
  const info = { at: Date.now(), admins, members, botAdmin, subject: meta.subject };
  metaCache.set(jid, info);
  return info;
}

const wibDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date()); // YYYY-MM-DD
const wibTime = (ts) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ts));
const fill = (tpl, vars) => String(tpl || "").replace(/\{(user|group)\}/g, (_, k) => vars[k]);

async function run({ sock, jid, m, uid, name, args, sender, owner, say, prefix }) {
  const g = group(uid, jid);
  const cmd = (extra = "") => `${prefix || "!"}${name}${extra ? " " + extra : ""}`;

  // ---------- absen ----------
  const p = prefix || "!";
  if (name === "mulaiabsen") {
    const meta = await sock.groupMetadata(jid);
    const botPhone = phoneOf(sock.user?.id);
    const ids = meta.participants.map((x) => x.id).filter((id) => phoneOf(id) !== botPhone);
    if (!ids.length) return say("*ABSEN GAGAL*\n\nDaftar anggota grup tidak ditemukan.");
    g.absen = { startedAt: Date.now(), list: [] }; // sesi baru: daftar kehadiran dimulai dari awal
    save(uid);
    const lines = ids.map((id, i) => `${i + 1}. @${phoneOf(id)}`);
    const text = [
      "*ABSEN DIMULAI*",
      "",
      `Silakan ketik *${p}absen* untuk mencatat kehadiran.`,
      "",
      `*Daftar Anggota (${ids.length})*`,
      ...lines,
    ].join("\n");
    return sock.sendMessage(jid, { text, mentions: ids }, { quoted: m });
  }
  if (name === "absen") {
    if (!g.absen || g.absen.active === false) {
      return say(`*ABSEN BELUM DIMULAI*\n\nAbsen belum dibuka. Silakan minta admin grup mengetik *${p}mulaiabsen*.`);
    }
    if (g.absen.list.includes(sender)) return say("*SUDAH ABSEN*\n\nKehadiran Anda sudah tercatat pada sesi ini.");
    g.absen.list.push(sender);
    save(uid);
    const who = m.key.participant || `${sender}@s.whatsapp.net`;
    const text = ["*ABSEN TERCATAT*", "", `• Nama  : @${phoneOf(who)}`, `• Waktu : ${wibTime(Date.now())} WIB`].join("\n");
    return sock.sendMessage(jid, { text, mentions: [who] }, { quoted: m });
  }

  // ---------- welcome / setwelcome ----------
  if (name === "welcome") {
    const v = (args[0] || "").toLowerCase();
    if (!["on", "off"].includes(v)) return say(`Welcome grup ini: ${g.welcome ? "AKTIF" : "mati"}.\nPakai: ${cmd("on")} atau ${cmd("off")}`);
    g.welcome = v === "on";
    save(uid);
    return say("Success!");
  }
  if (name === "setwelcome") {
    const text = args.join(" ").trim();
    if (!text) {
      return say(`Pesan welcome saat ini:\n${g.welcomeText || "(bawaan dari halaman Mess)"}\n\nPakai: ${cmd("<teks>")}\nVariabel: {user} (member) dan {group} (nama grup)\nContoh: ${cmd("Halo @{user}, selamat datang di {group}!")}\nKembalikan ke bawaan: ${cmd("reset")}`);
    }
    if (text.toLowerCase() === "reset") { delete g.welcomeText; save(uid); return say("Pesan welcome dikembalikan ke bawaan."); }
    g.welcomeText = text.slice(0, 500);
    save(uid);
    return say("Pesan welcome diperbarui." + (g.welcome ? "" : `\nWelcome masih mati, aktifkan dengan ${cmd().replace(name, "welcome")} on`));
  }

  // ---------- antilink ----------
  if (name === "antilink") {
    const v = (args[0] || "").toLowerCase();
    if (!["on", "off"].includes(v)) return say(`Antilink grup ini: ${g.antilink ? "AKTIF" : "mati"}.\nPakai: ${cmd("on")} atau ${cmd("off")}`);
    g.antilink = v === "on";
    save(uid);
    const info = await adminsOf(sock, jid).catch(() => null);
    return say("Success!");
  }

  // ---------- warn ----------
  if (name === "warn") {
    g.warns ??= {};
    const MAXW = maxWarnOf(g);
    const sub = (args[0] || "").toLowerCase();
    const botPhone = phoneOf(sock.user?.id);
    if (sub === "list") {
      const rows = Object.entries(g.warns).filter(([, n]) => n > 0);
      return sock.sendMessage(jid, {
        text: rows.length ? `*Daftar warn*\n${rows.map(([p, n]) => `@${p}: ${n}/${MAXW}`).join("\n")}` : "Belum ada member yang kena warn.",
        mentions: rows.map(([p]) => `${p}@s.whatsapp.net`),
      }, { quoted: m });
    }
    const resetting = sub === "reset" || sub === "clear";
    const rest = resetting ? args.slice(1) : args;
    const targets = groupadmin.targetsOf(m, rest).filter((t) => phoneOf(t) !== botPhone);
    if (!targets.length) return say(`Tag, reply, atau tulis nomor member.\nContoh: ${cmd("@user spam")}\nLihat daftar: ${cmd("list")}\nHapus warn: ${cmd("reset @user")}`);
    const t = targets[0];
    const tp = phoneOf(t);
    if (resetting) { delete g.warns[tp]; save(uid); return sock.sendMessage(jid, { text: `Warn @${tp} dihapus.`, mentions: [t] }, { quoted: m }); }

    const info = await adminsOf(sock, jid).catch(() => null);
    if (info && info.admins.has(tp)) return say("Admin grup tidak bisa diberi warn.");
    const reason = rest.filter((a) => !/^@\d+$/.test(a) && !/^\+?\d{8,15}$/.test(a)).join(" ").trim();
    g.warns[tp] = (g.warns[tp] || 0) + 1;
    const n = g.warns[tp];
    if (n >= MAXW) {
      delete g.warns[tp];
      save(uid);
      if (info && info.botAdmin) {
        await sock.sendMessage(jid, { text: `@${tp} sudah mencapai ${MAXW} warn${reason ? " (" + reason + ")" : ""} dan dikeluarkan dari grup.`, mentions: [t] }, { quoted: m });
        return sock.groupParticipantsUpdate(jid, [t], "remove");
      }
      return sock.sendMessage(jid, { text: `@${tp} sudah mencapai ${MAXW} warn, tapi bot bukan admin sehingga tidak bisa mengeluarkannya.`, mentions: [t] }, { quoted: m });
    }
    save(uid);
    return sock.sendMessage(jid, { text: `⚠️ @${tp} mendapat warn ${n}/${MAXW}${reason ? "\nAlasan: " + reason : ""}\nWarn ${MAXW} = dikeluarkan.`, mentions: [t] }, { quoted: m });
  }
}

// Antilink: hapus pesan berisi link undangan grup WhatsApp dari non-admin. Dipanggil dari handler.
// Mengembalikan true jika pesan sudah ditangani (dihapus).
async function checkAntilink({ sock, uid, jid, m, sender, text, isOwner, fromMe, bot }) {
  if (!peek(uid, jid).antilink || fromMe || isOwner || !LINK_RE.test(text || "")) return false;
  const info = await adminsOf(sock, jid).catch(() => null);
  if (!info || info.admins.has(sender)) return false;
  if (!info.botAdmin) return false;
  try {
    await sock.sendMessage(jid, { delete: m.key });
    await sock.sendMessage(jid, { text: `@${sender} link grup tidak diizinkan di sini, pesan dihapus.`, mentions: [m.key.participant || `${sender}@s.whatsapp.net`] });
  } catch (err) {
    bot?.log?.(`Antilink gagal menghapus pesan: ${err.message}`, "warn");
  }
  return true;
}

// Welcome / goodbye saat anggota masuk atau keluar. Dipanggil dari event group-participants.update.
async function onParticipants({ sock, uid, update, welcomeTpl, leftTpl, bot }) {
  const { id: jid, action } = update;
  const g = peek(uid, jid);
  if (!g.welcome || !["add", "remove"].includes(action)) return;
  const botPhone = phoneOf(sock.user?.id);
  const info = await adminsOf(sock, jid).catch(() => null);
  const subject = info?.subject || (await sock.groupMetadata(jid).catch(() => null))?.subject || "grup ini";
  for (const p of update.participants || []) {
    const pid = typeof p === "string" ? p : p.id;
    if (!pid || phoneOf(pid) === botPhone) continue;
    const tpl = action === "add" ? (g.welcomeText || welcomeTpl) : leftTpl;
    try {
      await sock.sendMessage(jid, { text: fill(tpl, { user: phoneOf(pid), group: subject }), mentions: [pid] });
    } catch (err) {
      bot?.log?.(`Welcome gagal dikirim: ${err.message}`, "warn");
    }
  }
  metaCache.delete(jid); // daftar anggota berubah
}

module.exports = { ACTIONS, run, checkAntilink, onParticipants, LINK_RE, group, peek, save, adminsOf, maxWarnOf, MAX_WARN };
