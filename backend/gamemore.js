// Game grup tambahan. Dipanggil dari game.js (run dan inspect), jadi handler.js tidak perlu diubah.
//  Kuis jawaban teks : tebakkata, tebakbendera, tebakemoji, tekateki, asahotak, caklontong, siapakahaku,
//                      susunkata, susunkalimat, susunlirik, math [mudah|sedang|susah]
//  Bantuan           : hint (petunjuk huruf), nyerah (menyerah / mengakhiri game)
//  Tanpa state       : truth, dare
//  Multi pemain      : tictactoe @lawan, bom (4x4, 3 bom), tebakbom (3x3, 1 bom)
//  Taruhan           : sloth <taruhan>
// Hadiah memakai balance dan XP dari economy.js. State game hanya di memori (hilang saat bot restart).
const E = require("./economy");
const groupadmin = require("./groupadmin");
const BANKS = require("./gamebanks");

const QUIZ = {
  tebakkata:    { label: "TEBAK KATA",    time: 40, reward: 2500, head: "Tebak kata dari petunjuk ini:" },
  tebakbendera: { label: "TEBAK BENDERA", time: 30, reward: 2500, head: "Bendera negara apakah ini?" },
  tebakemoji:   { label: "TEBAK EMOJI",   time: 30, reward: 2500, head: "Apa arti emoji ini?" },
  tekateki:     { label: "TEKA-TEKI",     time: 40, reward: 3500, head: "" },
  asahotak:     { label: "ASAH OTAK",     time: 60, reward: 5000, head: "" },
  caklontong:   { label: "CAK LONTONG",   time: 60, reward: 5000, head: "" },
  siapakahaku:  { label: "SIAPAKAH AKU",  time: 40, reward: 3500, head: "" },
  susunkata:    { label: "SUSUN KATA",    time: 45, reward: 3500, head: "Susun huruf-huruf ini menjadi kata yang benar:" },
  susunkalimat: { label: "SUSUN KALIMAT", time: 75, reward: 5000, head: "Susun kata-kata ini menjadi kalimat (peribahasa) yang benar:" },
  susunlirik:   { label: "SUSUN LIRIK",   time: 75, reward: 5000, head: "Susun kata-kata ini menjadi baris lagu daerah yang benar:" },
};
const MATH = {
  mudah:  { time: 25, reward: 1500 },
  sedang: { time: 40, reward: 3000 },
  susah:  { time: 60, reward: 6000 },
};
const BOM = {
  bom:      { label: "BOM",      cols: 4, cells: 16, bombs: 3, safeReward: 500, penalty: 1000 },
  tebakbom: { label: "TEBAK BOM", cols: 3, cells: 9,  bombs: 1, safeReward: 750, penalty: 1500 },
};
const TTT_REWARD = 150;
const SLOT = { symbols: ["🍒", "🍋", "🍇", "🔔", "⭐", "💎"], min: 10, max: 5000 };

const ACTIONS = new Set([
  ...Object.keys(QUIZ), "math", "hint", "nyerah", "truth", "dare", "tictactoe", "bom", "tebakbom", "sloth",
]);

const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const rp = (n) => Number(n || 0).toLocaleString("id-ID");
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const jidOfPhone = (p) => `${p}@s.whatsapp.net`;
const keyOf = (uid, jid) => `${uid}|${jid}`;

// Game aktif per grup (satu game dalam satu waktu).
const games = new Map();
const has = (uid, jid) => games.has(keyOf(uid, jid));

// Soal tidak diulang sampai bank habis.
const seen = new Map();
function pick(bank, tag) {
  if (!seen.has(tag)) seen.set(tag, new Set());
  const s = seen.get(tag);
  if (s.size >= bank.length) s.clear();
  let i;
  do { i = rand(0, bank.length - 1); } while (s.has(i));
  s.add(i);
  return bank[i];
}
function shuffled(arr, notSameAs) {
  const a = [...arr];
  for (let tries = 0; tries < 20; tries++) {
    for (let i = a.length - 1; i > 0; i--) { const j = rand(0, i); [a[i], a[j]] = [a[j], a[i]]; }
    if (a.length < 2 || a.join(" ") !== notSameAs) break;
  }
  return a;
}

