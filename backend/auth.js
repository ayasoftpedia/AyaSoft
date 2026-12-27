// Penyimpanan user dan sesi (berbasis file JSON) + middleware login.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { DATA_DIR } = require("./config");
const mod = require("./moderation");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const COOKIE = "aya_sid";
const ADMIN_COOKIE = "aya_admin_sid";
const SESSION_TTL = 90 * 24 * 60 * 60 * 1000; // 90 hari (sliding, tidak mudah logout)
const DAY = 24 * 60 * 60 * 1000;
const TRIAL_CONFIG_FILE = path.join(DATA_DIR, "trial-config.json");
function getTrialDays() {
  try {
    if (!fs.existsSync(TRIAL_CONFIG_FILE)) return 10;
    const d = JSON.parse(fs.readFileSync(TRIAL_CONFIG_FILE, "utf8"));
    const n = Number(d && d.days);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 10;
  } catch { return 10; }
}
function setTrialDays(days) {
  const n = Math.max(0, Math.min(3650, Math.floor(Number(days) || 0)));
  fs.writeFileSync(TRIAL_CONFIG_FILE, JSON.stringify({ days: n }, null, 2));
  return n;
}

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, data) {
  const text = JSON.stringify(data, null, 2);
  const tmp = file + ".tmp";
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

function genRefCode(users) {
  const used = new Set(users.map((u) => String(u.refCode || "").toUpperCase()));
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let i = 0; i < 50; i++) {
    let code = "AYA";
    for (let j = 0; j < 5; j++) code += chars[crypto.randomInt(chars.length)];
    if (!used.has(code)) return code;
  }
  return "AYA" + crypto.randomBytes(3).toString("hex").toUpperCase();
}

// Users dibaca ulang dari file setiap kali dipakai, agar perubahan dari admin.js langsung terlihat.
function loadUsers() {
  const list = readJson(USERS_FILE, []);
  // User lama (sebelum fitur trial) mendapat masa trial 10 hari dari sekarang.
  let changed = false;
  for (const u of list) {
    if (!u.trialEndsAt) { u.trialEndsAt = Date.now() + getTrialDays() * DAY; u.paidUntil = u.paidUntil || 0; changed = true; }
    if (!u.refCode) { u.refCode = genRefCode(list); changed = true; }
  }
  // Trial Telegram/Discord: user lama mewarisi sisa trial lama (tidak mulai ulang, supaya bot yang sudah
  // berjalan tidak punya masa aktif tanpa batas). User baru mulai saat token platform itu disimpan.
  for (const u of list) {
    for (const f of Object.values(TRIAL_FIELD)) if (!(f in u)) { u[f] = u.trialEndsAt; changed = true; }
  }
  if (changed) writeJson(USERS_FILE, list);
  return list;
}
function saveUsers(list) {
  writeJson(USERS_FILE, list);
}

const normIp = (ip) => String(ip || "").trim().replace(/^::ffff:/i, "");

let sessions = readJson(SESSIONS_FILE, {}); // token -> { userId, expires }
for (const token of Object.keys(sessions)) {
  if (sessions[token].expires < Date.now()) delete sessions[token];
}
// Dedup sesi lama: maksimal 1 sesi per IP untuk setiap akun (pertahankan yang paling baru aktif).
{
  const seen = new Map(); // `${userId}|${ip}` -> token
  const ordered = Object.entries(sessions).sort((a, b) => (b[1].lastActive || 0) - (a[1].lastActive || 0));
  for (const [token, s] of ordered) {
    const ip = normIp(s.ip);
    if (!ip) continue;
    const key = `${s.userId}|${ip}`;
    if (seen.has(key)) delete sessions[token];
    else seen.set(key, token);
  }
}
writeJson(SESSIONS_FILE, sessions);

// Pembatas percobaan login: maks 5 kali gagal per 15 menit untuk setiap IP + email.
const MAX_FAILS = 5;
const FAIL_WINDOW = 15 * 60 * 1000;
const fails = new Map(); // key -> { count, resetAt }
function loginBlocked(key) {
  const f = fails.get(key);
  return !!f && f.resetAt > Date.now() && f.count >= MAX_FAILS;
}
// Riwayat percobaan login gagal (untuk halaman Security admin). Maks 500 entri terakhir.
const failLog = [];
function recordLoginFail(key) {
  const now = Date.now();
  let f = fails.get(key);
  if (!f || f.resetAt <= now) f = { count: 0, resetAt: now + FAIL_WINDOW };
  f.count++;
  fails.set(key, f);
  const sep = key.indexOf("|");
  failLog.push({ t: now, ip: sep >= 0 ? key.slice(0, sep) : key, email: sep >= 0 ? key.slice(sep + 1) : "" });
  if (failLog.length > 500) failLog.shift();
}
function recentLoginFails(sinceMs) {
  const cut = Date.now() - sinceMs;
  return failLog.filter((x) => x.t >= cut);
}
function clearLoginFails(key) {
  fails.delete(key);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}
