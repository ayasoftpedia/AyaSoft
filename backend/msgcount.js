// Hitung total pesan per member di setiap grup, untuk setiap bot.
//  - `totalpesan [on|off]`: aktifkan atau matikan penghitungan. Tanpa pilihan: beralih.
//  - `listtotalpesan` (di dalam grup): tampilkan SELURUH member grup yang ada sekarang, lengkap dengan tag,
//    beserta jumlah pesannya. Member yang sudah keluar otomatis tidak tampil.
// Data: DATA_DIR/users/<uid>/msgcount.json  =>  { "<jid grup>": { "<nomor>": { total, name, last } } }
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");
const U = require("./userdata");

const ACTIONS = new Set(["totalpesan", "listtotalpesan"]);
const fileOf = (uid) => path.join(DATA_DIR, "users", uid, "msgcount.json");
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const cache = new Map(); // uid -> data
const timers = new Map();

function load(uid) {
  if (!cache.has(uid)) {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(fileOf(uid), "utf8")); } catch (_) {}
    cache.set(uid, d);
  }
  return cache.get(uid);
}

// Tulis langsung ke disk secara atomik (tanpa delay) agar tidak ada pesan yang hilang.
function save(uid) {
  try {
    const f = fileOf(uid);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(load(uid)));
    fs.renameSync(tmp, f);
  } catch (_) {}
}

const enabled = (uid) => !!U.getSettings(uid).totalPesan;

// Dipanggil dari handler untuk setiap pesan grup masuk (langsung tercatat tanpa delay).
function count(uid, { jid, phone, altPhone, name }) {
  if (!uid || !jid || !jid.endsWith("@g.us") || !enabled(uid)) return;
  const key = altPhone || phone;
  if (!key) return;
  const d = load(uid);
  const g = d[jid] || (d[jid] = {});
  const e = g[key] || (g[key] = { total: 0, name: "", last: 0 });
  e.total += 1;
  if (name) e.name = String(name).slice(0, 60);
  e.last = Date.now();
  save(uid);
}

async function run({ uid, name, args, say, sock, jid, isGroup, botPhone }) {
  if (name === "totalpesan") {
    const on = enabled(uid);
    const arg = args[0] === undefined ? undefined : String(args[0]).toLowerCase();
    if (arg === "reset") {
      if (!isGroup) return say("Perintah reset hanya bisa dipakai di dalam grup.");
      const d = load(uid);
      delete d[jid];
      save(uid);
      return say("Data total pesan di grup ini berhasil direset.");
    }
    let want;
    if (arg === undefined) want = !on;
    else if (["on", "aktif", "1", "true"].includes(arg)) want = true;
    else if (["off", "nonaktif", "0", "false"].includes(arg)) want = false;
    else return say("Tulis on, off, atau reset.\nContoh: totalpesan on");
    U.setSettings(uid, { totalPesan: want });
    return say(want
      ? "Penghitungan total pesan diaktifkan. Semua pesan grup mulai dihitung langsung dari sekarang."
      : "Penghitungan total pesan dinonaktifkan. Data yang sudah tersimpan tetap ada.");
  }

  // listtotalpesan: hanya di grup
  if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
  const meta = await sock.groupMetadata(jid);
  const data = load(uid);
  const stored = data[jid] || {};

  // Member sekarang. Pencocokan lewat nomor biasa maupun nomor PN (untuk ID LID), tanpa duplikasi kunci.
  const members = meta.participants
    .map((p) => {
      const keys = [...new Set([phoneOf(p.id), phoneOf(p.phoneNumber)].filter(Boolean))];
      const hits = keys.map((k) => stored[k]).filter(Boolean);
      const total = hits.reduce((n, h) => n + h.total, 0);
      const nm = hits.map((h) => h.name).find(Boolean) || "";
      const show = phoneOf(p.phoneNumber) || phoneOf(p.id);
      const mentionJid = p.phoneNumber || p.id;
      const isBot = show === botPhone;
      return { show, mentionJid, total, name: nm, keys, isBot };
    })
    .filter((m) => !m.isBot || m.total > 0)
    .sort((a, b) => b.total - a.total);

  // Bersihkan data member yang sudah keluar, supaya file tidak membengkak.
  const current = new Set(members.flatMap((m) => m.keys));
  let pruned = false;
  for (const k of Object.keys(stored)) {
    if (!current.has(k)) { delete stored[k]; pruned = true; }
  }
  if (pruned) { data[jid] = stored; save(uid); }

  const grand = members.reduce((n, m) => n + m.total, 0);
  const lines = ["*List Total Pesan*", ""];
  for (const m of members) lines.push(`- @${m.show}: ${m.total}`);
  lines.push("", `Total: ${grand}`);
  if (!enabled(uid)) lines.push("", "Penghitungan belum aktif. Aktifkan dengan totalpesan on.");
  return sock.sendMessage(jid, {
    text: lines.join("\n"),
    mentions: members.map((m) => m.mentionJid),
  });
}

module.exports = { ACTIONS, count, run };