function giveReward(uid, phone, amount, xp) {
  E.update(uid, phone, (u) => { u.balance += amount; if (xp) E.grantXp(u, xp); });
}
function finish(key) {
  const st = games.get(key);
  if (!st) return null;
  st.done = true;
  clearTimeout(st.timer);
  games.delete(key);
  return st;
}
const send = (sock, jid, text, mentions = []) => sock.sendMessage(jid, { text, mentions }).catch(() => {});

// ---------- kuis jawaban teks ----------
function buildQuestion(kind) {
  const q = QUIZ[kind];
  const item = pick(BANKS[kind], `q|${kind}`);
  if (kind === "susunkata") {
    const word = typeof item === "string" ? item : (item.w || item.q || "");
    const rawAns = typeof item === "string" ? [item] : (Array.isArray(item.a) ? item.a : [item.a || word]);
    const letters = word.replace(/\s+/g, "").split("");
    const scr = shuffled(letters, word.replace(/\s+/g, "")).join(" ").toUpperCase();
    const answers = [...new Set([...rawAns, word, word.replace(/\s+/g, "")].filter(Boolean))];
    return { text: `${q.head}\n\n*${scr}*`, answers, shown: word };
  }
  if (kind === "susunkalimat" || kind === "susunlirik") {
    const words = shuffled(item.s.split(/\s+/), item.s).join("  /  ");
    return { text: `${q.head}\n\n*${words}*`, answers: item.a, shown: item.a[0] };
  }
  const head = q.head ? `${q.head}\n\n` : "";
  return { text: `${head}${item.q}`, answers: item.a, shown: item.a[0], note: item.note };
}

function startQuiz(kind, ctx) {
  const { sock, uid, jid, busy } = ctx;
  const key = keyOf(uid, jid);
  if (games.has(key) || (busy && busy(key))) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const q = QUIZ[kind];
  const b = buildQuestion(kind);
  const st = { kind, sock, uid, jid, answers: b.answers.map(norm), shown: b.shown, note: b.note, reward: q.reward, hints: 0, done: false };
  st.timer = setTimeout(() => {
    if (st.done) return;
    finish(key);
    send(sock, jid, `⏰ Waktu habis!\nJawabannya: *${st.shown}*${st.note ? `\n${st.note}` : ""}`);
  }, q.time * 1000);
  games.set(key, st);
  send(sock, jid, `*[ ${q.label} ]*\n\n${b.text}\n\nJawab dalam ${q.time} detik. Hadiah: ${rp(q.reward)} balance.\nPakai command *hint* untuk petunjuk atau *nyerah* untuk menyerah.`);
  return null;
}