function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.hash, "hex"));
}

function validateRegister({ name, email, password }) {
  if (!name || name.length < 4 || name.length > 16) return "Nama harus 4-16 karakter.";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Email tidak valid.";
  if (!password || password.length < 8 || password.length > 16) return "Kata sandi harus 8-16 karakter.";
  return null;
}

function findUserByRefCode(code) {
  const norm = String(code || "").trim().toUpperCase();
  if (!norm) return null;
  return loadUsers().find((u) => String(u.refCode || "").toUpperCase() === norm) || null;
}

function createUser({ name, email, password, ref }) {
  const users = loadUsers();
  const mail = email.toLowerCase();
  if (users.some((u) => u.email === mail)) return { error: "Email sudah terdaftar." };
  const refClean = String(ref || "").trim().toUpperCase();
  let referrer = null;
  if (refClean) {
    referrer = users.find((u) => String(u.refCode || "").toUpperCase() === refClean) || null;
    if (!referrer) return { error: "Kode referral tidak ditemukan." };
  }
  const { salt, hash } = hashPassword(password);
  const now = Date.now();
  const user = {
    id: crypto.randomUUID(), name, email: mail, salt, hash, createdAt: now,
    refCode: genRefCode(users),
    referredBy: referrer ? referrer.id : "",
    referredCode: referrer ? referrer.refCode : "",
    trialEndsAt: now + getTrialDays() * DAY, // trial WhatsApp: gratis sejak daftar
    trialTelegramEndsAt: 0,              // 0 = belum dipakai; mulai saat token Telegram disimpan
    trialDiscordEndsAt: 0,               // 0 = belum dipakai; mulai saat token Discord disimpan
    paidUntil: 0,                         // diisi saat admin mengaktifkan paket
  };
  users.push(user);
  saveUsers(users);
  try {
    require("./wanotif").sendWaNotif(
      `*[Pendaftaran Baru]*\n• Nama: ${user.name}\n• Email: ${user.email}`
    );
  } catch {}
  return { user };
}

function findOrCreateGoogleUser({ email, name, googleId, ref }) {
  const users = loadUsers();
  const mail = String(email || "").trim().toLowerCase();
  if (!mail) return { error: "Email Google tidak tersedia." };
  const existing = users.find((u) => u.email === mail);
  if (existing) {
    if (googleId && !existing.googleId) {
      existing.googleId = String(googleId);
      saveUsers(users);
    }
    return { user: existing, created: false };
  }
  const refClean = String(ref || "").trim().toUpperCase();
  const referrer = refClean ? (users.find((u) => String(u.refCode || "").toUpperCase() === refClean) || null) : null;
  let cleanName = String(name || mail.split("@")[0] || "User").replace(/\s+/g, " ").trim().slice(0, 16);
  if (cleanName.length < 4) cleanName = (cleanName + "User").slice(0, 8);
  const { salt, hash } = hashPassword(crypto.randomBytes(24).toString("hex"));
  const now = Date.now();
  const user = {
    id: crypto.randomUUID(),
    name: cleanName,
    email: mail,
    googleId: String(googleId || ""),
    salt,
    hash,
    createdAt: now,
    refCode: genRefCode(users),
    referredBy: referrer ? referrer.id : "",
    referredCode: referrer ? referrer.refCode : "",
    trialEndsAt: now + getTrialDays() * DAY,
    trialTelegramEndsAt: 0,
    trialDiscordEndsAt: 0,
    paidUntil: 0,
  };
  users.push(user);
  saveUsers(users);
  return { user, created: true };
}

function authenticate(email, password) {
  const user = loadUsers().find((u) => u.email === String(email || "").toLowerCase());
  if (!user || !verifyPassword(password, user)) return null;
  return user;
}

