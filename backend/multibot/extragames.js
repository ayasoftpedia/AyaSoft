// Engine game & kuis interaktif untuk bot Telegram & Discord.
// Dipanggil dari extraplatform.js / core.js. State permainan disimpan di memori per chat.
const E = require("../economy");
const BANKS = require("../gamebanks");
const { banks: WA_BANKS } = require("../game");

const activeGames = new Map(); // `${uid}|${msg.chatId}` -> state
const GAME_TTL = 120 * 1000;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const maskHint = (ans) => String(ans || "").split(/\s+/).map((w) => (w.length <= 2 ? w : w[0] + w.slice(1, -1).replace(/./g, "_") + w.slice(-1))).join(" ");

const TRIVIA = [
  { q: "Planet terbesar di tata surya kita?", a: ["jupiter"] },
  { q: "Ibu kota negara Jepang adalah?", a: ["tokyo"] },
  { q: "Berapa jumlah provinsi di Pulau Jawa?", a: ["6", "enam"] },
  { q: "Simbol kimia untuk air adalah?", a: ["h2o"] },
  { q: "Siapa penemu lampu pijar yang terkenal?", a: ["thomas edison", "edison"] },
  { q: "Berapa jumlah hari dalam tahun kabisat?", a: ["366"] },
  { q: "Bahasa pemrograman yang dibuat oleh Brendan Eich di tahun 1995?", a: ["javascript", "js"] },
  { q: "Samudra terluas di dunia adalah?", a: ["pasifik", "samudra pasifik"] },
  { q: "Negara dengan julukan Negeri Tirai Bambu?", a: ["china", "tiongkok", "cina"] },
  { q: "Unsur kimia dengan simbol Au adalah?", a: ["emas", "gold"] },
  { q: "Alat musik tradisional asal Jawa Barat yang terbuat dari bambu?", a: ["angklung"] },
  { q: "Siapa proklamator Indonesia selain Ir. Soekarno?", a: ["mohammad hatta", "muhammad hatta", "hatta"] },
];

const WORDLE_WORDS = ["hujan", "bunga", "sinar", "waktu", "cinta", "mimpi", "langit", "pintu", "kunci", "badai", "suara", "senja", "angin", "bintang"].filter((w) => w.length === 5);
if (!WORDLE_WORDS.length) WORDLE_WORDS.push("hujan", "bunga", "sinar", "waktu", "cinta");

const AKINATOR_CHARS = [
  { name: "Naruto Uzumaki", human: true, anime: true, indo: false, girl: false, hero: true },
  { name: "Monkey D. Luffy", human: true, anime: true, indo: false, girl: false, hero: true },
  { name: "Nezuko Kamado", human: false, anime: true, indo: false, girl: true, hero: true },
  { name: "Gojo Satoru", human: true, anime: true, indo: false, girl: false, hero: true },
  { name: "Soekarno", human: true, anime: false, indo: true, girl: false, hero: true },
  { name: "R.A. Kartini", human: true, anime: false, indo: true, girl: true, hero: true },
  { name: "Pikachu", human: false, anime: true, indo: false, girl: false, hero: true },
  { name: "Doraemon", human: false, anime: true, indo: false, girl: false, hero: true },
  { name: "B.J. Habibie", human: true, anime: false, indo: true, girl: false, hero: true },
  { name: "Hatsune Miku", human: false, anime: true, indo: false, girl: true, hero: false },
];

function startQuizGame(uid, c, type, promptText, answers, extra = {}) {
  const k = `${uid}|${c.msg.chatId}`;
  activeGames.set(k, {
    type,
    answers: (Array.isArray(answers) ? answers : [answers]).map(norm),
    display: Array.isArray(answers) ? answers[0] : answers,
    hint: maskHint(Array.isArray(answers) ? answers[0] : answers),
    expiresAt: Date.now() + GAME_TTL,
    ...extra,
  });
  return c.say(promptText);
}

