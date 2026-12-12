// Ekonomi per user bot (per nomor pengirim): limit harian, balance, level, dan XP.
// Aturan mengikuti halaman Config dan Command:
// - Limit harian direset tiap 05:05 WIB.
// - Command memotong limit sesuai nilai "Limit" di command.
// - Jika limit habis, sisa kebutuhan dibayar dengan balance (1 limit = balancePerLimit).
// - Level dibutuhkan oleh command dengan nilai "Level" > 0.
// - Setiap command berhasil memberi XP. Naik level jika XP mencukupi.
const fs = require("fs");
const path = require("path");
const U = require("./userdata");

const XP_PER_COMMAND = 10;
const DAY = 24 * 60 * 60 * 1000;
const RESET_OFFSET_MS = (5 * 60 + 5) * 60 * 1000; // reset 05:05 WIB

const fileOf = (uid) => path.join(U.dirOf(uid), "economy.json");

function load(uid) {
  try { return JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch { return {}; }
}
function save(uid, db) {
  const file = fileOf(uid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, file);
}

// Kunci hari reset: tanggal WIB setelah digeser 5 jam 5 menit.
function resetDay(now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(now - RESET_OFFSET_MS));
}

const xpNeeded = (level) => 500 * (level + 1);
const MAX_BALANCE = 9999999999999999999999;

function tierOf(level) {
  if (level >= 100) return "Mythical Immortal";
  if (level >= 85) return "Mythical Glory";
  if (level >= 70) return "Mythical Honor";
  if (level >= 55) return "Mythic";
  if (level >= 51) return "Legend I";
  if (level >= 47) return "Legend II";
  if (level >= 43) return "Legend III";
  if (level >= 39) return "Legend IV";
  if (level >= 35) return "Legend V";
  if (level >= 32) return "Epic I";
  if (level >= 29) return "Epic II";
  if (level >= 26) return "Epic III";
  if (level >= 23) return "Epic IV";
  if (level >= 20) return "Epic V";
  if (level >= 18) return "Grandmaster I";
  if (level >= 16) return "Grandmaster II";
  if (level >= 14) return "Grandmaster III";
  if (level >= 12) return "Grandmaster IV";
  if (level >= 10) return "Grandmaster V";
  if (level >= 9) return "Master I";
  if (level >= 8) return "Master II";
  if (level >= 7) return "Master III";
  if (level >= 6) return "Master IV";
  if (level >= 5) return "Elite I";
  if (level >= 4) return "Elite II";
  if (level >= 3) return "Elite III";
  if (level >= 2) return "Warrior I";
  if (level >= 1) return "Warrior II";
  return "Warrior III";
}

// Ambil data user dan reset limit harian jika sudah ganti hari.
function getUser(uid, phone) {
  const db = load(uid);
  const existed = !!db[phone];
  const u = { balance: 0, xp: 0, level: 0, limitDay: "", limitUsed: 0, premiumUntil: 0, since: 0, ...(db[phone] || {}) };
  let changed = false;
  if (!u.since) { u.since = Date.now(); changed = true; } // tanggal pertama tercatat di bot
  const today = resetDay();
  if (u.limitDay !== today) { u.limitDay = today; u.limitUsed = 0; changed = true; }
  if (changed || !existed) { db[phone] = u; save(uid, db); }
  return u;
}

// Premium aktif jika masa berlakunya belum habis.
function isPremium(uid, phone) {
  return getUser(uid, phone).premiumUntil > Date.now();
}

function view(uid, phone, settings) {
  const u = getUser(uid, phone);
  const premium = u.premiumUntil > Date.now();
  return {
    premium,
    premiumUntil: u.premiumUntil,
    premiumDays: premium ? Math.ceil((u.premiumUntil - Date.now()) / DAY) : 0,
    limit: premium ? "Unlimited" : Math.max(0, settings.limitDaily - u.limitUsed),
    limitDaily: settings.limitDaily,
    balance: u.balance,
    level: u.level,
    tier: tierOf(u.level),
    xp: u.xp,
    maxXp: xpNeeded(u.level),
    since: u.since,
  };
}