// Platform bot. Tiap platform punya masa aktif berbayar sendiri (WhatsApp memakai field lama `paidUntil`).
// Trial 10 hari sejak daftar berlaku untuk semua platform.
const PLATFORMS = ["whatsapp", "telegram", "discord"];
const PAID_FIELD = { whatsapp: "paidUntil", telegram: "paidUntilTelegram", discord: "paidUntilDiscord" };
// Trial 10 hari per platform (Telegram/Discord). WhatsApp tetap memakai trialEndsAt. 0 = belum mulai, 1 = dihentikan admin.
const TRIAL_FIELD = { telegram: "trialTelegramEndsAt", discord: "trialDiscordEndsAt" };
const PLATFORM_NAME = { whatsapp: "WhatsApp", telegram: "Telegram", discord: "Discord" };
const normPlatform = (p) => (PLATFORMS.includes(p) ? p : "whatsapp");

// Status akses: trial 10 hari atau paket berbayar milik platform itu. Bot hanya bisa jalan jika aktif.
function trialEndOf(u, p) {
  if (p === "whatsapp") return u.trialEndsAt || 0;
  const f = u[TRIAL_FIELD[p]];
  // Belum dipakai: tampilkan 10 hari penuh (akan mulai saat token disimpan, lihat startPlatformTrial).
  return f === 0 || f === undefined ? Date.now() + getTrialDays() * DAY : f;
}
function getAccess(u, platform = "whatsapp") {
  const now = Date.now();
  const p = normPlatform(platform);
  const paidUntil = u[PAID_FIELD[p]] || 0;
  const paidActive = paidUntil > now;
  const trialEnd = trialEndOf(u, p);
  const trialActive = trialEnd > now;
  const status = paidActive ? "paid" : trialActive ? "trial" : "expired";
  // Kadaluarsa mengikuti status: paket aktif -> tanggal akhir paket; trial -> tanggal akhir trial;
  // sudah habis -> tanggal berakhir yang paling akhir (paket terakhir atau trial).
  const expiresAt = status === "paid" ? paidUntil
    : status === "trial" ? trialEnd
    : Math.max(trialEnd, paidUntil);
  return {
    active: paidActive || trialActive,
    status,
    expiresAt,
    daysLeft: Math.max(0, Math.ceil((expiresAt - now) / DAY)),
  };
}

// Mulai trial platform saat user pertama kali menyimpan token platform itu. Aman dipanggil berulang.
function startPlatformTrial(uid, platform) {
  const p = normPlatform(platform);
  if (p === "whatsapp") return;
  const users = loadUsers();
  const u = users.find((x) => x.id === uid);
  if (!u || u[TRIAL_FIELD[p]]) return;
  u[TRIAL_FIELD[p]] = Date.now() + getTrialDays() * DAY;
  saveUsers(users);
}

// Akses ketiga platform sekaligus: { whatsapp, telegram, discord }.
function getAccessAll(u) {
  const out = {};
  for (const p of PLATFORMS) out[p] = getAccess(u, p);
  return out;
}

// Jumlah owner yang boleh dipakai: trial 1, paket aktif 5.
function maxOwners(u) {
  return u && getAccess(u).status === "paid" ? 5 : 1;
}

// Batas limit harian per bot: Free 25.000, Nitro 100.000. Paket habis dianggap Free.
const LIMIT_FREE = 25000;
const LIMIT_NITRO = 100000;
function maxLimitDaily(u) {
  return u && getAccess(u).status === "paid" ? LIMIT_NITRO : LIMIT_FREE;
}

// Pernah Nitro: punya masa paket berbayar di platform mana pun, sekarang aktif atau sudah habis.
function hasNitroHistory(u) {
  return !!u && Object.values(PAID_FIELD).some((f) => (u[f] || 0) > 0);
}

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role || "user", access: getAccess(u), platforms: getAccessAll(u), everNitro: hasNitroHistory(u) };
}

// Ubah satu user lalu simpan. Mengembalikan user terbaru, atau null jika tidak ada.
function updateUser(id, fn) {
  const users = loadUsers();
  const u = users.find((x) => x.id === id);
  if (!u) return null;
  fn(u);
  saveUsers(users);
  return u;
}

// Hapus user beserta sesinya.
function deleteUser(id) {
  const users = loadUsers();
  const idx = users.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  users.splice(idx, 1);
  saveUsers(users);
  for (const t of Object.keys(sessions)) {
    if (sessions[t].userId === id) delete sessions[t];
  }
  writeJson(SESSIONS_FILE, sessions);
  return true;
}