async function inspectGame(uid, msg, say) {
  const k = `${uid}|${msg.chatId}`;
  const g = activeGames.get(k);
  if (!g) return false;
  if (Date.now() > g.expiresAt) { activeGames.delete(k); return false; }
  const txt = norm(msg.text);
  if (!txt) return false;

  if (g.type === "quiz") {
    if (!g.answers.includes(txt)) return false;
    activeGames.delete(k);
    const reward = g.reward || 250;
    const key = `${msg.platform === "telegram" ? "tg" : "dc"}:${msg.senderId}`;
    E.update(uid, key, (u) => { u.balance += reward; u.pname = msg.senderName; E.grantXp(u, 40); });
    await say(`🎉 Benar, *${msg.senderName}*!\nJawaban: *${g.display}*\nHadiah: +Rp${reward.toLocaleString("id-ID")} & +40 XP${g.note ? `\n_${g.note}_` : ""}`);
    return true;
  }

  if (g.type === "family100") {
    const idx = g.items.findIndex((a) => !g.found.has(a) && a === txt);
    if (idx < 0) return false;
    const ans = g.items[idx];
    g.found.add(ans);
    const key = `${msg.platform === "telegram" ? "tg" : "dc"}:${msg.senderId}`;
    E.update(uid, key, (u) => { u.balance += 100; u.pname = msg.senderName; E.grantXp(u, 20); });
    const left = g.items.length - g.found.size;
    if (left === 0) {
      activeGames.delete(k);
      await say(`🎊 *SEMUA TERJAWAB!* (${msg.senderName} menjawab "${ans}")\nSemua peserta mendapat hadiah +Rp100 per jawaban!`);
    } else {
      const board = g.items.map((x, i) => `${i + 1}. ${g.found.has(x) ? `✅ ${x}` : "⬜ ______"}`).join("\n");
      await say(`✅ *${msg.senderName}* benar (+Rp100): *${ans}*\n\n${board}\n\nSisa ${left} jawaban!`);
    }
    return true;
  }

  if (g.type === "wordle") {
    if (txt.length !== 5 || /\s/.test(txt)) return false;
    g.tries++;
    const target = g.word;
    const row = [...txt].map((ch, i) => (ch === target[i] ? "🟩" : target.includes(ch) ? "🟨" : "⬛")).join("");
    g.history.push(`${row} ${txt.toUpperCase()}`);
    if (txt === target) {
      activeGames.delete(k);
      const key = `${msg.platform === "telegram" ? "tg" : "dc"}:${msg.senderId}`;
      E.update(uid, key, (u) => { u.balance += 400; E.grantXp(u, 50); });
      await say(`${g.history.join("\n")}\n\n🎉 *${msg.senderName} MENANG WORDLE!* Kata: *${target.toUpperCase()}* (+Rp400)`);
    } else if (g.tries >= 6) {
      activeGames.delete(k);
      await say(`${g.history.join("\n")}\n\n💀 Kesempatan habis! Kata yang benar: *${target.toUpperCase()}*`);
    } else {
      await say(`${g.history.join("\n")}\n\nSisa kesempatan: ${6 - g.tries}`);
    }
    return true;
  }

  return false;
}