function startMath(ctx, levelArg) {
  const { sock, uid, jid, busy } = ctx;
  const key = keyOf(uid, jid);
  if (games.has(key) || (busy && busy(key))) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const lv = { easy: "mudah", medium: "sedang", hard: "susah" }[String(levelArg || "").toLowerCase()] || String(levelArg || "sedang").toLowerCase();
  const cfg = MATH[lv];
  if (!cfg) return "Tingkat tidak dikenal. Pilih: mudah, sedang, atau susah.\nContoh: math susah";
  let text, ans;
  if (lv === "mudah") {
    const a = rand(5, 60), b = rand(5, 60);
    if (Math.random() < 0.5) { text = `${a} + ${b}`; ans = a + b; } else { const [x, y] = a >= b ? [a, b] : [b, a]; text = `${x} - ${y}`; ans = x - y; }
  } else if (lv === "sedang") {
    const r = rand(0, 2);
    if (r === 0) { const a = rand(3, 15), b = rand(3, 15); text = `${a} × ${b}`; ans = a * b; }
    else if (r === 1) { const a = rand(50, 500), b = rand(50, 500); text = `${a} + ${b}`; ans = a + b; }
    else { const b = rand(3, 12), ans0 = rand(3, 20); text = `${b * ans0} ÷ ${b}`; ans = ans0; }
  } else {
    const r = rand(0, 1);
    if (r === 0) { const a = rand(6, 20), b = rand(6, 20), c = rand(10, 99); text = `${a} × ${b} + ${c}`; ans = a * b + c; }
    else { const a = rand(5, 30), b = rand(5, 30), c = rand(3, 12); text = `(${a} + ${b}) × ${c}`; ans = (a + b) * c; }
  }
  const st = { kind: "math", sock, uid, jid, answers: [String(ans)], shown: String(ans), reward: cfg.reward, done: false };
  st.timer = setTimeout(() => {
    if (st.done) return;
    finish(key);
    send(sock, jid, `⏰ Waktu habis!\nJawabannya: *${ans}*`);
  }, cfg.time * 1000);
  games.set(key, st);
  send(sock, jid, `*[ MATH - ${lv.toUpperCase()} ]*\n\nBerapa hasil dari:\n*${text}*\n\nJawab dalam ${cfg.time} detik. Hadiah: ${rp(cfg.reward)} balance.`);
  return null;
}

function hintText(st) {
  const ans = String(st.shown);
  const idx = [...ans].map((c, i) => (/[\p{L}\p{N}]/u.test(c) ? i : -1)).filter((i) => i >= 0);
  if (!st.order) st.order = shuffled(idx.map(String), "").map(Number);
  const reveal = Math.min(Math.ceil(idx.length * 0.6), Math.max(1, Math.ceil(idx.length * 0.25 * (st.hints + 1))));
  const show = new Set(st.order.slice(0, reveal));
  return [...ans].map((c, i) => (!/[\p{L}\p{N}]/u.test(c) ? c : show.has(i) ? c : "_")).join(" ");
}

// ---------- tic tac toe ----------
const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const tttBoard = (b) => [0, 3, 6].map((r) => [0, 1, 2].map((c) => ({ x: "❌", o: "⭕" }[b[r + c]] || NUM[r + c])).join("")).join("\n");
const tttWinner = (b) => { for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[x] === b[z]) return b[x]; return null; };

function startTtt(ctx, m, sender, args) {
  const { sock, uid, jid, busy } = ctx;
  const key = keyOf(uid, jid);
  if (games.has(key) || (busy && busy(key))) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const botPhone = phoneOf(sock.user?.id);
  const xJid = m.key.participant || m.key.remoteJid;
  const target = groupadmin.targetsOf(m, args).find((t) => phoneOf(t) !== botPhone && phoneOf(t) !== sender && t !== xJid);
  if (!target) return "Tag, reply, atau tulis nomor lawan mainmu.\nContoh: tictactoe @user";
  const st = { kind: "ttt", sock, uid, jid, stage: "invite", xJid, xSender: sender, oJid: target, oSender: null, board: Array(9).fill(null), turn: "x", done: false };
  st.timer = setTimeout(() => { if (st.done) return; finish(key); send(sock, jid, "⏰ Tantangan TicTacToe tidak dijawab, dibatalkan."); }, 60_000);
  games.set(key, st);
  send(sock, jid, `❌⭕ *TICTACTOE*\n\n@${phoneOf(xJid)} menantang @${phoneOf(target)}!\n@${phoneOf(target)}, ketik *ya* untuk menerima atau *tidak* untuk menolak (60 detik).`, [xJid, target]);
  return null;
}
const tttIs = (st, who, sender, senderJid) =>
  who === "x" ? (sender === st.xSender || senderJid === st.xJid) : (sender === st.oSender || senderJid === st.oJid);
