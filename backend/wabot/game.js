const fb = require("./feedback");
const { db, saveDB, getUser, addXp } = require("./db");
const { ensureOwnerStore } = require("./owner");

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const activeGames = new Map();
let tebakGambarCache = null;
let prefetchedTG = null;

async function prefetchNextTebakGambar() {
  try {
    if (!tebakGambarCache) {
      const res = await fetch("https://raw.githubusercontent.com/BochilTeam/database/master/games/tebakgambar.json");
      tebakGambarCache = await res.json();
    }
    const item = pick(tebakGambarCache);
    const imgRes = await fetch(item.img, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (imgRes.ok) {
      const buffer = Buffer.from(await imgRes.arrayBuffer());
      prefetchedTG = { item, buffer };
    }
  } catch {}
}
prefetchNextTebakGambar(); // jid -> { type, answer, answers, found, board, bombIdx, opened, timeout }

const QUIZ_BANK = {
  asahotak: [
    ["Apa yang selalu datang tapi tidak pernah tiba?", "besok"],
    ["Semakin banyak diambil, semakin besar jadinya. Apakah itu?", "lubang"],
    ["Punya kota tapi tidak ada rumah, punya sungai tapi tidak ada air. Apakah itu?", "peta"],
    ["Benda apa yang kalau dipecahkan baru bisa dipakai?", "telur"],
    ["Punya gigi banyak tapi tidak bisa menggigit. Apakah itu?", "sisir"]
  ],
  caklontong: [
    ["Matahari tenggelam di sebelah...", "gawat"],
    ["Orang yang biasa mengantar surat disebut...", "capek"],
    ["Hewan yang suka makan pisang adalah...", "lapar"],
    ["Kalau lampu merah kita harus...", "lihat"],
    ["Ibu kota Indonesia adalah...", "jakarta"]
  ],
  siapakahaku: [
    ["Aku bulat, sering ditendang, tapi semua orang mengejarku. Siapakah aku?", "bola"],
    ["Aku punya jarum tapi tidak bisa menjahit. Siapakah aku?", "jam"],
    ["Aku selalu basah saat mengeringkan sesuatu. Siapakah aku?", "handuk"],
    ["Aku punya kunci tapi tidak bisa membuka pintu. Siapakah aku?", "piano"]
  ],
  susunkalimat: [
    ["Susun kata ini: *suka / saya / kopi / minum*", "saya suka minum kopi"],
    ["Susun kata ini: *pagi / ini / cerah / sangat*", "pagi ini sangat cerah"],
    ["Susun kata ini: *belajar / rajin / pangkal / pandai*", "rajin pangkal pandai"]
  ],
  susunkata: [
    ["Susun huruf ini: *A - N - K - A - M*", "makan"],
    ["Susun huruf ini: *R - U - D - I - T*", "tidur"],
    ["Susun huruf ini: *T - U - P - O - K - M - E - R*", "komputer"],
    ["Susun huruf ini: *S - E - K - O - L - A - H*", "sekolah"]
  ],
  susunlirik: [
    ["Lanjutkan lirik: *Balonku ada lima, rupa-rupa...*", "warnanya"],
    ["Lanjutkan lirik: *Pelangi-pelangi alangkah...*", "indahmu"],
    ["Lanjutkan lirik: *Garuda Pancasila, akulah...*", "pendukungmu"]
  ],
  tebakbendera: [
    ["🇮🇩 Bendera negara apakah ini?", "indonesia"],
    ["🇯🇵 Bendera negara apakah ini?", "jepang"],
    ["🇰🇷 Bendera negara apakah ini?", "korea selatan"],
    ["🇧🇷 Bendera negara apakah ini?", "brasil"],
    ["🇫🇷 Bendera negara apakah ini?", "prancis"],
    ["🇩🇪 Bendera negara apakah ini?", "jerman"]
  ],
  tebakemoji: [
    ["🔥 + 🦊 = (nama browser)", "firefox"],
    ["🌧️ + 🌈 = (fenomena alam)", "pelangi"],
    ["🍎 + 💻 = (merek teknologi)", "apple"],
    ["⚽ + 🏟️ = (olahraga)", "sepak bola"]
  ],
  tebakkata: [
    ["Alat untuk mengetik di komputer", "keyboard"],
    ["Planet terbesar di tata surya", "jupiter"],
    ["Bahasa pemrograman populer untuk web", "javascript"],
    ["Hewan tercepat di darat", "cheetah"]
  ],
  tekateki: [
    ["Masuk satu lubang keluar tiga lubang. Apakah itu?", "baju"],
    ["Punya leher tapi tidak punya kepala. Apakah itu?", "botol"],
    ["Selalu naik tapi tidak pernah turun. Apakah itu?", "umur"]
  ]
};

const FAMILY100_BANK = [
  { q: "Benda yang biasanya ada di dalam tas sekolah", a: ["buku", "pulpen", "pensil", "penghapus", "penggaris"] },
  { q: "Makanan khas Indonesia yang populer", a: ["nasi goreng", "rendang", "sate", "bakso", "soto"] },
  { q: "Alat elektronik di rumah", a: ["tv", "kulkas", "kipas angin", "ac", "mesin cuci"] }
];

const TRUTHS = [
  "Kapan terakhir kali kamu berbohong dan tentang apa?",
  "Siapa orang terakhir yang kamu stalking di media sosial?",
  "Apa kebiasaan aneh yang jarang diketahui orang lain?",
  "Hal apa yang paling kamu sesali tahun ini?"
];

const DARES = [
  "Kirim voice note menyanyi 5 detik di chat ini.",
  "Ganti bio WhatsApp kamu jadi 'Lagi main bot' selama 10 menit.",
  "Tag 1 orang di grup dan puji dia secara jujur.",
  "Kirim stiker paling random yang kamu punya sekarang."
];

function makeHint(ans) {
  return ans.split("").map((ch, i) => (ch === " " || i === 0 || i === ans.length - 1 ? ch : "_")).join("");
}

function renderBomBoard(opened, bombIdx, reveal = false) {
  const nums = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];
  const cells = nums.map((n, i) => {
    if (reveal && i === bombIdx) return "💣";
    if (opened.includes(i)) return "✅";
    return n;
  });
  return `${cells.slice(0, 3).join(" ")}\n${cells.slice(3, 6).join(" ")}\n${cells.slice(6, 9).join(" ")}`;
}