function register(def, h) {
  const { rp, rand: rFn, targetOf, getProfile, KEY_PREFIX } = h;

  // Bank quiz games
  const quizSpec = [
    ["asahotak", () => { const q = pick(BANKS.asahotak); return { q: `🧠 *ASAH OTAK*\n\n${q.q}\n\nKetik jawabannya langsung (atau ${"{p}"}hint / ${"{p}"}nyerah)`, a: q.a }; }],
    ["caklontong", () => { const q = pick(BANKS.caklontong); return { q: `🤪 *CAK LONTONG*\n\n${q.q}`, a: q.a, note: q.note }; }],
    ["siapakahaku", () => { const q = pick(BANKS.siapakahaku); return { q: `🕵️ *SIAPAKAH AKU*\n\n${q.q}`, a: q.a }; }],
    ["tebakbendera", () => { const q = pick(BANKS.tebakbendera); return { q: `🏳️ *TEBAK BENDERA*\n\nBendera negara apakah ini? ${q.q}`, a: q.a }; }],
    ["tebakemoji", () => { const q = pick(BANKS.tebakemoji); return { q: `🎭 *TEBAK EMOJI*\n\n${q.q}`, a: q.a }; }],
    ["tebakkata", () => { const q = pick(BANKS.tebakkata); return { q: `📝 *TEBAK KATA*\n\n${q.q}`, a: q.a }; }],
    ["tekateki", () => { const q = pick(BANKS.tekateki); return { q: `🧩 *TEKA-TEKI*\n\n${q.q}`, a: q.a }; }],
    ["susunkata", () => { const q = pick(BANKS.susunkata); return { q: `🔤 *SUSUN KATA*\n\nAcak huruf: *${q.w}*`, a: q.a }; }],
    ["susunkalimat", () => { const q = pick(BANKS.susunkalimat); return { q: `📖 *SUSUN KALIMAT*\n\nSusun kata berikut:\n*${q.s}*`, a: q.a }; }],
    ["susunlirik", () => { const q = pick(BANKS.susunlirik); return { q: `🎵 *SUSUN LIRIK*\n\nLengkapi lirik ini:\n_${q.s}_`, a: q.a }; }],
    [["quiz", "trivia"], () => { const q = pick(TRIVIA); return { q: `❓ *TRIVIA KUIS*\n\n${q.q}`, a: q.a }; }],
  ];

  for (const [names, gen] of quizSpec) {
    def(names, "Game", "all", "Kuis interaktif berhadiah balance & XP", async (c) => {
      const item = gen();
      return startQuizGame(c.uid, c, "quiz", item.q.replace(/\{p\}/g, c.prefix) + `\n\n_Ketik jawaban di chat (${c.prefix}hint / ${c.prefix}nyerah)_`, item.a, { note: item.note || "" });
    });
  }

  def("math", "Game", "all", "Kuis berhitung cepat berhadiah", async (c) => {
    const a = rand(12, 99), b = rand(2, 49);
    const ops = [["+", a + b], ["-", a - b], ["×", a * b]];
    const [op, ans] = pick(ops);
    return startQuizGame(c.uid, c, "quiz", `🧮 *MATH QUIZ*\n\nBerapa hasil dari: *${a} ${op} ${b}* ?`, String(ans), { reward: 200 });
  });

  def("family100", "Game", "all", "Survey Family 100", async (c) => {
    const item = pick(WA_BANKS.FAMILY100);
    const k = `${c.uid}|${c.msg.chatId}`;
    activeGames.set(k, {
      type: "family100",
      q: item.q,
      items: item.a.map(norm),
      found: new Set(),
      display: item.a.join(", "),
      hint: item.a.map(maskHint).join(" | "),
      expiresAt: Date.now() + GAME_TTL * 2,
    });
    const blanks = item.a.map((_, i) => `${i + 1}. ⬜ ______`).join("\n");
    return c.say(`📊 *FAMILY 100*\n\nPertanyaan: *${item.q}*\n\n${blanks}\n\nKetik jawaban di chat!`);
  });

  def("hint", "Game", "all", "Petunjuk jawaban kuis yang sedang berjalan", async (c) => {
    const g = activeGames.get(`${c.uid}|${c.msg.chatId}`);
    if (!g) return c.say("Tidak ada kuis yang sedang aktif di chat ini.");
    return c.say(`💡 Petunjuk: \`${g.hint || "(tidak tersedia)"}\``);
  });

  def("nyerah", "Game", "all", "Menyerah & lihat jawaban kuis", async (c) => {
    const k = `${c.uid}|${c.msg.chatId}`;
    const g = activeGames.get(k);
    if (!g) return c.say("Tidak ada game yang sedang berlangsung.");
    activeGames.delete(k);
    return c.say(`🏳️ Menyerah! Jawaban yang benar: *${g.display || g.word || "-"}*`);
  });

  def("truth", "Game", "all", "Pertanyaan jujur Truth or Dare", async (c) => c.say(`💬 *TRUTH*\n\n${pick(BANKS.truth)}`));
  def("dare", "Game", "all", "Tantangan acak Truth or Dare", async (c) => c.say(`🔥 *DARE*\n\n${pick(BANKS.dare)}`));

  def("wordle", "Game", "all", "Tebak kata 5 huruf (6 percobaan)", async (c) => {
    const word = pick(WORDLE_WORDS);
    const k = `${c.uid}|${c.msg.chatId}`;
    activeGames.set(k, { type: "wordle", word, display: word.toUpperCase(), hint: word[0].toUpperCase() + "____", tries: 0, history: [], expiresAt: Date.now() + 180000 });
    return c.say("🟩🟨⬛ *WORDLE 5 HURUF*\n\nKetik kata 5 huruf langsung di chat (maks 6 percobaan)!");
  });

  def(["suit", "rps"], "Game", "all", "Batu Gunting Kertas: suit batu|gunting|kertas", async (c) => {
    const map = { batu: "batu", rock: "batu", r: "batu", gunting: "gunting", scissors: "gunting", s: "gunting", kertas: "kertas", paper: "kertas", p: "kertas" };
    const u = map[String(c.args[0] || "").toLowerCase()];
    if (!u) return c.say(`Pilih: ${c.prefix}${c.name} batu | gunting | kertas`);
    const choices = ["batu", "gunting", "kertas"];
    const b = pick(choices);
    const icon = { batu: "🪨", gunting: "✂️", kertas: "📄" };
    let res = "Seri!";
    if ((u === "batu" && b === "gunting") || (u === "gunting" && b === "kertas") || (u === "kertas" && b === "batu")) {
      res = "Kamu Menang! (+Rp150)";
      E.update(c.uid, c.key, (x) => { x.balance += 150; E.grantXp(x, 15); });
    } else if (u !== b) {
      res = "Kamu Kalah!";
    }
    return c.say(`${icon[u]} Kamu: *${u}*\n${icon[b]} Bot: *${b}*\n\nHasil: *${res}*`);
  });

  // Bomb game
  def(["tebakbom", "bom"], "Game", "all", "Tebak kotak tanpa kena bom (tebakbom <1-9>)", async (c) => {
    const k = `${c.uid}|bom|${c.key}`;
    let g = activeGames.get(k);
    const idx = parseInt(c.args[0], 10);
    if (!g || Date.now() > g.expiresAt || !(idx >= 1 && idx <= 9)) {
      const bombPos = rand(1, 9);
      g = { bomb: bombPos, opened: new Set(), expiresAt: Date.now() + 120000 };
      activeGames.set(k, g);
      const board = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}️⃣`).join(" ");
      return c.say(`💣 *TEBAK BOM*\n\n${board}\n\nAda 1 bom tersembunyi! Pilih angka: *${c.prefix}${c.name} 1* s/d *9*`);
    }
    if (g.opened.has(idx)) return c.say(`Kotak ${idx} sudah dibuka!`);
    if (idx === g.bomb) {
      activeGames.delete(k);
      return c.say(`💥 *DUARRR!* Kotak ${idx} berisi BOM! Kamu kalah.`);
    }
    g.opened.add(idx);
    E.update(c.uid, c.key, (u) => { u.balance += 75; });
    if (g.opened.size >= 8) {
      activeGames.delete(k);
      E.update(c.uid, c.key, (u) => { u.balance += 300; E.grantXp(u, 40); });
      return c.say("🎉 *JACKPOT!* Semua kotak aman terbuka (+Rp300 bonus)!");
    }
    const view = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (g.opened.has(n) ? "✅" : `${n}️⃣`)).join(" ");
    return c.say(`✅ Aman! (+Rp75)\n\n${view}\n\nPilih kotak lain (${g.opened.size}/8): ${c.prefix}${c.name} <angka>`);
  });

  // Blackjack
  def("blackjack", "Game", "all", "Main Blackjack: blackjack [taruhan|hit|stand]", async (c) => {
    const k = `${c.uid}|bj|${c.msg.chatId}|${c.key}`;
    const sub = String(c.args[0] || "").toLowerCase();
    const score = (hand) => {
      let s = 0, aces = 0;
      for (const v of hand) { s += v; if (v === 11) aces++; }
      while (s > 21 && aces > 0) { s -= 10; aces--; }
      return s;
    };
    const draw = () => { const v = rand(2, 11); return v > 10 && Math.random() < 0.7 ? 10 : v; };

    let g = activeGames.get(k);
    if (sub === "hit" && g) {
      g.player.push(draw());
      const ps = score(g.player);
      if (ps > 21) {
        activeGames.delete(k);
        return c.say(`🃏 *BLACKJACK*\nKartu kamu: [${g.player.join(", ")}] = *${ps}*\n💥 *BUST!* Kamu kalah ${rp(g.bet)}.`);
      }
      return c.say(`🃏 Kartu kamu: [${g.player.join(", ")}] = *${ps}*\nKartu dealer: [${g.dealer[0]}, ?]\n\nKetik *${c.prefix}blackjack hit* atau *${c.prefix}blackjack stand*`);
    }
    if (sub === "stand" && g) {
      while (score(g.dealer) < 17) g.dealer.push(draw());
      const ps = score(g.player), ds = score(g.dealer);
      activeGames.delete(k);
      let msg = `Kartu kamu: [${g.player.join(", ")}] = *${ps}*\nKartu dealer: [${g.dealer.join(", ")}] = *${ds}*\n\n`;
      if (ds > 21 || ps > ds) {
        E.update(c.uid, c.key, (u) => { u.balance += g.bet * 2; E.grantXp(u, 25); });
        msg += `🎉 *MENANG!* +${rp(g.bet)}`;
      } else if (ps === ds) {
        E.update(c.uid, c.key, (u) => { u.balance += g.bet; });
        msg += "🤝 *SERI!* Taruhan dikembalikan.";
      } else {
        msg += `😢 *KALAH!* -${rp(g.bet)}`;
      }
      return c.say(`🃏 *BLACKJACK*\n${msg}`);
    }

    const bet = Math.max(50, Math.min(50000, parseInt(c.args[0] || "100", 10) || 100));
    const bal = E.getUser(c.uid, c.key).balance;
    if (bal < bet) return c.say(`Balance tidak cukup (${rp(bal)}). Minimal taruhan ${rp(50)}.`);
    E.update(c.uid, c.key, (u) => { u.balance -= bet; });
    g = { bet, player: [draw(), draw()], dealer: [draw(), draw()], expiresAt: Date.now() + 180000 };
    activeGames.set(k, g);
    return c.say(`🃏 *BLACKJACK (${rp(bet)})*\nKartu kamu: [${g.player.join(", ")}] = *${score(g.player)}*\nKartu dealer: [${g.dealer[0]}, ?]\n\nKetik *${c.prefix}blackjack hit* atau *${c.prefix}blackjack stand*`);
  });

  // TicTacToe
  def("tictactoe", "Game", "group", "Main Tic-Tac-Toe 2 pemain: tictactoe @user | angka 1-9", async (c) => {
    const k = `${c.uid}|ttt|${c.msg.chatId}`;
    let g = activeGames.get(k);
    const pos = parseInt(c.args[0], 10);
    const drawBoard = (b) => [0, 3, 6].map((r) => b.slice(r, r + 3).map((x, idx) => x || `${r + idx + 1}️⃣`).join(" ")).join("\n");
    const winLine = (b) => {
      const L = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
      for (const [a, x, d] of L) if (b[a] && b[a] === b[x] && b[x] === b[d]) return b[a];
      return null;
    };

    if (pos >= 1 && pos <= 9 && g) {
      const curId = g.turn === 0 ? g.p1.id : g.p2.id;
      if (c.msg.senderId !== curId) return c.say(`Sekarang giliran *${g.turn === 0 ? g.p1.name : g.p2.name}*.`);
      if (g.board[pos - 1]) return c.say("Kotak itu sudah terisi!");
      g.board[pos - 1] = g.turn === 0 ? "❌" : "⭕";
      const winner = winLine(g.board);
      if (winner) {
        activeGames.delete(k);
        const wPlayer = winner === "❌" ? g.p1 : g.p2;
        E.update(c.uid, `${KEY_PREFIX[c.msg.platform]}:${wPlayer.id}`, (u) => { u.balance += 300; E.grantXp(u, 30); });
        return c.say(`⭕❌ *TIC TAC TOE*\n\n${drawBoard(g.board)}\n\n🏆 *${wPlayer.name}* (${winner}) MENANG! (+Rp300)`);
      }
      if (g.board.every(Boolean)) {
        activeGames.delete(k);
        return c.say(`⭕❌ *TIC TAC TOE*\n\n${drawBoard(g.board)}\n\n🤝 Permainan SERI!`);
      }
      g.turn = 1 - g.turn;
      return c.say(`⭕❌ *TIC TAC TOE*\n\n${drawBoard(g.board)}\n\nGiliran: *${g.turn === 0 ? g.p1.name : g.p2.name}* (${g.turn === 0 ? "❌" : "⭕"})\nKetik *${c.prefix}tictactoe <1-9>*`);
    }

    const t = targetOf(c.msg, c.args);
    if (!t || t.id === c.msg.senderId) return c.say(`Tag lawan bermain! Contoh: ${c.prefix}tictactoe @teman`);
    g = { p1: { id: c.msg.senderId, name: c.msg.senderName }, p2: t, turn: 0, board: Array(9).fill(null) };
    activeGames.set(k, g);
    return c.say(`⭕❌ *TIC TAC TOE*\n❌ ${g.p1.name} vs ⭕ ${g.p2.name}\n\n${drawBoard(g.board)}\n\nGiliran *${g.p1.name}*: ketik *${c.prefix}tictactoe <1-9>*`);
  });

  // Connect4
  def("connect4", "Game", "group", "Main Connect 4: connect4 @user | kolom 1-7", async (c) => {
    const k = `${c.uid}|c4|${c.msg.chatId}`;
    let g = activeGames.get(k);
    const col = parseInt(c.args[0], 10);
    const show = (b) => b.map((r) => r.map((x) => x || "⚪").join("")).join("\n") + "\n1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣";
    if (col >= 1 && col <= 7 && g) {
      const curId = g.turn === 0 ? g.p1.id : g.p2.id;
      if (c.msg.senderId !== curId) return c.say(`Giliran *${g.turn === 0 ? g.p1.name : g.p2.name}*.`);
      let placed = -1;
      for (let r = 5; r >= 0; r--) { if (!g.board[r][col - 1]) { placed = r; break; } }
      if (placed < 0) return c.say("Kolom sudah penuh!");
      const piece = g.turn === 0 ? "🔴" : "🟡";
      g.board[placed][col - 1] = piece;
      // Check 4 in a row
      const dirs = [[0,1],[1,0],[1,1],[1,-1]];
      let won = false;
      for (const [dr, dc] of dirs) {
        let cnt = 1;
        for (const s of [-1, 1]) {
          let r = placed + dr * s, cc = col - 1 + dc * s;
          while (r >= 0 && r < 6 && cc >= 0 && cc < 7 && g.board[r][cc] === piece) { cnt++; r += dr * s; cc += dc * s; }
        }
        if (cnt >= 4) { won = true; break; }
      }
      if (won) {
        activeGames.delete(k);
        const w = g.turn === 0 ? g.p1 : g.p2;
        E.update(c.uid, `${KEY_PREFIX[c.msg.platform]}:${w.id}`, (u) => { u.balance += 350; });
        return c.say(`${show(g.board)}\n\n🏆 *${w.name}* (${piece}) MENANG CONNECT 4! (+Rp350)`);
      }
      g.turn = 1 - g.turn;
      return c.say(`${show(g.board)}\n\nGiliran *${g.turn === 0 ? g.p1.name : g.p2.name}*: ${c.prefix}connect4 <1-7>`);
    }
    const t = targetOf(c.msg, c.args);
    if (!t || t.id === c.msg.senderId) return c.say(`Tag lawan: ${c.prefix}connect4 @teman`);
    g = { p1: { id: c.msg.senderId, name: c.msg.senderName }, p2: t, turn: 0, board: Array.from({ length: 6 }, () => Array(7).fill(null)) };
    activeGames.set(k, g);
    return c.say(`🔴🟡 *CONNECT 4*\n${g.p1.name} (🔴) vs ${g.p2.name} (🟡)\n\n${show(g.board)}\n\nGiliran *${g.p1.name}*: ${c.prefix}connect4 <1-7>`);
  });

  // 2048 puzzle
  def("2048", "Game", "all", "Main 2048: 2048 [w|a|s|d]", async (c) => {
    const k = `${c.uid}|2048|${c.key}`;
    const dir = String(c.args[0] || "").toLowerCase();
    const spawn = (b) => {
      const emp = [];
      for (let i = 0; i < 16; i++) if (!b[i]) emp.push(i);
      if (emp.length) b[emp[Math.floor(Math.random() * emp.length)]] = Math.random() < 0.9 ? 2 : 4;
    };
    const render = (b, score) => {
      let s = `🔢 *2048* (Skor: ${score})\n`;
      for (let r = 0; r < 4; r++) s += b.slice(r * 4, r * 4 + 4).map((v) => String(v || ".").padStart(4, " ")).join(" ") + "\n";
      return "```\n" + s + "```\nGeser: `" + c.prefix + "2048 w/a/s/d` (atas/kiri/bawah/kanan)";
    };
    let g = activeGames.get(k);
    if (!g || !["w", "a", "s", "d"].includes(dir)) {
      const b = Array(16).fill(0);
      spawn(b); spawn(b);
      g = { b, score: 0 };
      activeGames.set(k, g);
      return c.say(render(g.b, g.score));
    }
    const slide = (line) => {
      const nz = line.filter(Boolean);
      const out = [];
      for (let i = 0; i < nz.length; i++) {
        if (nz[i] === nz[i + 1]) { const v = nz[i] * 2; out.push(v); g.score += v; i++; }
        else out.push(nz[i]);
      }
      while (out.length < 4) out.push(0);
      return out;
    };
    const b = g.b;
    for (let i = 0; i < 4; i++) {
      let line;
      if (dir === "a" || dir === "d") line = [b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]];
      else line = [b[i], b[i + 4], b[i + 8], b[i + 12]];
      if (dir === "d" || dir === "s") line.reverse();
      const slid = slide(line);
      if (dir === "d" || dir === "s") slid.reverse();
      for (let j = 0; j < 4; j++) {
        if (dir === "a" || dir === "d") b[i * 4 + j] = slid[j];
        else b[j * 4 + i] = slid[j];
      }
    }
    spawn(b);
    return c.say(render(b, g.score));
  });

  // Akinator simplified
  def("akinator", "Game", "all", "Tebak karakter Akinator (jawab y/n)", async (c) => {
    const k = `${c.uid}|aki|${c.key}`;
    const ans = String(c.args[0] || "").toLowerCase();
    const qs = [
      ["human", "Apakah karaktermu manusia? (y/n)"],
      ["anime", "Apakah dia berasal dari anime/kartun? (y/n)"],
      ["indo", "Apakah dia tokoh asal Indonesia? (y/n)"],
      ["girl", "Apakah dia perempuan? (y/n)"],
      ["hero", "Apakah dia tokoh protagonis / pahlawan? (y/n)"],
    ];
    let g = activeGames.get(k);
    if (!g || !["y", "n", "ya", "tidak"].includes(ans)) {
      g = { step: 0, pool: [...AKINATOR_CHARS] };
      activeGames.set(k, g);
      return c.say(`🧞 *AKINATOR*\nPikirkan 1 karakter terkenal!\n\nQ1: ${qs[0][1]}\nJawab: *${c.prefix}akinator y* atau *${c.prefix}akinator n*`);
    }
    const yes = ans === "y" || ans === "ya";
    const [prop] = qs[g.step];
    const filtered = g.pool.filter((x) => x[prop] === yes);
    if (filtered.length) g.pool = filtered;
    g.step++;
    if (g.pool.length <= 1 || g.step >= qs.length) {
      activeGames.delete(k);
      const guess = g.pool[0] || pick(AKINATOR_CHARS);
      return c.say(`🧞 Aku menebak karakter yang kamu pikirkan adalah:\n✨ *${guess.name}*!`);
    }
    return c.say(`Q${g.step + 1}: ${qs[g.step][1]}\nKetik *${c.prefix}akinator y* / *${c.prefix}akinator n*`);
  });

  // Werewolf (multiplayer)
  def("werewolf", "Game", "group", "Main Werewolf: werewolf create|join|start|vote|status|stop", async (c) => {
    const sub = String(c.args[0] || "").toLowerCase();
    const k = `${c.uid}|ww|${c.msg.chatId}`;
    const g = activeGames.get(k);
    if (!sub || sub === "help") {
      return c.say(`🐺 *WEREWOLF*\n• ${c.prefix}werewolf create\n• ${c.prefix}werewolf join\n• ${c.prefix}werewolf start\n• ${c.prefix}werewolf vote @user\n• ${c.prefix}werewolf status\n• ${c.prefix}werewolf stop`);
    }
    if (sub === "create") {
      if (g) return c.say(`Room sudah ada (${g.players.length} pemain). Ketik ${c.prefix}werewolf join`);
      activeGames.set(k, { phase: "lobby", players: [{ id: c.msg.senderId, name: c.msg.senderName, alive: true, role: "" }], votes: {} });
      return c.say(`🐺 Room *Werewolf* dibuat oleh ${c.msg.senderName}! Ketik *${c.prefix}werewolf join* (min 4 pemain).`);
    }
    if (sub === "join") {
      if (!g) return c.say(`Belum ada room. Ketik ${c.prefix}werewolf create`);
      if (g.phase !== "lobby") return c.say("Game sudah dimulai.");
      if (g.players.some((p) => p.id === c.msg.senderId)) return c.say("Kamu sudah di dalam room.");
      g.players.push({ id: c.msg.senderId, name: c.msg.senderName, alive: true, role: "" });
      return c.say(`✅ ${c.msg.senderName} bergabung (${g.players.length} pemain).`);
    }
    if (sub === "start") {
      if (!g || g.phase !== "lobby") return c.say("Room tidak dalam lobi.");
      if (g.players.length < 4) return c.say(`Minimal 4 pemain (sekarang ${g.players.length}).`);
      const roles = ["Werewolf", "Seer", "Guardian"];
      if (g.players.length >= 7) roles.push("Werewolf");
      while (roles.length < g.players.length) roles.push("Villager");
      for (let i = roles.length - 1; i > 0; i--) { const j = rand(0, i); [roles[i], roles[j]] = [roles[j], roles[i]]; }
      g.players.forEach((p, i) => {
        p.role = roles[i];
        c.msg.client.dm(p.id, `*[Werewolf]* Peranmu adalah: *${p.role}*`).catch(() => {});
      });
      g.phase = "day";
      return c.say(`🌙 *WEREWOLF DIMULAI!* Peran sudah dikirim ke DM (pastikan pernah chat bot).\nVote tersangka: *${c.prefix}werewolf vote @user*`);
    }
    if (sub === "vote") {
      if (!g || g.phase !== "day") return c.say("Belum ada sesi voting.");
      const t = targetOf(c.msg, c.args.slice(1));
      const target = t && g.players.find((p) => p.id === t.id && p.alive);
      if (!target) return c.say("Tag/tulis ID pemain yang masih hidup.");
      g.votes[c.msg.senderId] = target.id;
      const alive = g.players.filter((p) => p.alive);
      const cnt = Object.values(g.votes).filter((x) => x === target.id).length;
      if (cnt >= Math.ceil(alive.length / 2)) {
        target.alive = false; g.votes = {};
        const wolves = g.players.filter((p) => p.alive && p.role === "Werewolf").length;
        const vills = g.players.filter((p) => p.alive && p.role !== "Werewolf").length;
        if (wolves === 0) { activeGames.delete(k); return c.say(`⚖️ ${target.name} (${target.role}) dieliminasi.\n🎉 *WARGA MENANG!*`); }
        if (wolves >= vills) { activeGames.delete(k); return c.say(`⚖️ ${target.name} (${target.role}) dieliminasi.\n🐺 *WEREWOLF MENANG!*`); }
        return c.say(`⚖️ ${target.name} (${target.role}) dieliminasi! Tersisa ${alive.length - 1} pemain.`);
      }
      return c.say(`🗳️ ${c.msg.senderName} vote ${target.name} (${cnt}/${Math.ceil(alive.length / 2)}).`);
    }
    if (sub === "status") {
      if (!g) return c.say("Tidak ada room Werewolf aktif.");
      return c.say("*Werewolf Status*\n" + g.players.map((p, i) => `${i + 1}. ${p.name} ${p.alive ? "🟢" : "💀"}`).join("\n"));
    }
    if (sub === "stop") { activeGames.delete(k); return c.say("🛑 Werewolf dihentikan."); }
  });

  // Duel & Battle
  def(["duel", "battle"], "Game", "group", "Duel PvP berhadiah: duel @user", async (c) => {
    const t = targetOf(c.msg, c.args);
    if (!t || t.id === c.msg.senderId) return c.say(`Tag lawan duel! Contoh: ${c.prefix}${c.name} @teman`);
    let hp1 = 100, hp2 = 100;
    const log = [];
    while (hp1 > 0 && hp2 > 0) {
      const d1 = rand(18, 38), d2 = rand(18, 38);
      hp2 = Math.max(0, hp2 - d1);
      log.push(`⚔️ ${c.msg.senderName} menyerang (${d1} dmg) → ${t.name} HP ${hp2}`);
      if (hp2 <= 0) break;
      hp1 = Math.max(0, hp1 - d2);
      log.push(`🗡️ ${t.name} membalas (${d2} dmg) → ${c.msg.senderName} HP ${hp1}`);
    }
    const winP1 = hp1 > 0;
    const winKey = `${KEY_PREFIX[c.msg.platform]}:${winP1 ? c.msg.senderId : t.id}`;
    E.update(c.uid, winKey, (u) => { u.balance += 250; E.grantXp(u, 25); });
    return c.say(`⚔️ *BATTLE: ${c.msg.senderName} vs ${t.name}*\n\n${log.slice(0, 6).join("\n")}\n\n🏆 Pemenang: *${winP1 ? c.msg.senderName : t.name}* (+Rp250)!`);
  });
}

module.exports = { register, inspectGame };