function tttResetTimer(key, st) {
  clearTimeout(st.timer);
  st.timer = setTimeout(() => { if (st.done) return; finish(key); send(st.sock, st.jid, "⏰ TicTacToe dibatalkan karena tidak ada langkah selama 3 menit."); }, 180_000);
}
const tttView = (st) => `${tttBoard(st.board)}\n\nGiliran: @${phoneOf(st.turn === "x" ? st.xJid : st.oJid)} ${st.turn === "x" ? "❌" : "⭕"}\nKirim angka 1-9 untuk memilih kotak.`;

// ---------- bom / tebakbom ----------
function bomBoard(st, revealAll) {
  const { cols } = st.cfg;
  const cell = (c, i) => (c.open ? (c.bomb ? "💥" : "✅") : revealAll && c.bomb ? "💣" : String(i + 1).padStart(2, "0"));
  const rows = [];
  for (let i = 0; i < st.cells.length; i += cols) rows.push(st.cells.slice(i, i + cols).map((c, j) => cell(c, i + j)).join("  "));
  return "```" + rows.join("\n") + "```";
}
function startBom(kind, ctx) {
  const { sock, uid, jid, busy } = ctx;
  const key = keyOf(uid, jid);
  if (games.has(key) || (busy && busy(key))) return "Masih ada game yang berjalan di grup ini. Tunggu sampai selesai.";
  const cfg = BOM[kind];
  const cells = Array.from({ length: cfg.cells }, () => ({ bomb: false, open: false }));
  let placed = 0;
  while (placed < cfg.bombs) { const i = rand(0, cfg.cells - 1); if (!cells[i].bomb) { cells[i].bomb = true; placed++; } }
  const st = { kind, cfg, sock, uid, jid, cells, safeLeft: cfg.cells - cfg.bombs, done: false };
  st.timer = setTimeout(() => { if (st.done) return; finish(key); send(sock, jid, `⏰ Game ${cfg.label} berakhir karena tidak ada yang bermain.\n\n${bomBoard(st, true)}`); }, 120_000);
  games.set(key, st);
  send(sock, jid, `💣 *${cfg.label}*\n\nAda ${cfg.bombs} bom tersembunyi di ${cfg.cells} kotak.\nKirim angka kotak untuk membukanya.\n✅ Aman: +${cfg.safeReward} balance\n💥 Kena bom: -${cfg.penalty} balance dan game selesai\n\n${bomBoard(st)}`);
  return null;
}

// ---------- sloth ----------
function playSloth(sender, uid, settings, args, say) {
  const bet = parseInt(args[0], 10);
  if (!Number.isInteger(bet) || bet < SLOT.min) return say(`Tulis jumlah taruhan (minimal ${SLOT.min}, maksimal ${rp(SLOT.max)}).\nContoh: sloth 100`);
  if (bet > SLOT.max) return say(`Taruhan maksimal ${rp(SLOT.max)}.`);
  const v = E.view(uid, sender, settings);
  if (bet > v.balance) return say(`Balance tidak cukup. Balance kamu: ${rp(v.balance)}`);
  const r = [0, 1, 2].map(() => SLOT.symbols[rand(0, SLOT.symbols.length - 1)]);
  let delta, note;
  if (r[0] === r[1] && r[1] === r[2]) {
    const mult = r[0] === "💎" ? 10 : r[0] === "⭐" ? 7 : 5;
    delta = bet * mult; note = `🎉 JACKPOT! Tiga ${r[0]}, menang x${mult}`;
  } else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) {
    delta = Math.max(1, Math.floor(bet / 2)); note = "😄 Dua simbol sama, menang setengah taruhan";
  } else { delta = -bet; note = "😢 Belum beruntung, taruhan hilang"; }
  const u = E.update(uid, sender, (x) => { x.balance += delta; if (delta > 0) E.grantXp(x, 10); });
  return say(`🎰 *SLOTH*\n\n| ${r.join(" | ")} |\n\n${note}\n${delta > 0 ? "+" : "-"}${rp(Math.abs(delta))} balance\nBalance kamu: ${rp(u.balance)}`);
}