function renderTTT(b) {
  const sym = b.map((v, i) => v || ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"][i]);
  return `${sym.slice(0, 3).join("")}\n${sym.slice(3, 6).join("")}\n${sym.slice(6, 9).join("")}`;
}

function checkTTTWin(b, ch) {
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  return wins.some(([x, y, z]) => b[x] === ch && b[y] === ch && b[z] === ch);
}

// Passive listener: cek jawaban game aktif (quiz, family100, bom, tictactoe)
async function handleGamePassive(sock, msg, text, senderNum) {
  const jid = msg.key.remoteJid;
  if (!text) return false;
  const groupGames = [];
  for (const [k, v] of activeGames.entries()) {
    if (k === jid || k.startsWith(jid + "|")) groupGames.push([k, v]);
  }
  if (!groupGames.length) return false;
  const ans = text.trim().toLowerCase();
  const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: msg });
  for (const [sessionKey, g] of groupGames) {

  // 1. Quiz / Math
  if (g.kind === "quiz") {
    if (ans === g.answer) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      const xpR = g.xp || 50;
      const balR = g.bal || 30;
      addXp(senderNum, xpR, balR);
      await reply(`Benar! Jawabannya *${g.answer}*.\n+${xpR} XP · +${balR} Balance`);
      return true;
    }
    continue;
  }

  // 2. Family100
  if (g.kind === "family100") {
    const idx = g.answers.findIndex((a) => a === ans);
    if (idx !== -1 && !g.found.includes(ans)) {
      g.found.push(ans);
      addXp(senderNum, 25, 15);
      const list = g.answers.map((a, i) => `${i + 1}. ${g.found.includes(a) ? a : "___"}`).join("\n");
      if (g.found.length === g.answers.length) {
        clearTimeout(g.timer);
        activeGames.delete(sessionKey);
        await reply(`Semua jawaban ditemukan!\n\n${list}\n\n+25 XP · +15 Balance`);
      } else {
        await reply(`Ketemu: *${ans}* (+25 XP · +15 Balance)\n\n${list}`);
      }
      return true;
    }
    return false;
  }

  // 3. Bom / Tebakbom
  if (g.kind === "bom") {
    const n = parseInt(ans, 10);
    if (!n || n < 1 || n > 9) continue;
    const idx = n - 1;
    if (g.opened.includes(idx)) continue;
    if (!Array.isArray(g.picks)) g.picks = [];
    const pJid = msg.key.participant || msg.key.remoteJid;
    const formatPicks = () => {
      const byUser = new Map();
      for (const p of g.picks) {
        if (!byUser.has(p.num)) byUser.set(p.num, { num: p.num, jid: p.jid, safe: 0, xp: 0, bal: 0, hitBomb: false });
        const u = byUser.get(p.num);
        if (p.bomb) u.hitBomb = true;
        else { u.safe += 1; u.xp += p.xp; u.bal += p.bal; }
      }
      const lines = [...byUser.values()]
        .sort((a, b) => b.safe - a.safe)
        .map((u) => `- @${u.num} (${u.safe} kotak) → +${u.xp} XP · +${u.bal} Balance${u.hitBomb ? " 💥" : ""}`)
        .join("\n");
      const mentions = [...byUser.values()].map((u) => u.jid);
      return { lines, mentions };
    };
    if (idx === g.bombIdx) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      g.picks.push({ num: senderNum, jid: pJid, box: n, xp: 0, bal: 0, bomb: true });
      const { lines, mentions } = formatPicks();
      await sock.sendMessage(jid, {
        text: `💥 *BOOM!* @${senderNum} terkena bom di kotak ${n}!\n\n${renderBomBoard(g.opened, g.bombIdx, true)}\n\n*Rekap Pemain:*\n${lines}`,
        mentions
      }, { quoted: msg });
      return true;
    }
    g.opened.push(idx);
    addXp(senderNum, 15, 20);
    g.picks.push({ num: senderNum, jid: pJid, box: n, xp: 15, bal: 20, bomb: false });
    if (g.opened.length === 8) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      addXp(senderNum, 50, 50);
      g.picks[g.picks.length - 1].xp += 50;
      g.picks[g.picks.length - 1].bal += 50;
      const { lines, mentions } = formatPicks();
      await sock.sendMessage(jid, {
        text: `🎉 *MENANG SEMPURNA!* Semua kotak aman terbuka.\n\n${renderBomBoard(g.opened, g.bombIdx, true)}\n\n*Rekap Pemain:*\n${lines}`,
        mentions
      }, { quoted: msg });
    } else {
      await reply(`Aman! (+15 XP · +20 Balance)\n\n${renderBomBoard(g.opened, g.bombIdx)}\n\nPilih angka lain (1–9):`);
    }
    return true;
  }

  // 4. TicTacToe vs Bot
  if (g.kind === "ttt") {
    const n = parseInt(ans, 10);
    if (!n || n < 1 || n > 9) continue;
    const idx = n - 1;
    if (g.board[idx]) return false;
    g.board[idx] = "❌";
    if (checkTTTWin(g.board, "❌")) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      addXp(senderNum, 60, 40);
      await reply(`Kamu menang!\n\n${renderTTT(g.board)}\n\n+60 XP · +40 Balance`);
      return true;
    }
    const empty = g.board.map((v, i) => (v ? -1 : i)).filter((i) => i !== -1);
    if (!empty.length) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      addXp(senderNum, 20, 10);
      await reply(`Seri!\n\n${renderTTT(g.board)}\n\n+20 XP · +10 Balance`);
      return true;
    }
    const botMove = pick(empty);
    g.board[botMove] = "⭕";
    if (checkTTTWin(g.board, "⭕")) {
      clearTimeout(g.timer);
      activeGames.delete(sessionKey);
      await reply(`Bot menang!\n\n${renderTTT(g.board)}`);
      return true;
    }
    await reply(`${renderTTT(g.board)}\n\nGiliran kamu (ketik 1–9):`);
    return true;
  }

  }
  return false;
}