// Cek dan potong limit/balance, lalu tambah XP. Mengembalikan hasil untuk pesan balasan.
function consume(uid, phone, { limitCost, levelReq }, settings) {
  const u = getUser(uid, phone);

  if (u.level < levelReq) {
    return { ok: false, reason: "level", need: levelReq, level: u.level };
  }

  const remaining = Math.max(0, settings.limitDaily - u.limitUsed);
  // Premium memakai limit unlimited, jadi tidak ada yang dipotong.
  const premium = u.premiumUntil > Date.now();
  if (limitCost > 0 && !premium) {
    if (remaining >= limitCost) {
      u.limitUsed += limitCost;
    } else {
      const missing = limitCost - remaining;
      const price = missing * settings.balancePerLimit;
      if (u.balance < price) {
        return { ok: false, reason: "limit", remaining, need: limitCost, price, balance: u.balance };
      }
      u.balance -= price;
      u.limitUsed = settings.limitDaily; // jatah harian habis, sisanya dibayar balance
    }
  }

  const before = u.level;
  u.xp += XP_PER_COMMAND;
  while (u.xp >= xpNeeded(u.level)) {
    u.xp -= xpNeeded(u.level);
    u.level += 1;
  }

  const db = load(uid);
  db[phone] = u;
  save(uid, db);

  return { ok: true, leveledUp: u.level > before, before, level: u.level, xp: u.xp, maxXp: xpNeeded(u.level), tier: tierOf(u.level), balance: u.balance };
}

// Untuk halaman admin/owner: ubah saldo, limit, level, atau XP secara manual.
function adminEdit(uid, phone, patch, settings) {
  const u = getUser(uid, phone);
  if (typeof patch.balance === "number") u.balance = Math.min(MAX_BALANCE, Math.max(0, Math.floor(patch.balance)));
  if (typeof patch.addBalance === "number") u.balance = Math.min(MAX_BALANCE, Math.max(0, u.balance + Math.floor(patch.addBalance)));
  if (typeof patch.level === "number") u.level = Math.max(0, Math.floor(patch.level));
  if (typeof patch.xp === "number") u.xp = Math.max(0, Math.floor(patch.xp));
  if (typeof patch.addLimit === "number") u.limitUsed = Math.max(0, u.limitUsed - Math.floor(patch.addLimit));
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return view(uid, phone, settings);
}

// Beli limit pakai balance. Hanya bisa membeli sebanyak limit yang sudah terpakai hari ini.
function buyLimit(uid, phone, amount, settings) {
  const u = getUser(uid, phone);
  const price = amount * settings.balancePerLimit;
  if (amount > u.limitUsed) return { ok: false, reason: "full", max: u.limitUsed };
  if (u.balance < price) return { ok: false, reason: "balance", price, balance: u.balance };
  u.balance -= price;
  u.limitUsed -= amount;
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return { ok: true, price, ...view(uid, phone, settings) };
}

// Tambah masa premium (dari akhir masa aktif, atau dari sekarang).
function addPremium(uid, phone, days, settings) {
  const u = getUser(uid, phone);
  u.premiumUntil = Math.max(Date.now(), u.premiumUntil || 0) + Math.floor(days) * DAY;
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return view(uid, phone, settings);
}

function delPremium(uid, phone, settings) {
  const u = getUser(uid, phone);
  u.premiumUntil = 0;
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return view(uid, phone, settings);
}

// Daftar pengguna premium yang masih aktif.
function listPremium(uid, settings) {
  return listAll(uid, settings).filter((u) => u.premium);
}

// Tambah atau kurangi XP, lalu proses kenaikan level.
function addXp(uid, phone, amount, settings) {
  const u = getUser(uid, phone);
  u.xp = Math.max(0, u.xp + Math.floor(amount));
  while (u.xp >= xpNeeded(u.level)) {
    u.xp -= xpNeeded(u.level);
    u.level += 1;
  }
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return view(uid, phone, settings);
}

// Ubah data user lewat callback, lalu simpan. Callback boleh memakai grantXp(u, n).
function update(uid, phone, fn) {
  const u = getUser(uid, phone);
  const out = fn(u);
  const db = load(uid);
  db[phone] = u;
  save(uid, db);
  return out === undefined ? u : out;
}

// Tambah XP ke objek user (di dalam update) dan proses kenaikan level. Mengembalikan true jika naik level.
function grantXp(u, amount) {
  const before = u.level;
  u.xp = Math.max(0, u.xp + Math.floor(amount));
  while (u.xp >= xpNeeded(u.level)) {
    u.xp -= xpNeeded(u.level);
    u.level += 1;
  }
  return u.level > before;
}

function listAll(uid, settings) {
  const db = load(uid);
  return Object.keys(db).map((phone) => ({ phone, ...view(uid, phone, settings) }))
    .sort((a, b) => b.level - a.level || b.xp - a.xp);
}

module.exports = { XP_PER_COMMAND, xpNeeded, tierOf, getUser, view, consume, adminEdit, buyLimit, update, grantXp, addXp, isPremium, addPremium, delPremium, listPremium, listAll, resetDay };
