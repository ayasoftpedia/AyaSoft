// Game grup: kuis, family100, dan tebakgambar.
//  - kuis / tebakgambar: satu pertanyaan per grup. Jawaban benar pertama dapat hadiah.
//  - family100: tebak semua jawaban dalam satu daftar. Setiap jawaban benar dapat hadiah.
// Hadiah memakai balance dan XP dari economy.js. State game hanya di memori (hilang saat bot restart).
const E = require("./economy");
const gamemore = require("./gamemore"); // game tambahan (tebakkata, math, tictactoe, bom, sloth, dst.)

const ACTIONS = new Set(["kuis", "family100", "tebakgambar", ...gamemore.ACTIONS]);

const TIME = { kuis: 30_000, tebakgambar: 40_000, family100: 120_000 };
const REWARD = { kuis: 2500, tebakgambar: 3500, family100: 1000 };

// Bank soal (singkat, dipilih acak, tidak diulang sampai habis).
const KUIS = [
  { q: "Apa ibu kota Jepang?", a: ["tokyo"] },
  { q: "Berapa jumlah sisi segi enam?", a: ["6", "enam"] },
  { q: "Apa lambang kimia dari emas?", a: ["au"] },
  { q: "Siapa penulis novel Laskar Pelangi?", a: ["andrea hirata"] },
  { q: "Benua apa yang terbesar di dunia?", a: ["asia"] },
  { q: "Hewan darat tercepat di dunia?", a: ["cheetah", "gepard"] },
  { q: "Berapa jumlah benua di dunia?", a: ["7", "tujuh"] },
  { q: "Planet terbesar di tata surya?", a: ["jupiter"] },
  { q: "Apa mata uang Jepang?", a: ["yen"] },
  { q: "Apa ibu kota Australia?", a: ["canberra"] },
  { q: "Samudra apa yang terluas di dunia?", a: ["pasifik", "samudra pasifik"] },
  { q: "Sungai apa yang terpanjang di dunia?", a: ["nil", "sungai nil"] },
  { q: "Bahasa resmi negara Brasil adalah?", a: ["portugis"] },
  { q: "Selain Soekarno, siapa proklamator kemerdekaan Indonesia?", a: ["hatta", "mohammad hatta", "muhammad hatta"] },
  { q: "Warna apa hasil campuran biru dan kuning?", a: ["hijau"] },
  { q: "Berapa jumlah sisi segitiga?", a: ["3", "tiga"] },
  { q: "Organ tubuh untuk bernapas disebut?", a: ["paru paru", "paru"] },
  { q: "Berapa hari dalam tahun kabisat?", a: ["366"] },
];

const TEBAKGAMBAR = [
  { q: "🐱🐟", a: ["kucing"] },
  { q: "🌧️💧", a: ["hujan"] },
  { q: "🏖️🌊", a: ["pantai"] },
  { q: "🐟🐠", a: ["ikan"] },
  { q: "🍌🐒", a: ["monyet", "kera"] },
  { q: "💨🚗", a: ["mobil"] },
  { q: "⚽🥅", a: ["sepak bola", "sepakbola"] },
  { q: "🌙⭐", a: ["malam"] },
  { q: "🦁👑", a: ["singa"] },
  { q: "🍎🌳", a: ["apel", "pohon apel"] },
  { q: "🐄🥛", a: ["sapi"] },
  { q: "🏠🔑", a: ["rumah"] },
];

const FAMILY100 = [
  { q: "Sebutkan buah berwarna merah", a: ["apel", "stroberi", "ceri", "delima", "semangka"] },
  { q: "Sebutkan hewan yang hidup di air", a: ["ikan", "paus", "lumba lumba", "hiu", "kura kura"] },
  { q: "Sebutkan negara di Asia Tenggara", a: ["indonesia", "malaysia", "thailand", "vietnam", "filipina", "singapura"] },
  { q: "Sebutkan alat transportasi darat", a: ["mobil", "motor", "sepeda", "bus", "kereta", "becak"] },
];

// Normalisasi: huruf kecil, tanpa tanda baca, spasi tunggal. "Paru-paru" dan "paru paru" dianggap sama.
const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

const used = new Map(); // "<bank>|<uid>" -> Set indeks soal yang sudah keluar
function pickFrom(bank, key) {
  if (!used.has(key)) used.set(key, new Set());
  const seen = used.get(key);
  if (seen.size >= bank.length) seen.clear();
  let i;
  do { i = Math.floor(Math.random() * bank.length); } while (seen.has(i));
  seen.add(i);
  return bank[i];
}

// Game aktif per grup: key "<uid>|<jid>".
const active = new Map();
const keyOf = (uid, jid) => `${uid}|${jid}`;

function rp(n) { return Number(n || 0).toLocaleString("id-ID"); }

function reward(uid, phone, amount, xp) {
  E.update(uid, phone, (u) => { u.balance += amount; if (xp) E.grantXp(u, xp); });
}

