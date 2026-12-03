// Kelompok 1 command: pengelolaan data owner (del*/reset*) dan cek sewa grup.
// del<x> <jumlah> mengurangi nilai; reset<x> mengosongkan nilai (atau mencabut premium).
const E = require("./economy");
const sewa = require("./sewa");
const { targetsOf } = require("./groupadmin");

const ACTIONS = new Set([
  "delbalance", "dellevel", "dellimit", "delxp",
  "resetbalance", "resetlevel", "resetxp", "resetpremium",
  "cekgroupsewa", "cleangroupsewa", "listgroupnosewa",
]);

const phoneOfJid = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
function leftText(ms) {
  if (ms <= 0) return "habis";
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), mi = Math.floor((ms % HOUR) / MIN);
  if (d > 0) return `${d} hari ${h} jam`;
  if (h > 0) return `${h} jam ${mi} menit`;
  return `${Math.max(1, mi)} menit`;
}

async function run({ uid, sock, jid, m, name, args, settings, say }) {
  if (name === "cekgroupsewa") {
    const now = Date.now();
    const entries = Object.entries(sewa.list(uid));
    if (!entries.length) return say("Belum ada grup yang punya data sewa.");
    const lines = entries.map(([g, s], i) => `${i + 1}. ${g}\n   ${s.until > now ? "Aktif, sisa " + leftText(s.until - now) : "Sudah habis"}`);
    return say(["Daftar sewa grup:", ...lines].join("\n"));
  }

  if (name === "cleangroupsewa") {
    const now = Date.now();
    const expired = Object.entries(sewa.list(uid)).filter(([, s]) => s.until <= now).map(([g]) => g);
    for (const g of expired) sewa.del(uid, g);
    return say(expired.length ? `${expired.length} data sewa grup yang sudah habis dihapus.` : "Tidak ada data sewa yang sudah habis.");
  }

  if (name === "listgroupnosewa") {
    const groups = Object.values(await sock.groupFetchAllParticipating());
    const without = groups.filter((g) => !sewa.isActive(uid, g.id));
    if (!without.length) return say("Semua grup sudah punya sewa aktif.");
    return say(["Grup tanpa sewa aktif:", ...without.map((g, i) => `${i + 1}. ${g.subject || "(tanpa nama)"}\n   ${g.id}`)].join("\n"));
  }

  // Command data owner: butuh sasaran (tag, reply, atau nomor).
  const targets = targetsOf(m, args);
  if (!targets.length) return say(`Tag, reply, atau tulis nomor sasaran.\nContoh: !${name} @user${name.startsWith("reset") ? "" : " 100"}`);
  const phone = phoneOfJid(targets[0]);
  const targetDigits = targets.map(phoneOfJid);
  const amountArg = [...args].reverse().find((a) => /^\d+$/.test(a) && !targetDigits.includes(a));
  const n = amountArg === undefined ? NaN : Math.floor(Number(amountArg));
  const needAmount = () => say(`Tulis jumlahnya.\nContoh: !${name} @user 100`);
  const cur = E.getUser(uid, phone);

  switch (name) {
    case "resetbalance":
      E.adminEdit(uid, phone, { balance: 0 }, settings);
      return say(`Saldo ${phone} direset ke 0.`);
    case "resetlevel":
      E.adminEdit(uid, phone, { level: 0, xp: 0 }, settings);
      return say(`Level dan XP ${phone} direset ke 0.`);
    case "resetxp":
      E.adminEdit(uid, phone, { xp: 0 }, settings);
      return say(`XP ${phone} direset ke 0.`);
    case "resetpremium":
      E.delPremium(uid, phone, settings);
      return say(`Premium ${phone} dicabut.`);
    case "delbalance":
      if (!(n >= 1)) return needAmount();
      E.adminEdit(uid, phone, { addBalance: -n }, settings);
      return say(`Saldo ${phone} dikurangi ${n}.`);
    case "dellevel":
      if (!(n >= 1)) return needAmount();
      E.adminEdit(uid, phone, { level: Math.max(0, cur.level - n) }, settings);
      return say(`Level ${phone} dikurangi ${n} (sekarang ${Math.max(0, cur.level - n)}).`);
    case "delxp":
      if (!(n >= 1)) return needAmount();
      E.adminEdit(uid, phone, { xp: Math.max(0, cur.xp - n) }, settings);
      return say(`XP ${phone} dikurangi ${n} (sekarang ${Math.max(0, cur.xp - n)}).`);
    case "dellimit": {
      // Mengurangi sisa limit hari ini: pemakaian limit ditambah n.
      if (!(n >= 1)) return needAmount();
      const res = E.adminEdit(uid, phone, { addLimit: -n }, settings);
      return say(`Limit hari ini ${phone} dikurangi ${n}. Sekarang: ${res.limit}.`);
    }
    default:
      return;
  }
}

module.exports = { ACTIONS, run };