// Hanya user dengan role admin yang login melalui sesi admin khusus (aya_admin_sid) yang lolos.
function requireAdmin(req, res, next) {
  const userId = adminUserIdFromRequest(req);
  if (!userId) return res.status(401).json({ error: "Silakan login admin terlebih dahulu." });
  const u = findUserById(userId);
  if (!u || u.role !== "admin") return res.status(403).json({ error: "Khusus admin." });
  req.userId = userId;
  next();
}

function isAdminRequest(req) {
  const id = adminUserIdFromRequest(req);
  const u = id && findUserById(id);
  return !!u && u.role === "admin";
}

// Dipakai admin.js: tambah hari paket untuk user (dari akhir paket aktif atau dari sekarang).
function activateDays(email, days, platform = "whatsapp") {
  const users = loadUsers();
  const user = users.find((u) => u.email === String(email).toLowerCase());
  if (!user) return null;
  const field = PAID_FIELD[normPlatform(platform)];
  const base = Math.max(Date.now(), user[field] || 0);
  user[field] = base + Number(days) * DAY;
  saveUsers(users);
  return user;
}

function listUsers() {
  return loadUsers();
}

const sid = (token) => crypto.createHash("sha256").update(token).digest("hex").slice(0, 20);

// Batas sesi aktif per akun (sesuai teks di halaman Setting). Login baru di atas batas
// mengeluarkan sesi yang paling lama tidak dipakai.
const MAX_SESSIONS = 10;

function createSession(userId, meta = {}) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const ip = normIp(meta.ip);
  const scope = meta.scope === "admin" ? "admin" : "public";
  // Maksimal 1 sesi per IP per scope agar sesi admin dan dashboard publik tidak saling menimpa.
  if (ip) {
    for (const [t, s] of Object.entries(sessions)) {
      if (s.userId === userId && normIp(s.ip) === ip && (s.scope || "public") === scope) delete sessions[t];
    }
  }
  const active = Object.entries(sessions)
    .filter(([, s]) => s.userId === userId && (s.scope || "public") === scope && s.expires > now)
    .sort((a, b) => a[1].lastActive - b[1].lastActive);
  while (active.length >= MAX_SESSIONS) delete sessions[active.shift()[0]];
  sessions[token] = { userId, scope, expires: now + SESSION_TTL, device: meta.device || "", ip, created: now, lastActive: now };
  writeJson(SESSIONS_FILE, sessions);
  return token;
}

// Daftar sesi aktif milik user. Token tidak pernah dikirim, hanya id turunannya.
function listSessions(userId, currentToken) {
  return Object.entries(sessions)
    .filter(([, s]) => s.userId === userId && s.expires > Date.now())
    .map(([token, s]) => ({
      id: sid(token), device: s.device, ip: s.ip,
      lastActive: s.lastActive, current: token === currentToken,
    }))
    .sort((x, y) => y.lastActive - x.lastActive);
}

function deleteSessionById(userId, id, currentToken) {
  const token = Object.keys(sessions).find((t) => sessions[t].userId === userId && sid(t) === id);
  if (!token || token === currentToken) return false;
  delete sessions[token];
  writeJson(SESSIONS_FILE, sessions);
  return true;
}

// Semua sesi login aktif (untuk halaman admin). Token tidak pernah dikirim.
function listAllSessions() {
  return Object.entries(sessions)
    .filter(([, s]) => s.expires > Date.now())
    .map(([token, s]) => ({ id: sid(token), userId: s.userId, device: s.device, ip: s.ip, created: s.created, lastActive: s.lastActive }))
    .sort((a, b) => b.lastActive - a.lastActive);
}
function revokeSessionById(id) {
  const token = Object.keys(sessions).find((t) => sid(t) === id);
  if (!token) return false;
  delete sessions[token];
  writeJson(SESSIONS_FILE, sessions);
  return true;
}
function deleteUserSessions(userId) {
  for (const t of Object.keys(sessions)) if (sessions[t].userId === userId) delete sessions[t];
  writeJson(SESSIONS_FILE, sessions);
}

function deleteOtherSessions(userId, currentToken) {
  for (const t of Object.keys(sessions)) {
    if (sessions[t].userId === userId && t !== currentToken) delete sessions[t];
  }
  writeJson(SESSIONS_FILE, sessions);
}

function changeName(userId, name) {
  return updateUser(userId, (u) => { u.name = name; });
}