// ---------- dispatch command ----------
async function run({ sock, jid, m, uid, name, args, sender, settings, say, busy }) {
  const ctx = { sock, uid, jid, busy };
  const key = keyOf(uid, jid);
  const senderJid = m.key.participant || m.key.remoteJid;
  let err = null;

  if (QUIZ[name]) err = startQuiz(name, ctx);
  else if (name === "math") err = startMath(ctx, args[0]);
  else if (name === "tictactoe") err = startTtt(ctx, m, sender, args);
  else if (BOM[name]) err = startBom(name, ctx);
  else if (name === "sloth") return playSloth(sender, uid, settings, args, say);
  else if (name === "truth" || name === "dare") {
    const t = pick(BANKS[name], `t|${name}`);
    return sock.sendMessage(jid, { text: `*${name.toUpperCase()}*\n@${phoneOf(senderJid)}\n\n${t}`, mentions: [senderJid] }, { quoted: m });
  } else if (name === "hint") {
    const st = games.get(key);
    if (!st || !QUIZ[st.kind]) return say(st ? "Game ini tidak punya petunjuk." : "Tidak ada game tebak-tebakan yang berjalan.");
    const text = hintText(st);
    st.hints++;
    return say(`💡 Petunjuk: *${text}*`);
  } else if (name === "nyerah") {
    const st = games.get(key);
    if (!st) return say("Tidak ada game yang sedang berjalan di grup ini.");
    if (st.kind === "ttt") {
      if (st.stage !== "play") { finish(key); return say("Tantangan TicTacToe dibatalkan."); }
      const meX = tttIs(st, "x", sender, senderJid), meO = tttIs(st, "o", sender, senderJid);
      if (!meX && !meO) return say("Hanya pemain TicTacToe yang bisa menyerah.");
      finish(key);
      const win = meX ? { jid: st.oJid, s: st.oSender } : { jid: st.xJid, s: st.xSender };
      giveReward(uid, win.s, TTT_REWARD, 30);
      return send(sock, jid, `🏳️ @${phoneOf(senderJid)} menyerah. @${phoneOf(win.jid)} menang! (+${TTT_REWARD} balance, +30 XP)`, [senderJid, win.jid]);
    }
    if (BOM[st.kind]) { finish(key); return send(sock, jid, `Game ${st.cfg.label} dihentikan.\n\n${bomBoard(st, true)}`); }
    finish(key);
    return send(sock, jid, `🏳️ Menyerah.\nJawabannya: *${st.shown}*${st.note ? `\n${st.note}` : ""}`);
  }
  if (err) return say(err);
}