// ---------- kuis & tebakgambar ----------
function startSingle(kind, { sock, uid, jid, bank, label }) {
  const key = keyOf(uid, jid);
  if (active.has(key) || gamemore.has(uid, jid)) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const item = pickFrom(bank, `${kind}|${uid}`);
  const secs = TIME[kind] / 1000;
  const state = { kind, sock, uid, jid, answers: item.a.map(norm), done: false };
  state.timer = setTimeout(() => {
    if (state.done) return;
    state.done = true;
    active.delete(key);
    sock.sendMessage(jid, { text: `⏰ Waktu habis!\nJawabannya: *${item.a[0]}*` }).catch(() => {});
  }, TIME[kind]);
  active.set(key, state);
  state.text = item.q;
  sock.sendMessage(jid, { text: `*[ ${label} ]*\n\n${item.q}\n\nJawab dalam ${secs} detik. Hadiah: ${rp(REWARD[kind])} balance.` }).catch(() => {});
  return null;
}

// ---------- family100 ----------
function startFamily(ctx) {
  const { sock, uid, jid } = ctx;
  const key = keyOf(uid, jid);
  if (active.has(key) || gamemore.has(uid, jid)) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const item = pickFrom(FAMILY100, `family100|${uid}`);
  const state = { kind: "family100", sock, uid, jid, answers: item.a.map(norm), revealed: new Set(), done: false };
  state.timer = setTimeout(() => endFamily(key, "Waktu habis."), TIME.family100);
  active.set(key, state);
  state.list = item.a;
  sock.sendMessage(jid, { text: `*[ Family 100 ]*\n\n${item.q}\n\nTebak jawabannya, ${state.answers.length} jawaban. Waktu ${TIME.family100 / 1000} detik.\nSetiap jawaban benar: ${REWARD.family100} balance.` }).catch(() => {});
  return null;
}

function endFamily(key, reason) {
  const st = active.get(key);
  if (!st || st.done) return;
  st.done = true;
  clearTimeout(st.timer);
  active.delete(key);
  const lines = st.list.map((a, i) => `${i + 1}. ${st.revealed.has(i) ? "✅ " : "❌ "}${a}`);
  st.sock.sendMessage(st.jid, { text: `*Family 100 selesai.* ${reason}\n\n${lines.join("\n")}` }).catch(() => {});
}

// ---------- dispatch command ----------
async function run({ sock, jid, m, uid, name, args = [], sender, settings, say }) {
  const isGroup = jid.endsWith("@g.us");

  if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
  if (gamemore.ACTIONS.has(name)) return gamemore.run({ sock, jid, m, uid, name, args, sender, settings, say, busy: (k) => active.has(k) });
  const ctx = { sock, uid, jid };
  let err = null;
  if (name === "kuis") err = startSingle("kuis", { ...ctx, bank: KUIS, label: "KUIS" });
  else if (name === "tebakgambar") err = startSingle("tebakgambar", { ...ctx, bank: TEBAKGAMBAR, label: "TEBAK GAMBAR" });
  else if (name === "family100") err = startFamily(ctx);
  if (err) return say(err);
}

// ---------- jawaban dari chat grup (bukan command) ----------
// Dipanggil dari handler untuk setiap pesan grup. Mengembalikan true bila pesan dipakai sebagai jawaban.
async function inspect({ sock, uid, jid, m, sender, text, prefixChars }) {
  if (await gamemore.inspect({ sock, uid, jid, m, sender, text, prefixChars }).catch(() => false)) return true;
  const st = active.get(keyOf(uid, jid));
  if (!st || st.done) return false;
  const t = String(text || "").trim();
  if (!t) return false;
  // Pesan yang diawali prefix dianggap command, bukan jawaban.
  if ([...(prefixChars || "")].some((p) => t.startsWith(p))) return false;
  const guess = norm(t);
  if (!guess) return false;
  const senderJid = m.key.participant || m.key.remoteJid;
  const mention = [senderJid];

  if (st.kind === "family100") {
    const idx = st.answers.findIndex((a, i) => a === guess && !st.revealed.has(i));
    if (idx < 0) return false;
    st.revealed.add(idx);
    reward(uid, sender, REWARD.family100, 20);
    await sock.sendMessage(jid, { text: `✅ @${sender} benar: *${st.list[idx]}* (+${REWARD.family100} balance)`, mentions: mention }).catch(() => {});
    if (st.revealed.size === st.answers.length) endFamily(keyOf(uid, jid), "Semua jawaban sudah ditemukan!");
    return true;
  }

  // kuis / tebakgambar: jawaban benar pertama menang.
  if (!st.answers.includes(guess)) return false;
  st.done = true;
  clearTimeout(st.timer);
  active.delete(keyOf(uid, jid));
  reward(uid, sender, REWARD[st.kind], 50);
  await sock.sendMessage(jid, { text: `🎉 @${sender} benar! Hadiah ${rp(REWARD[st.kind])} balance, +20 XP.`, mentions: mention }).catch(() => {});
  return true;
}

module.exports = { ACTIONS, run, inspect, banks: { KUIS, TEBAKGAMBAR, FAMILY100 } };