// Reset kata sandi oleh admin (tanpa kata sandi lama). Semua sesi user dicabut.
function resetPassword(userId, next) {
  if (!findUserById(userId)) return false;
  const { salt, hash } = hashPassword(next);
  updateUser(userId, (u) => { u.salt = salt; u.hash = hash; });
  deleteUserSessions(userId);
  return true;
}

// Ganti kata sandi. Mengembalikan false jika kata sandi lama salah.
function changePassword(userId, current, next, currentToken) {
  const user = findUserById(userId);
  if (!user || !verifyPassword(current, user)) return false;
  const { salt, hash } = hashPassword(next);
  updateUser(userId, (u) => { u.salt = salt; u.hash = hash; });
  deleteOtherSessions(userId, currentToken);
  return true;
}

function deleteSession(token) {
  if (sessions[token]) {
    delete sessions[token];
    writeJson(SESSIONS_FILE, sessions);
  }
}

function getCookieValue(req, name) {
  const header = req.headers.cookie || "";
  const match = header.split(";").map((c) => c.trim()).find((c) => c.startsWith(name + "="));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function getToken(req) {
  return getCookieValue(req, COOKIE);
}

function getAdminToken(req) {
  return getCookieValue(req, ADMIN_COOKIE);
}

function resolveSession(token, expectedScope) {
  const s = token && sessions[token];
  if (!s) return null;
  const scope = s.scope || "public";
  if (expectedScope && scope !== expectedScope) return null;
  const now = Date.now();
  if (s.expires < now) { deleteSession(token); return null; }
  // Sliding expiration: perpanjang otomatis 90 hari setiap kali user aktif (dibatasi tulis file tiap 5 menit).
  if (now - (s.lastActive || 0) > 5 * 60 * 1000) {
    s.lastActive = now;
    s.expires = now + SESSION_TTL;
    writeJson(SESSIONS_FILE, sessions);
  }
  return s.userId;
}

function userIdFromRequest(req) {
  return resolveSession(getToken(req), "public");
}

function adminUserIdFromRequest(req) {
  return resolveSession(getAdminToken(req), "admin");
}

function isSecure(req) {
  const xf = String((req && req.headers && req.headers["x-forwarded-proto"]) || "").toLowerCase();
  return process.env.COOKIE_SECURE === "1" || !!(req && req.secure) || xf === "https";
}
function setNamedCookie(req, res, name, token) {
  const parts = [`${name}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(SESSION_TTL / 1000)}`];
  if (isSecure(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}
function clearNamedCookie(req, res, name) {
  const parts = [`${name}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (isSecure(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}
function setCookie(req, res, token) {
  setNamedCookie(req, res, COOKIE, token);
}
function clearCookie(req, res) {
  clearNamedCookie(req, res, COOKIE);
}
function setAdminCookie(req, res, token) {
  setNamedCookie(req, res, ADMIN_COOKIE, token);
}
function clearAdminCookie(req, res) {
  clearNamedCookie(req, res, ADMIN_COOKIE);
}

function requireAuth(req, res, next) {
  const userId = userIdFromRequest(req);
  if (!userId) return res.status(401).json({ error: "Silakan login terlebih dahulu." });
  req.userId = userId;
  next();
}

function banMessage(ban) {
  const until = ban.until ? ` sampai ${new Date(ban.until).toLocaleDateString("id-ID")}` : " secara permanen";
  return `Bot ini dibanned oleh admin${until}.${ban.reason ? " Alasan: " + ban.reason : ""}`;
}

function findUserById(id) {
  return loadUsers().find((u) => u.id === id) || null;
}

module.exports = {
  validateRegister, createUser, findOrCreateGoogleUser, authenticate, publicUser,
  createSession, deleteSession, setCookie, clearCookie, setAdminCookie, clearAdminCookie,
  userIdFromRequest, adminUserIdFromRequest, requireAuth, findUserById, getToken, getAdminToken,
  loginBlocked, recordLoginFail, clearLoginFails, recentLoginFails,
  getAccess, getAccessAll, hasNitroHistory, startPlatformTrial, getTrialDays, setTrialDays, TRIAL_FIELD, PLATFORMS, PAID_FIELD, PLATFORM_NAME, normPlatform, maxOwners, maxLimitDaily, activateDays, listUsers,
  updateUser, deleteUser, requireAdmin, isAdminRequest,
  resetPassword, listSessions, listAllSessions, revokeSessionById, deleteUserSessions, banMessage, deleteSessionById, deleteOtherSessions, changeName, changePassword, sid,
  AVATAR_DIR: path.join(DATA_DIR, "avatars"),
};
