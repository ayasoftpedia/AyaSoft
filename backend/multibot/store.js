// Penyimpanan data bot Telegram/Discord per user: token (dienkripsi), owner, pengaturan chat, toko.
// Lokasi: <DATA_DIR>/users/<uid>/multibot.json. Token tidak pernah dikirim balik ke browser.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DATA_DIR } = require("../config");
const U = require("../userdata");

const KEY_FILE = path.join(DATA_DIR, "multibot.key");
let KEY = null;
function key() {
  if (KEY) return KEY;
  try {
    KEY = Buffer.from(fs.readFileSync(KEY_FILE, "utf8").trim(), "hex");
    if (KEY.length === 32) return KEY;
  } catch (_) {}
  KEY = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(KEY_FILE, KEY.toString("hex"), { mode: 0o600 });
  return KEY;
}

function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return `v1:${iv.toString("hex")}:${c.getAuthTag().toString("hex")}:${enc.toString("hex")}`;
}
function open(blob) {
  try {
    const [v, iv, tag, enc] = String(blob || "").split(":");
    if (v !== "v1") return "";
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "hex"));
    d.setAuthTag(Buffer.from(tag, "hex"));
    return Buffer.concat([d.update(Buffer.from(enc, "hex")), d.final()]).toString("utf8");
  } catch (_) { return ""; }
}

const fileOf = (uid) => path.join(U.dirOf(uid), "multibot.json");
const cache = new Map(); // uid -> data (satu proses, jadi aman)

const blank = () => ({
  telegram: { token: "", enabled: false, owners: [] },
  discord: { token: "", enabled: false, owners: [], memberIntent: false },
  chats: {},
  shop: { payInfo: "", products: [], orders: [], seq: 0 },
  extra: {},
});

function load(uid) {
  if (cache.has(uid)) return cache.get(uid);
  let d = {};
  try { d = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch (_) {}
  const b = blank();
  const data = {
    telegram: { ...b.telegram, ...(d.telegram || {}) },
    discord: { ...b.discord, ...(d.discord || {}) },
    chats: d.chats || {},
    shop: { ...b.shop, ...(d.shop || {}) },
    extra: d.extra || {},
  };
  cache.set(uid, data);
  return data;
}

let timers = new Map();
function save(uid) {
  // Tulis tertunda 300 ms supaya banyak perubahan beruntun (spam counter) tidak membebani disk.
  if (timers.has(uid)) return;
  timers.set(uid, setTimeout(() => { timers.delete(uid); flush(uid); }, 300));
}
function flush(uid) {
  const d = cache.get(uid);
  if (!d) return;
  const file = fileOf(uid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function flushAll() {
  for (const [uid, t] of timers) { clearTimeout(t); timers.delete(uid); flush(uid); }
}

const getToken = (uid, p) => open(load(uid)[p].token);
const setToken = (uid, p, token) => { const d = load(uid); d[p].token = token ? seal(token) : ""; if (!token) d[p].enabled = false; save(uid); flush(uid); };
const hasToken = (uid, p) => !!load(uid)[p].token;
const tokenHint = (uid, p) => { const t = getToken(uid, p); return t ? `••••${t.slice(-4)}` : ""; };

function chat(uid, id) {
  const d = load(uid);
  if (!d.chats[id]) d.chats[id] = { antilink: false, antispam: false, welcome: false, welcomeText: "", warns: {} };
  return d.chats[id];
}

function extra(uid, platform) {
  const d = load(uid);
  if (!d.extra) d.extra = {};
  if (!d.extra[platform]) d.extra[platform] = {};
  return d.extra[platform];
}

module.exports = { load, save, flush, flushAll, getToken, setToken, hasToken, tokenHint, chat, extra };
