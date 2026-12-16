// Sistem kode redeem.
//   createredeem <tipe> <jumlah> [maxUses] [kode]  : buat kode baru (owner)
//     tipe: balance | premium (hari) | limit | xp
//   deleteredeem <kode>                            : hapus kode (owner)
//   listredeem                                     : daftar semua kode (owner)
//   inforedeem <kode>                               : detail satu kode (owner)
//   redeem <kode>                                   : klaim kode (semua orang)
// Data per bot di DATA_DIR/users/<uid>/redeem.json:
//   { "<KODE>": { type, amount, maxUses, usedBy: [nomor...], createdAt, note } }
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");
const E = require("./economy");

const ACTIONS = new Set(["createredeem", "deleteredeem", "listredeem", "inforedeem", "redeem"]);
const TYPES = { balance: "Balance", premium: "Premium (hari)", limit: "Limit", xp: "XP" };
const rp = (n) => Number(n || 0).toLocaleString("id-ID");

const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "redeem.json");
function load(uid) {
  try { return JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch { return {}; }
}
function save(uid, db) {
  fs.mkdirSync(path.dirname(fileOf(uid)), { recursive: true });
  fs.writeFileSync(fileOf(uid), JSON.stringify(db, null, 2));
}

function randomCode(len = 8) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // tanpa 0/O/1/I biar tidak rancu
  let s = "";
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function applyReward(uid, phone, type, amount, settings) {
  if (type === "balance") return E.update(uid, phone, (u) => { u.balance += amount; });
  if (type === "premium") return E.addPremium(uid, phone, amount, settings);
  if (type === "limit") return E.update(uid, phone, (u) => { u.limitUsed = Math.max(0, u.limitUsed - amount); });
  if (type === "xp") return E.addXp(uid, phone, amount, settings);
}

async function run({ uid, name, args, sender, settings, isOwner, say, prefix }) {
  const p = prefix || "!";
  const db = load(uid);

  if (name === "createredeem") {
    if (!isOwner) return; // dijaga juga lewat cons di defaults.json; pengaman ganda
    const type = (args[0] || "").toLowerCase();
    if (!TYPES[type]) return say(`Tipe tidak dikenal.\nPilihan: balance, premium, limit, xp\nContoh: ${p}createredeem balance 5000 10`);
    const amount = parseInt(args[1], 10);
    if (!(amount > 0)) return say(`Tulis jumlah hadiah (angka lebih dari 0).\nContoh: ${p}createredeem ${type} 5000 10`);
    const maxUses = args[2] && /^\d+$/.test(args[2]) ? Math.max(1, parseInt(args[2], 10)) : 1;
    let code = args[3] ? args[3].toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) : randomCode();
    if (!code) return say("Kode custom tidak valid (huruf/angka saja).");
    if (db[code]) return say(`Kode *${code}* sudah dipakai. Pilih kode lain atau kosongkan untuk dibuat otomatis.`);
    db[code] = { type, amount, maxUses, usedBy: [], createdAt: Date.now() };
    save(uid, db);
    return say(`✅ *KODE REDEEM DIBUAT*\n\nKode    : *${code}*\nHadiah  : ${TYPES[type]} ${type === "premium" ? amount + " hari" : rp(amount)}\nMax pakai: ${maxUses}x\n\nBagikan kode ini. Klaim dengan: ${p}redeem ${code}`);
  }

  if (name === "deleteredeem") {
    if (!isOwner) return;
    const code = (args[0] || "").toUpperCase();
    if (!code) return say(`Tulis kode yang mau dihapus.\nContoh: ${p}deleteredeem ${randomCode()}`);
    if (!db[code]) return say(`Kode *${code}* tidak ditemukan.`);
    delete db[code];
    save(uid, db);
    return say(`Kode *${code}* dihapus.`);
  }

  if (name === "listredeem") {
    if (!isOwner) return;
    const codes = Object.keys(db);
    if (!codes.length) return say("Belum ada kode redeem.");
    const lines = codes.map((c) => { const r = db[c]; return `• ${c} — ${TYPES[r.type]} ${r.type === "premium" ? r.amount + " hari" : rp(r.amount)} (${r.usedBy.length}/${r.maxUses} dipakai)`; });
    return say(`*DAFTAR KODE REDEEM (${codes.length})*\n\n${lines.join("\n")}`);
  }

  if (name === "inforedeem") {
    if (!isOwner) return;
    const code = (args[0] || "").toUpperCase();
    const r = db[code];
    if (!r) return say(`Kode *${code || "-"}* tidak ditemukan.`);
    const fmt = (t) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(t));
    return say([
      `*INFO KODE ${code}*`, "",
      `• Hadiah   : ${TYPES[r.type]} ${r.type === "premium" ? r.amount + " hari" : rp(r.amount)}`,
      `• Dipakai  : ${r.usedBy.length}/${r.maxUses}`,
      `• Dibuat   : ${fmt(r.createdAt)}`,
      r.usedBy.length ? `• Oleh     : ${r.usedBy.join(", ")}` : null,
    ].filter(Boolean).join("\n"));
  }

  if (name === "redeem") {
    const code = (args[0] || "").toUpperCase();
    if (!code) return say(`Tulis kode redeem.\nContoh: ${p}redeem ${randomCode()}`);
    global.__ayaRedeemLock ??= new Set();
    const lockKey = `${uid}:${code}`;
    if (global.__ayaRedeemLock.has(lockKey)) return say("Kode sedang diproses, coba lagi sebentar.");
    global.__ayaRedeemLock.add(lockKey);
    try {
      const freshDb = load(uid);
      const r = freshDb[code];
      if (!r) return say(`Kode *${code}* tidak ditemukan atau sudah tidak berlaku.`);
      if (r.usedBy.includes(sender)) return say("Kamu sudah pernah mengklaim kode ini.");
      if (r.usedBy.length >= r.maxUses) return say("Kode ini sudah mencapai batas pemakaian.");
      r.usedBy.push(sender);
      save(uid, freshDb);
      applyReward(uid, sender, r.type, r.amount, settings);
      return say(`🎉 Kode *${code}* berhasil diklaim!\nHadiah: ${TYPES[r.type]} ${r.type === "premium" ? r.amount + " hari" : rp(r.amount)}`);
    } finally {
      global.__ayaRedeemLock.delete(lockKey);
    }
  }
}

module.exports = { ACTIONS, run };