// ---------- jawaban dari chat grup (bukan command) ----------
// Dipanggil dari game.inspect untuk setiap pesan grup. true bila pesan dipakai sebagai jawaban/langkah.
async function inspect({ sock, uid, jid, m, sender, text, prefixChars }) {
  const key = keyOf(uid, jid);
  const st = games.get(key);
  if (!st || st.done) return false;
  const t = String(text || "").trim();
  if (!t || [...(prefixChars || "")].some((p) => t.startsWith(p))) return false;
  const senderJid = m.key.participant || m.key.remoteJid;

  // tictactoe
  if (st.kind === "ttt") {
    const low = t.toLowerCase();
    if (st.stage === "invite") {
      if (!tttIs(st, "o", sender, senderJid)) return false;
      if (["tidak", "tolak", "no", "n"].includes(low)) { finish(key); await send(sock, jid, `@${phoneOf(st.oJid)} menolak tantangan.`, [st.oJid]); return true; }
      if (!["ya", "terima", "y", "yes", "ok", "oke"].includes(low)) return false;
      st.oSender = sender; st.stage = "play"; tttResetTimer(key, st);
      await send(sock, jid, `❌⭕ *TICTACTOE*\n❌ @${phoneOf(st.xJid)}\n⭕ @${phoneOf(st.oJid)}\n\n${tttView(st)}`, [st.xJid, st.oJid]);
      return true;
    }
    if (!/^[1-9]$/.test(t)) return false;
    const who = st.turn;
    if (!tttIs(st, who, sender, senderJid)) return false;
    const i = Number(t) - 1;
    if (st.board[i]) { await send(sock, jid, "Kotak itu sudah terisi, pilih yang lain."); return true; }
    st.board[i] = who;
    const w = tttWinner(st.board);
    if (w) {
      finish(key);
      giveReward(uid, sender, TTT_REWARD, 30);
      await send(sock, jid, `${tttBoard(st.board)}\n\n🎉 @${phoneOf(senderJid)} menang! (+${TTT_REWARD} balance, +30 XP)`, [senderJid]);
      return true;
    }
    if (st.board.every(Boolean)) { finish(key); await send(sock, jid, `${tttBoard(st.board)}\n\n🤝 Seri!`); return true; }
    st.turn = who === "x" ? "o" : "x";
    tttResetTimer(key, st);
    await send(sock, jid, tttView(st), [st.turn === "x" ? st.xJid : st.oJid]);
    return true;
  }

  // bom / tebakbom
  if (BOM[st.kind]) {
    if (!/^\d{1,2}$/.test(t)) return false;
    const n = Number(t);
    if (n < 1 || n > st.cells.length) return false;
    const c = st.cells[n - 1];
    if (c.open) { await send(sock, jid, "Kotak itu sudah dibuka, pilih yang lain."); return true; }
    c.open = true;
    const cfg = st.cfg;
    if (c.bomb) {
      finish(key);
      let lost = 0;
      E.update(uid, sender, (u) => { lost = Math.min(cfg.penalty, u.balance); u.balance -= lost; });
      await send(sock, jid, `💥 BOOM! @${phoneOf(senderJid)} membuka kotak ${n} dan kena bom! (-${rp(lost)} balance)\n\n${bomBoard(st, true)}`, [senderJid]);
      return true;
    }
    st.safeLeft--;
    giveReward(uid, sender, cfg.safeReward, 0);
    if (st.safeLeft <= 0) {
      finish(key);
      await send(sock, jid, `🎉 Semua kotak aman sudah terbuka! Game selesai.\n@${phoneOf(senderJid)} membuka kotak terakhir (+${cfg.safeReward} balance).\n\n${bomBoard(st, true)}`, [senderJid]);
      return true;
    }
    clearTimeout(st.timer);
    st.timer = setTimeout(() => { if (st.done) return; finish(key); send(sock, jid, `⏰ Game ${cfg.label} berakhir karena tidak ada langkah.\n\n${bomBoard(st, true)}`); }, 120_000);
    await send(sock, jid, `✅ @${phoneOf(senderJid)} aman di kotak ${n} (+${cfg.safeReward} balance). Sisa kotak aman: ${st.safeLeft}\n\n${bomBoard(st)}`, [senderJid]);
    return true;
  }

  // kuis teks dan math: jawaban benar pertama menang
  const guess = norm(t);
  if (!guess || !st.answers.includes(guess)) return false;
  finish(key);
  giveReward(uid, sender, st.reward, 50);
  await send(sock, jid, `🎉 @${phoneOf(senderJid)} benar!${st.kind === "math" ? "" : ` Jawabannya *${st.shown}*.`}${st.note ? `\n${st.note}` : ""}\nHadiah ${rp(st.reward)} balance, +50 XP.`, [senderJid]);
  return true;
}

module.exports = { ACTIONS, run, inspect, has };