async function handleGameCommands(sock, msg, command, args, ctxInfo) {
  const gKey = `${ctxInfo.jid}|${command === "bom" ? "tebakbom" : command}`;
  const { jid, senderNum, user } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });

  // Hint & Nyerah
  if (command === "hint") {
    const foundEntry = [...activeGames.entries()].reverse().find(([k]) => k === jid || k.startsWith(jid + "|"));
    const g = foundEntry?.[1];
    const foundKey = foundEntry?.[0];
    if (!g || g.kind !== "quiz") return reply("Tidak ada game tebak-tebakan yang sedang aktif.");
    return reply(`Hint: \`${makeHint(g.answer)}\``);
  }
  if (command === "nyerah") {
    const foundEntry = [...activeGames.entries()].reverse().find(([k]) => k === jid || k.startsWith(jid + "|"));
    const g = foundEntry?.[1];
    const foundKey = foundEntry?.[0];
    if (!g) return reply("Tidak ada game yang sedang aktif.");
    clearTimeout(g.timer);
    activeGames.delete(foundKey);
    const ans = g.answer || (g.answers ? g.answers.join(", ") : "-");
    return reply(`Game dihentikan. Jawaban: *${ans}*`);
  }

  // Economy inside GAME
  if (command === "buylimit") {
    const qty = parseInt(args[0], 10) || 1;
    if (qty <= 0) return reply("Masukkan jumlah limit yang valid. Contoh: `buylimit 5`");
    if (user.limit === "Unlimited") return reply("Limit kamu sudah Unlimited.");
    const cost = qty * 100;
    if ((user.balance || 0) < cost) return reply(`Balance tidak cukup. Butuh ${cost} Balance (saldo kamu: ${user.balance || 0}).`);
    user.balance -= cost;
    user.limit = (Number(user.limit) || 0) + qty;
    saveDB(db);
    return reply(`Success. beli *${qty} limit* seharga ${cost} Balance.\n• Limit: ${user.limit}\n• Balance: ${user.balance}`);
  }

  if (command === "tfbalance") {
    const ctx = msg.message?.extendedTextMessage?.contextInfo;
    const refJid = ctx?.mentionedJid?.[0] || ctx?.participant;
    const targetNum = refJid ? refJid.replace(/@.+$/, "") : (args[0] || "").replace(/[^0-9]/g, "");
    const amt = parseInt(refJid ? args[0] : args[1], 10);
    if (!targetNum || targetNum.length < 8 || !amt || amt <= 0) {
      return reply("Gunakan: `tfbalance @user <jumlah>` atau `tfbalance 628xxx <jumlah>`");
    }
    if (targetNum === senderNum) return reply("Tidak bisa transfer ke diri sendiri.");
    if ((user.balance || 0) < amt) return reply(`Balance tidak cukup (saldo kamu: ${user.balance || 0}).`);
    const targetUser = getUser(targetNum, targetNum);
    user.balance -= amt;
    targetUser.balance = (targetUser.balance || 0) + amt;
    saveDB(db);
    return reply(`Transfer *${amt} Balance* ke @${targetNum} berhasil.\nSisa Balance: ${user.balance}`, { mentions: [`${targetNum}@s.whatsapp.net`] });
  }

  if (command === "redeem") {
    const code = (args[0] || "").toUpperCase();
    if (!code) return reply("Masukkan kode redeem. Contoh: `redeem BONUS100`");
    const store = ensureOwnerStore();
    const item = store.redeem[code];
    if (!item) return reply("Kode redeem tidak valid atau sudah kedaluwarsa.");
    if (item.usedBy.includes(senderNum)) return reply("Kamu sudah pernah mengklaim kode ini.");
    if (item.usedBy.length >= item.maxUse) return reply("Kuota klaim kode redeem ini sudah habis.");
    item.usedBy.push(senderNum);
    user.balance = (user.balance || 0) + item.reward;
    saveDB(db);
    return reply(`Redeem *${code}* Success!\n+${item.reward} Balance (Total: ${user.balance})`);
  }

  // Truth / Dare
  if (command === "truth") return reply(`*Truth*\n${pick(TRUTHS)}`);
  if (command === "dare") return reply(`*Dare*\n${pick(DARES)}`);

  // Suit
  if (command === "suit") {
    const choice = (args[0] || "").toLowerCase();
    const opts = ["batu", "gunting", "kertas"];
    if (!opts.includes(choice)) return reply("Gunakan: `suit batu`, `suit gunting`, atau `suit kertas`.");
    const bot = pick(opts);
    let res = "Seri!";
    if (
      (choice === "batu" && bot === "gunting") ||
      (choice === "gunting" && bot === "kertas") ||
      (choice === "kertas" && bot === "batu")
    ) {
      addXp(senderNum, 25, 30);
      res = "Kamu menang! (+25 XP · +30 Balance)";
    } else if (choice !== bot) {
      res = "Kamu kalah!";
    }
    return reply(`*Suit*\n• Kamu : ${choice}\n• Bot  : ${bot}\n• Hasil: ${res}`);
  }

  // Slot (sloth)
  if (command === "sloth") {
    const bet = parseInt(args[0], 10) || 10;
    if (bet <= 0) return reply("Taruhan minimal 1 Balance.");
    if ((user.balance || 0) < bet) return reply(`Balance tidak cukup (saldo kamu: ${user.balance || 0}).`);
    const syms = ["🍒", "🍋", "🍇", "🔔", "💎", "7️⃣"];
    const r = [pick(syms), pick(syms), pick(syms)];
    user.balance -= bet;
    let msgOut = `🎰 [ ${r.join(" | ")} ]\n`;
    if (r[0] === r[1] && r[1] === r[2]) {
      const win = bet * 5;
      user.balance += win;
      addXp(senderNum, 50, 0);
      msgOut += `Jackpot! Menang *${win} Balance* (+50 XP)`;
    } else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) {
      const win = bet * 2;
      user.balance += win;
      addXp(senderNum, 20, 0);
      msgOut += `Menang kecil! Dapat *${win} Balance* (+20 XP)`;
    } else {
      msgOut += `Belum beruntung (-${bet} Balance)`;
    }
    saveDB(db);
    return reply(`${msgOut}\nSaldo: ${user.balance}`);
  }

  // Werewolf2 (mini lobby)
  if (command === "werewolf2") {
    if (!jid.endsWith("@g.us")) return reply("Werewolf hanya bisa dimainkan di dalam grup.");
    return reply("*Werewolf*\nSiap dimainkan bersama anggota grup. Kumpulkan minimal 4 pemain lalu mulai sesi.");
  }

  // Check if another active game is running in this chat
  if (activeGames.has(jid)) {
    return reply("Masih ada game aktif di chat ini. Selesaikan dulu atau ketik `nyerah`.");
  }

  // Math dengan tingkat kesulitan: easy, normal, hard/sulit, extreme
  if (command === "math") {
    const rawDiff = (args[0] || "").toLowerCase();
    const diffMap = {
      easy: "easy", mudah: "easy",
      normal: "normal", sedang: "normal", medium: "normal",
      hard: "hard", sulit: "hard", susah: "hard",
      extreme: "extreme", mustahil: "extreme", insane: "extreme"
    };
    const diff = diffMap[rawDiff];
    if (!diff) {
      return reply(
        `*MATH — Pilih Tingkat Kesulitan*\n\n` +
        `• \`.math easy\` — Mudah (+25 XP · +15 Bal)\n` +
        `• \`.math normal\` — Sedang (+45 XP · +30 Bal)\n` +
        `• \`.math hard\` — Sulit (+75 XP · +50 Bal)\n` +
        `• \`.math extreme\` — Ekstrem (+120 XP · +80 Bal)`
      );
    }

    const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
    let expr = "", ans = 0, sec = 60, xp = 45, bal = 30, label = "Normal";

    if (diff === "easy") {
      const a = rand(1, 20), b = rand(1, 20);
      const op = pick(["+", "-"]);
      expr = `${a} ${op} ${b}`;
      ans = op === "+" ? a + b : a - b;
      sec = 45; xp = 25; bal = 15; label = "Easy";
    } else if (diff === "normal") {
      const op = pick(["+", "-", "*"]);
      const a = op === "*" ? rand(3, 15) : rand(15, 90);
      const b = op === "*" ? rand(3, 12) : rand(10, 70);
      expr = `${a} ${op === "*" ? "×" : op} ${b}`;
      ans = op === "+" ? a + b : op === "-" ? a - b : a * b;
      sec = 60; xp = 45; bal = 30; label = "Normal";
    } else if (diff === "hard") {
      const a = rand(12, 45), b = rand(6, 25), c = rand(10, 60);
      const mode = pick([1, 2]);
      if (mode === 1) {
        expr = `(${a} × ${b}) + ${c}`;
        ans = a * b + c;
      } else {
        const divB = rand(3, 15);
        const divRes = rand(8, 35);
        const divA = divB * divRes;
        expr = `(${divA} ÷ ${divB}) × ${rand(2, 9)}`;
        const mult = parseInt(expr.split("× ")[1], 10);
        ans = divRes * mult;
      }
      sec = 75; xp = 75; bal = 50; label = "Hard";
    } else {
      const a = rand(15, 60), b = rand(12, 40), c = rand(5, 20);
      expr = `(${a} × ${b}) - (${c}²)`;
      ans = a * b - c * c;
      sec = 90; xp = 120; bal = 80; label = "Extreme";
    }

    const timer = setTimeout(() => {
      if (activeGames.get(gKey)?.kind === "quiz") {
        activeGames.delete(gKey);
        sock.sendMessage(jid, { text: `Waktu habis! Jawaban: *${ans}*` }).catch(() => {});
      }
    }, sec * 1000);
    activeGames.set(gKey, { kind: "quiz", answer: String(ans), xp, bal, timer });
    return reply(
      `*MATH [${label}]*\n` +
      `Berapakah hasil dari: *${expr}* ?\n\n` +
      `_Waktu ${sec} detik · Hadiah +${xp} XP & +${bal} Balance · Ketik langsung jawabannya._`
    );
  }

  // Family100
  if (command === "family100") {
    const item = pick(FAMILY100_BANK);
    const timer = setTimeout(() => {
      if (activeGames.get(gKey)?.kind === "family100") {
        activeGames.delete(gKey);
        sock.sendMessage(jid, { text: `Waktu habis! Jawaban: ${item.a.join(", ")}` }).catch(() => {});
      }
    }, 90000);
    activeGames.set(gKey, { kind: "family100", answers: item.a, found: [], timer });
    return reply(`*Family 100*\n${item.q}\n_(${item.a.length} jawaban, waktu 90 detik)_`);
  }

  // Bom / Tebakbom
  if (command === "bom" || command === "tebakbom") {
    const bombIdx = Math.floor(Math.random() * 9);
    const timer = setTimeout(() => {
      activeGames.delete(gKey);
    }, 120000);
    activeGames.set(gKey, { kind: "bom", bombIdx, opened: [], picks: [], timer });
    return reply(`*Tebak Bom*\nPilih angka 1–9 dan hindari bom!\n\n${renderBomBoard([], bombIdx)}`);
  }

  // TicTacToe
  if (command === "tictactoe") {
    const board = Array(9).fill("");
    const timer = setTimeout(() => {
      activeGames.delete(gKey);
    }, 120000);
    activeGames.set(gKey, { kind: "ttt", board, timer });
    return reply(`*Tic-Tac-Toe (Kamu ❌ vs Bot ⭕)*\n\n${renderTTT(board)}\n\nKetik angka 1–9 untuk melangkah:`);
  }

  // Tebak Gambar (instan dengan background prefetch + retry 3x jika URL gambar 404)
  if (command === "tebakgambar") {
    try {
      let item = null, imgPayload = null;
      if (prefetchedTG?.buffer?.length > 1000) {
        item = prefetchedTG.item;
        imgPayload = prefetchedTG.buffer;
        prefetchedTG = null;
        prefetchNextTebakGambar();
      } else {
        if (!tebakGambarCache) {
          const res = await fetch("https://raw.githubusercontent.com/BochilTeam/database/master/games/tebakgambar.json");
          tebakGambarCache = await res.json();
        }
        for (let attempt = 0; attempt < 3; attempt++) {
          const cand = pick(tebakGambarCache);
          try {
            let imgRes = await fetch(`https://wsrv.nl/?url=${encodeURIComponent(cand.img)}&output=jpg`).catch(() => null);
            if (!imgRes || !imgRes.ok) imgRes = await fetch(cand.img, { headers: { "User-Agent": "Mozilla/5.0" } });
            if (imgRes.ok) {
              const b = Buffer.from(await imgRes.arrayBuffer());
              if (b.length > 1000) {
                item = cand;
                imgPayload = b;
                break;
              }
            }
          } catch {}
        }
        prefetchNextTebakGambar();
      }
      if (!item || !imgPayload) return reply(fb.error);
      const ans = String(item.jawaban || "").trim().toLowerCase();
      const timer = setTimeout(() => {
        if (activeGames.get(gKey)?.kind === "quiz") {
          activeGames.delete(gKey);
          sock.sendMessage(jid, { text: `Waktu habis! Jawaban: *${item.jawaban}*` }).catch(() => {});
        }
      }, 60000);
      activeGames.set(gKey, { kind: "quiz", answer: ans, timer });
      await sock.sendMessage(
        jid,
        {
          image: imgPayload,
          caption:
            `*TEBAK GAMBAR*\n` +
            `${item.deskripsi ? `Clue: ${item.deskripsi}\n\n` : "\n"}` +
            `_Waktu 60 detik · Ketik langsung jawabannya (atau .hint / .nyerah)._`
        },
        { quoted: msg }
      );
    } catch (err) {
      console.error("[TEBAKGAMBAR]", err.message);
      await reply(fb.error);
    }
    return true;
  }

  // Standard Quiz games
  if (QUIZ_BANK[command]) {
    const [q, a] = pick(QUIZ_BANK[command]);
    const timer = setTimeout(() => {
      if (activeGames.get(gKey)?.kind === "quiz") {
        activeGames.delete(gKey);
        sock.sendMessage(jid, { text: `Waktu habis! Jawaban: *${a}*` }).catch(() => {});
      }
    }, 60000);
    activeGames.set(gKey, { kind: "quiz", answer: a.toLowerCase(), timer });
    return reply(`*${command.toUpperCase()}*\n${q}\n\n_Waktu 60 detik · Ketik \`hint\` untuk bantuan atau \`nyerah\`._`);
  }

  return false;
}

const GAME_COMMANDS = new Set([
  "asahotak", "bom", "buylimit", "caklontong", "dare", "family100", "hint", "math",
  "nyerah", "redeem", "siapakahaku", "sloth", "suit", "susunkalimat", "susunkata",
  "susunlirik", "tebakbendera", "tebakbom", "tebakemoji", "tebakgambar", "tebakkata", "tekateki",
  "tfbalance", "tictactoe", "truth", "werewolf2"
]);

module.exports = { GAME_COMMANDS, handleGamePassive, handleGameCommands };
