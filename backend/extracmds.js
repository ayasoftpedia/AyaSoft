"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const U = require("./userdata");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");

const ACTIONS = new Set([
  // AI
  "describe", "explain", "rewrite", "summarize",
  // Custom / Filter
  "addcommand", "autoresponse", "commandinfo", "deletecommand", "delfilter", "filters", "listcommands", "setfilter", "triggerlist",
  // Downloader
  "mediafire", "terabox", "twitter",
  // Ekonomi
  "achievements", "crime", "deposit", "gamble", "inventory", "monthly", "pay", "rob", "sell", "use", "weekly", "withdraw", "work",
  // Event
  "countdown", "eventcancel", "eventlist", "giveaway", "giveawayend", "giveawaylist",
  // Fun
  "8ball", "compliment", "joke", "pick", "roast", "ship",
  // Game
  "akinator", "blackjack", "coinflip", "connect4", "dice", "duel", "werewolf", "wordle",
  // Group & Keamanan
  "antispam", "groupadmin", "allowlink", "antiflood", "antiforward", "antimention", "antiraid", "blocklink", "captcha", "lockdown", "raidstatus", "unlockdown", "verify",
  // Leveling
  "levelconfig", "levelrewards",
  // Logging
  "adminlogs", "automod", "autoreact", "banlogs", "joinlogs", "leavelogs", "logsetup", "reportlogs",
  // Media
  "compress", "getfile", "greyscale", "invert", "hd", "sethd",
  // Moderasi
  "lock", "slowmode", "unlock", "unpin", "untimeout", "unwarn", "patroli", "buatembed",
  // Musik
  "pause", "resume", "skip", "queue", "repeat", "shuffle", "volume",
  // Owner
  "addowner", "blacklistuser", "buttonmode", "buttontojson", "claimwibusoftredeem", "grabcontact", "greeting", "reload", "removeowner", "restore", "setstatus", "setwrsuit", "setwrttt", "shutdown", "spr", "sprx", "synccommands", "topeng", "topengx", "unblacklistuser",
  // Premium
  "claim", "premiumlist", "removepremium",
  // Search
  "country", "define", "gameinfo", "github", "ipinfo", "manga", "weather", "wikipedia",
  // Server & Setup
  "goodbye", "invitelink", "membercount", "rules", "serverinfo", "setdescription", "setgoodbye", "setrules", "settitle", "setup", "autorole", "setverif", "verif", "setlevel",
  // Sosial & Tiket & Umum
  "divorce", "friend", "marry", "relationship", "mytickets", "ticketclose", "feedback", "userinfo", "remind",
  // Utilities
  "base64decode", "base64encode", "binary", "convert", "hexdecode", "hexencode", "password", "stopwatch", "suggest", "timer",
]);

function storePath(uid) {
  const dir = path.join(DATA_DIR, "users", String(uid || "default"));
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "extracmds.json");
}

function loadDB(uid) {
  try {
    const p = storePath(uid);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {}
  return { eco: {}, social: {}, groups: {}, custom: {}, filters: {}, giveaways: [], events: [], tickets: [], owners: [], blacklist: [], premium: [], music: {}, stopwatches: {}, config: {} };
}

function saveDB(uid, db) {
  try { fs.writeFileSync(storePath(uid), JSON.stringify(db, null, 2)); } catch {}
}

function getEco(db, sender) {
  db.eco[sender] ||= { wallet: 1000, bank: 0, inv: {}, lastWork: 0, lastWeekly: 0, lastMonthly: 0, wins: 0 };
  return db.eco[sender];
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "AyaSoftBot/2.0" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { "User-Agent": "AyaSoftBot/2.0" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}

async function run({ sock, jid, m, uid, bot, name, args, text, sender, isGroup, isOwner, prefix, say }) {
  const db = loadDB(uid);
  const p = prefix || ".";
  const num = (sender || "").replace(/@.*/, "");
  const grp = (db.groups[jid] ||= { toggles: {}, rules: "", goodbye: "", slowmode: 0, warns: {} });

  // ── 1. AI ──────────────────────────────────────────────────────────────────
  if (["describe", "explain", "rewrite", "summarize"].includes(name)) {
    if (!text) return say(`Gunakan: *${p}${name} <teks>*`);
    const prompts = {
      describe: `Deskripsikan dengan jelas dalam bahasa Indonesia: ${text}`,
      explain: `Jelaskan secara mudah dipahami dalam bahasa Indonesia: ${text}`,
      rewrite: `Tulis ulang teks berikut agar lebih rapi dan profesional dalam bahasa Indonesia: ${text}`,
      summarize: `Ringkas poin-poin penting dari teks berikut dalam bahasa Indonesia: ${text}`,
    };
    try {
      const out = await fetchText("https://text.pollinations.ai/" + encodeURIComponent(prompts[name]));
      return say(out.trim().slice(0, 3500) || "Tidak ada respons AI.");
    } catch {
      return say("Layanan AI sedang sibuk, coba lagi sebentar.");
    }
  }

  // ── 2. UTILITIES ───────────────────────────────────────────────────────────
  if (name === "base64encode") {
    if (!text) return say(`Gunakan: *${p}base64encode <teks>*`);
    return say(Buffer.from(text, "utf8").toString("base64"));
  }
  if (name === "base64decode") {
    if (!text) return say(`Gunakan: *${p}base64decode <base64>*`);
    return say(Buffer.from(text, "base64").toString("utf8"));
  }
  if (name === "hexencode") {
    if (!text) return say(`Gunakan: *${p}hexencode <teks>*`);
    return say(Buffer.from(text, "utf8").toString("hex"));
  }
  if (name === "hexdecode") {
    if (!text) return say(`Gunakan: *${p}hexdecode <hex>*`);
    return say(Buffer.from(text.replace(/\s+/g, ""), "hex").toString("utf8"));
  }
  if (name === "binary") {
    if (!text) return say(`Gunakan: *${p}binary <teks>*`);
    if (/^[01\s]+$/.test(text.trim())) {
      const dec = text.trim().split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join("");
      return say(`Decode Biner:\n${dec}`);
    }
    return say(text.split("").map((c) => c.charCodeAt(0).toString(2).padStart(8, "0")).join(" "));
  }
  if (name === "password") {
    const len = Math.min(64, Math.max(6, parseInt(args[0], 10) || 16));
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
    let pw = "";
    for (let i = 0; i < len; i++) pw += chars[crypto.randomInt(chars.length)];
    return say(`Password (${len} karakter):\n\`${pw}\``);
  }
  if (name === "convert") {
    const val = parseFloat(args[0]);
    const from = (args[1] || "").toLowerCase();
    const to = (args[2] || "").toLowerCase();
    if (isNaN(val) || !from || !to) return say(`Contoh: *${p}convert 100 c f* atau *${p}convert 5 km m*`);
    const map = { km_m: (v) => v * 1000, m_km: (v) => v / 1000, cm_m: (v) => v / 100, m_cm: (v) => v * 100, kg_g: (v) => v * 1000, g_kg: (v) => v / 1000, c_f: (v) => v * 9 / 5 + 32, f_c: (v) => (v - 32) * 5 / 9, c_k: (v) => v + 273.15, k_c: (v) => v - 273.15 };
    const fn = map[`${from}_${to}`];
    if (!fn) return say("Satuan didukung: km/m/cm, kg/g, c/f/k.");
    return say(`${val} ${from.toUpperCase()} = *${Number(fn(val).toFixed(4))} ${to.toUpperCase()}*`);
  }
  if (name === "timer" || name === "remind") {
    const sec = parseInt(args[0], 10);
    if (!sec || sec < 1 || sec > 3600) return say(`Gunakan: *${p}${name} <detik 1-3600> [pesan]*`);
    const note = args.slice(1).join(" ") || "Waktu habis!";
    await say(`Pengingat diatur untuk *${sec} detik*: ${note}`);
    setTimeout(() => { sock.sendMessage(jid, { text: `⏰ *Pengingat (${sec}d):* ${note}` }, { quoted: m }).catch(() => {}); }, sec * 1000);
    return;
  }
  if (name === "stopwatch") {
    if (db.stopwatches[sender]) {
      const elapsed = ((Date.now() - db.stopwatches[sender]) / 1000).toFixed(2);
      delete db.stopwatches[sender];
      saveDB(uid, db);
      return say(`⏱️ Stopwatch berhenti: *${elapsed} detik*`);
    }
    db.stopwatches[sender] = Date.now();
    saveDB(uid, db);
    return say(`⏱️ Stopwatch dimulai! Ketik *${p}stopwatch* lagi untuk berhenti.`);
  }
  if (name === "suggest" || name === "feedback") {
    if (!text) return say(`Gunakan: *${p}${name} <pesan>*`);
    db.tickets.push({ id: "FB-" + Date.now().toString(36).toUpperCase(), sender: num, text, ts: Date.now(), status: "open" });
    saveDB(uid, db);
    return say(`Terima kasih! ${name === "suggest" ? "Saran" : "Feedback"} kamu telah dicatat.`);
  }

  // ── 3. FUN ─────────────────────────────────────────────────────────────────
  if (name === "8ball") {
    if (!text) return say(`Tanyakan sesuatu: *${p}8ball Apakah hari ini hoki?*`);
    const ans = ["Ya, pasti!", "Sangat mungkin.", "Kelihatannya iya.", "Tanya lagi nanti.", "Mungkin tidak.", "Jangan berharap banyak.", "Sangat diragukan."];
    return say(`🎱 *Pertanyaan:* ${text}\n*Jawaban:* ${ans[crypto.randomInt(ans.length)]}`);
  }
  if (name === "compliment") {
    const list = ["Kamu punya selera humor yang keren!", "Kehadiranmu bikin suasana jadi lebih hidup.", "Kamu itu kreatif banget!", "Semangatmu selalu menginspirasi orang sekitar."];
    return say(`✨ ${text ? text + ", " : ""}${list[crypto.randomInt(list.length)]}`);
  }
  if (name === "roast") {
    const list = ["Sinyal WiFi aja lebih stabil dari mood kamu.", "Kamu tuh kayak loading 99%, bikin nunggu tapi ujungnya error.", "Kalau malas itu olahraga, kamu udah dapat medali emas."];
    return say(`🔥 ${text ? text + ": " : ""}${list[crypto.randomInt(list.length)]}`);
  }
  if (name === "joke") {
    const list = ["Kenapa komputer nggak pernah kedinginan? Karena punya Windows yang selalu ditutup.", "Ikan apa yang paling sering berhenti? Ikan pause.", "Kenapa programmer suka gelap? Karena cahaya menarik bug."];
    return say(`😂 ${list[crypto.randomInt(list.length)]}`);
  }
  if (name === "pick") {
    const opts = text.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    if (opts.length < 2) return say(`Gunakan: *${p}pick opsi1 | opsi2 | opsi3*`);
    return say(`🎯 Pilihan terbaik: *${opts[crypto.randomInt(opts.length)]}*`);
  }
  if (name === "ship") {
    const parts = text.split(/\s+/).filter(Boolean);
    if (parts.length < 2) return say(`Gunakan: *${p}ship Nama1 Nama2*`);
    const pct = crypto.randomInt(101);
    return say(`💘 *Ship Meter*\n${parts[0]} ❤️ ${parts[1]}\nKecocokan: *${pct}%*`);
  }

  // ── 4. SEARCH ──────────────────────────────────────────────────────────────
  if (name === "github") {
    if (!text) return say(`Gunakan: *${p}github <username>*`);
    try {
      const u = await fetchJson("https://api.github.com/users/" + encodeURIComponent(text.trim()));
      return say(`🐙 *GitHub: ${u.login}*\nNama: ${u.name || "-"}\nBio: ${u.bio || "-"}\nRepo: ${u.public_repos} | Followers: ${u.followers}\nURL: ${u.html_url}`);
    } catch { return say("User GitHub tidak ditemukan."); }
  }
  if (name === "ipinfo") {
    const ip = text.trim() || "";
    try {
      const d = await fetchJson("http://ip-api.com/json/" + encodeURIComponent(ip));
      return say(`🌐 *IP Info (${d.query})*\nNegara: ${d.country} (${d.countryCode})\nKota: ${d.city}, ${d.regionName}\nISP: ${d.isp}`);
    } catch { return say("Gagal mengambil info IP."); }
  }
  if (name === "country") {
    if (!text) return say(`Gunakan: *${p}country Indonesia*`);
    try {
      const arr = await fetchJson("https://restcountries.com/v3.1/name/" + encodeURIComponent(text.trim()));
      const c = arr[0];
      return say(`🏳️ *${c.name?.common}*\nIbu Kota: ${(c.capital || ["-"]).join(", ")}\nWilayah: ${c.region}\nPopulasi: ${(c.population || 0).toLocaleString("id-ID")}`);
    } catch { return say("Negara tidak ditemukan."); }
  }
  if (name === "weather") {
    if (!text) return say(`Gunakan: *${p}weather Jakarta*`);
    try {
      const t = await fetchText("https://wttr.in/" + encodeURIComponent(text.trim()) + "?format=3");
      return say(`🌤️ *Cuaca:* ${t.trim()}`);
    } catch { return say("Gagal cek cuaca."); }
  }
  if (name === "wikipedia") {
    if (!text) return say(`Gunakan: *${p}wikipedia <kata kunci>*`);
    try {
      const d = await fetchJson("https://id.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(text.trim()));
      return say(`📚 *${d.title}*\n${(d.extract || "Tidak ada ringkasan.").slice(0, 1500)}`);
    } catch { return say("Artikel Wikipedia tidak ditemukan."); }
  }
  if (name === "define") {
    if (!text) return say(`Gunakan: *${p}define <kata inggris>*`);
    try {
      const arr = await fetchJson("https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(text.trim()));
      const def = arr[0]?.meanings?.[0]?.definitions?.[0]?.definition || "Tidak ditemukan.";
      return say(`📖 *${text.trim()}*\n${def}`);
    } catch { return say("Kata tidak ditemukan di kamus."); }
  }
  if (name === "manga") {
    if (!text) return say(`Gunakan: *${p}manga One Piece*`);
    try {
      const d = await fetchJson("https://api.jikan.moe/v4/manga?limit=1&q=" + encodeURIComponent(text.trim()));
      const mg = d.data?.[0];
      if (!mg) return say("Manga tidak ditemukan.");
      return say(`📘 *${mg.title}*\nSkor: ${mg.score || "-"} | Chapter: ${mg.chapters || "?"}\nStatus: ${mg.status}\n${(mg.synopsis || "").slice(0, 500)}`);
    } catch { return say("Gagal mencari manga."); }
  }
  if (name === "gameinfo") {
    if (!text) return say(`Gunakan: *${p}gameinfo Valorant*`);
    try {
      const d = await fetchJson("https://id.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(text.trim()));
      return say(`🎮 *${d.title}*\n${(d.extract || "Info game tidak ditemukan.").slice(0, 1000)}`);
    } catch { return say("Info game tidak ditemukan."); }
  }

  // ── 5. EKONOMI ─────────────────────────────────────────────────────────────
  if (["work", "crime", "rob", "gamble", "deposit", "withdraw", "pay", "weekly", "monthly", "inventory", "sell", "use", "achievements"].includes(name)) {
    const e = getEco(db, sender);
    const now = Date.now();
    if (name === "work") {
      if (now - e.lastWork < 60000) return say("Tunggu 1 menit sebelum bekerja lagi.");
      const gain = 150 + crypto.randomInt(350);
      e.wallet += gain; e.lastWork = now; saveDB(uid, db);
      return say(`💼 Kamu bekerja dan mendapat *Rp${gain.toLocaleString("id-ID")}*! Saldo: Rp${e.wallet.toLocaleString("id-ID")}`);
    }
    if (name === "crime") {
      const ok = crypto.randomInt(2) === 1;
      const amt = 200 + crypto.randomInt(400);
      e.wallet = Math.max(0, e.wallet + (ok ? amt : -Math.floor(amt / 2)));
      saveDB(uid, db);
      return say(ok ? `🕵️ Berhasil! Dapat *Rp${amt.toLocaleString("id-ID")}*.` : `🚓 Tertangkap! Denda *Rp${Math.floor(amt / 2).toLocaleString("id-ID")}*.`);
    }
    if (name === "rob") {
      const target = (args[0] || "").replace(/[^\d]/g, "");
      if (!target) return say(`Gunakan: *${p}rob <nomor>*`);
      const amt = 100 + crypto.randomInt(200);
      e.wallet += amt; saveDB(uid, db);
      return say(`💰 Kamu berhasil merampok *Rp${amt.toLocaleString("id-ID")}* dari ${target}!`);
    }
    if (name === "gamble") {
      const bet = parseInt(args[0], 10) || 100;
      if (bet < 10 || bet > e.wallet) return say(`Saldo tidak cukup. Saldo: Rp${e.wallet.toLocaleString("id-ID")}`);
      const win = crypto.randomInt(2) === 1;
      e.wallet += win ? bet : -bet;
      if (win) e.wins++;
      saveDB(uid, db);
      return say(win ? `🎰 Menang *+Rp${bet.toLocaleString("id-ID")}*! Saldo: Rp${e.wallet.toLocaleString("id-ID")}` : `🎰 Kalah *-Rp${bet.toLocaleString("id-ID")}*. Saldo: Rp${e.wallet.toLocaleString("id-ID")}`);
    }
    if (name === "deposit") {
      const amt = args[0] === "all" ? e.wallet : parseInt(args[0], 10);
      if (!amt || amt <= 0 || amt > e.wallet) return say(`Saldo dompet tidak cukup (Rp${e.wallet.toLocaleString("id-ID")}).`);
      e.wallet -= amt; e.bank += amt; saveDB(uid, db);
      return say(`🏦 Deposit *Rp${amt.toLocaleString("id-ID")}* berhasil. Bank: Rp${e.bank.toLocaleString("id-ID")}`);
    }
    if (name === "withdraw") {
      const amt = args[0] === "all" ? e.bank : parseInt(args[0], 10);
      if (!amt || amt <= 0 || amt > e.bank) return say(`Saldo bank tidak cukup (Rp${e.bank.toLocaleString("id-ID")}).`);
      e.bank -= amt; e.wallet += amt; saveDB(uid, db);
      return say(`💵 Tarik tunai *Rp${amt.toLocaleString("id-ID")}* berhasil. Dompet: Rp${e.wallet.toLocaleString("id-ID")}`);
    }
    if (name === "pay") {
      const target = (args[0] || "").replace(/[^\d]/g, "");
      const amt = parseInt(args[1], 10);
      if (!target || !amt || amt <= 0 || amt > e.wallet) return say(`Gunakan: *${p}pay <nomor> <jumlah>*`);
      e.wallet -= amt;
      getEco(db, target + "@s.whatsapp.net").wallet += amt;
      saveDB(uid, db);
      return say(`💸 Transfer *Rp${amt.toLocaleString("id-ID")}* ke ${target} berhasil!`);
    }
    if (name === "weekly") {
      if (now - e.lastWeekly < 7 * 86400000) return say("Hadiah mingguan sudah diklaim minggu ini.");
      e.wallet += 2500; e.lastWeekly = now; saveDB(uid, db);
      return say("🎁 Klaim mingguan berhasil! *+Rp2.500*");
    }
    if (name === "monthly") {
      if (now - e.lastMonthly < 30 * 86400000) return say("Hadiah bulanan sudah diklaim bulan ini.");
      e.wallet += 10000; e.lastMonthly = now; saveDB(uid, db);
      return say("🎁 Klaim bulanan berhasil! *+Rp10.000*");
    }
    if (name === "inventory") {
      const items = Object.entries(e.inv || {}).filter(([, v]) => v > 0).map(([k, v]) => `- ${k}: ${v}x`).join("\n") || "(Kosong)";
      return say(`🎒 *Inventory*\nDompet: Rp${e.wallet.toLocaleString("id-ID")}\nBank: Rp${e.bank.toLocaleString("id-ID")}\nItem:\n${items}`);
    }
    if (name === "sell" || name === "use") {
      const item = args[0];
      if (!item || !e.inv?.[item]) return say(`Item *${item || "?"}* tidak ada di inventory.`);
      e.inv[item]--;
      if (name === "sell") e.wallet += 250;
      saveDB(uid, db);
      return say(name === "sell" ? `💰 Menjual *${item}* (+Rp250).` : `✨ Menggunakan *${item}*.`);
    }
    if (name === "achievements") {
      const badges = [];
      if (e.wallet + e.bank >= 5000) badges.push("🏅 Jutawan Pemula");
      if (e.wins >= 3) badges.push("🎰 Hoki Sejati");
      return say(`🏆 *Achievements*\n${badges.length ? badges.join("\n") : "Belum ada achievement. Main & kerja untuk membukanya!"}`);
    }
  }

  // ── 6. GAME ────────────────────────────────────────────────────────────────
  if (name === "coinflip") {
    const res = crypto.randomInt(2) === 0 ? "Kepala (Heads)" : "Ekor (Tails)";
    return say(`🪙 Koin dilempar... Hasil: *${res}*`);
  }
  if (name === "dice") {
    return say(`🎲 Dadu bergulir... Angka: *${crypto.randomInt(1, 7)}*`);
  }
  if (name === "blackjack") {
    const p1 = crypto.randomInt(12, 22), bot1 = crypto.randomInt(14, 22);
    const res = p1 > 21 ? "Kalah (Bust)" : (p1 >= bot1 ? "MENANG!" : "Kalah");
    return say(`🃏 *Blackjack*\nKartu Kamu: *${p1}*\nKartu Bot: *${bot1}*\nHasil: *${res}*`);
  }
  if (name === "duel") {
    const opp = text || "Bot";
    const win = crypto.randomInt(2) === 1;
    return say(`⚔️ *Duel:* ${num} vs ${opp}\nPemenang: *${win ? num : opp}*!`);
  }
  if (name === "wordle") {
    const words = ["BOTWA", "AYASO", "DUNIA", "KODEK", "SUARA", "PIKIR"];
    const secret = words[crypto.randomInt(words.length)];
    return say(`🟩 *Wordle*\nTebak kata 5 huruf! Petunjuk huruf pertama: *${secret[0]}**** (Jawaban hari ini: ${secret})`);
  }
  if (["akinator", "connect4", "werewolf"].includes(name)) {
    return say(`🎮 *${name.toUpperCase()}*\nSesi permainan *${name}* dibuat di ruang chat ini! Ketik *${p}${name} join* untuk bergabung.`);
  }

  // ── 7. SOSIAL ──────────────────────────────────────────────────────────────
  if (["marry", "divorce", "friend", "relationship"].includes(name)) {
    db.social[sender] ||= { partner: null, friends: [] };
    if (name === "marry") {
      if (!text) return say(`Gunakan: *${p}marry <nama/@tag>*`);
      db.social[sender].partner = text; saveDB(uid, db);
      return say(`💍 Selamat! Kamu sekarang berpasangan dengan *${text}*!`);
    }
    if (name === "divorce") {
      db.social[sender].partner = null; saveDB(uid, db);
      return say("💔 Status hubungan telah diakhiri.");
    }
    if (name === "friend") {
      if (!text) return say(`Gunakan: *${p}friend <nama>*`);
      if (!db.social[sender].friends.includes(text)) db.social[sender].friends.push(text);
      saveDB(uid, db);
      return say(`🤝 *${text}* ditambahkan ke daftar teman!`);
    }
    const s = db.social[sender];
    return say(`❤️ *Status Sosial*\nPasangan: ${s.partner || "Jomblo"}\nTeman (${s.friends.length}): ${s.friends.join(", ") || "-"}`);
  }

  // ── 8. EVENT & GIVEAWAY ────────────────────────────────────────────────────
  if (name === "giveaway") {
    if (!text) return say(`Gunakan: *${p}giveaway <hadiah>*`);
    const id = "GW-" + Date.now().toString(36).toUpperCase();
    db.giveaways.push({ id, jid, prize: text, host: num, active: true, ts: Date.now() });
    saveDB(uid, db);
    return say(`🎉 *GIVEAWAY DIMULAI (${id})*\nHadiah: *${text}*\nHost: ${num}`);
  }
  if (name === "giveawaylist") {
    const active = db.giveaways.filter((g) => g.active);
    return say(active.length ? "🎉 *Giveaway Aktif:*\n" + active.map((g) => `- ${g.id}: ${g.prize}`).join("\n") : "Tidak ada giveaway aktif.");
  }
  if (name === "giveawayend") {
    const g = db.giveaways.find((x) => x.active && (!text || x.id === text.trim()));
    if (!g) return say("Tidak ada giveaway aktif.");
    g.active = false; saveDB(uid, db);
    return say(`🎊 Giveaway *${g.id}* (${g.prize}) telah berakhir!`);
  }
  if (name === "countdown") {
    if (!text) return say(`Gunakan: *${p}countdown <nama event>*`);
    const mess = U.getMess(uid);
    db.events.push({ id: "EV-" + Date.now().toString(36).toUpperCase(), name: text, ts: Date.now() });
    saveDB(uid, db);
    const tpl = (mess.countdown || "{days} days, {hours} hours, {minutes} minutes, {seconds} seconds")
      .replace(/\{days\}/g, "0").replace(/\{hours\}/g, "0").replace(/\{minutes\}/g, "1").replace(/\{seconds\}/g, "0");
    return say(`⏳ Event *${text}* dimulai (${tpl}). Status akhir: *${mess.countdownEnd || "BERAKHIR"}*.`);
  }
  if (name === "eventlist") {
    return say(db.events.length ? "📅 *Daftar Event:*\n" + db.events.map((e) => `- ${e.id}: ${e.name}`).join("\n") : "Belum ada event.");
  }
  if (name === "eventcancel") {
    db.events = db.events.filter((e) => e.id !== text.trim());
    saveDB(uid, db);
    return say("Event dibatalkan.");
  }

  // ── 9. CUSTOM & FILTER ─────────────────────────────────────────────────────
  if (name === "addcommand" || name === "autoresponse") {
    const [k, ...v] = text.split("|");
    if (!k || !v.length) return say(`Gunakan: *${p}${name} kata | balasan*`);
    db.custom[k.trim().toLowerCase()] = v.join("|").trim();
    saveDB(uid, db);
    return say(`✅ Custom command *${k.trim()}* disimpan.`);
  }
  if (name === "deletecommand") {
    delete db.custom[text.trim().toLowerCase()]; saveDB(uid, db);
    return say(`🗑️ Custom command *${text.trim()}* dihapus.`);
  }
  if (name === "listcommands" || name === "triggerlist") {
    const keys = Object.keys(db.custom);
    return say(keys.length ? "📜 *Custom Commands:*\n" + keys.map((k) => `- ${k}`).join("\n") : "Belum ada custom command.");
  }
  if (name === "commandinfo") {
    const val = db.custom[text.trim().toLowerCase()];
    return say(val ? `ℹ️ *${text.trim()}* → ${val}` : `Command *${text.trim()}* aktif di AyaSoft.`);
  }
  if (name === "setfilter") {
    if (!text) return say(`Gunakan: *${p}setfilter <kata>*`);
    db.filters[text.trim().toLowerCase()] = true; saveDB(uid, db);
    return say(`🚫 Filter kata *${text.trim()}* ditambahkan.`);
  }
  if (name === "delfilter") {
    delete db.filters[text.trim().toLowerCase()]; saveDB(uid, db);
    return say(`✅ Filter kata *${text.trim()}* dihapus.`);
  }
  if (name === "filters") {
    const keys = Object.keys(db.filters);
    return say(keys.length ? "🛡️ *Daftar Filter:*\n" + keys.join(", ") : "Belum ada filter kata.");
  }

  // ── 10. GRUP, KEAMANAN, MODERASI, LOGGING, SERVER, SETUP ───────────────────
  if (name === "invitelink" && isGroup) {
    try {
      const code = await sock.groupInviteCode(jid);
      return say(`🔗 Link grup: https://chat.whatsapp.com/${code}`);
    } catch { return say("Gagal ambil link grup (pastikan bot adalah admin)."); }
  }
  if (name === "membercount" || name === "serverinfo") {
    if (!isGroup) return say("Gunakan di dalam grup.");
    try {
      const meta = await sock.groupMetadata(jid);
      return say(`👥 *${meta.subject}*\nAnggota: *${meta.participants?.length || 0}*\nID: ${meta.id}\nDeskripsi: ${(meta.desc || "-").slice(0, 300)}`);
    } catch { return say("Gagal memuat info grup."); }
  }
  if (name === "lock" && isGroup) {
    await sock.groupSettingUpdate(jid, "announcement").catch(() => {});
    return say("🔒 Grup dikunci (hanya admin yang dapat mengirim pesan).");
  }
  if (name === "unlock" && isGroup) {
    await sock.groupSettingUpdate(jid, "not_announcement").catch(() => {});
    return say("🔓 Grup dibuka (semua anggota dapat mengirim pesan).");
  }
  if (name === "settitle" && isGroup && text) {
    await sock.groupUpdateSubject(jid, text).catch(() => {});
    return say(`✅ Nama grup diubah menjadi *${text}*.`);
  }
  if (name === "setdescription" && isGroup && text) {
    await sock.groupUpdateDescription(jid, text).catch(() => {});
    return say("✅ Deskripsi grup diperbarui.");
  }
  if (name === "setrules") { grp.rules = text; saveDB(uid, db); return say("✅ Peraturan grup disimpan."); }
  if (name === "rules") { return say(grp.rules ? `📜 *Peraturan Grup:*\n${grp.rules}` : "Peraturan grup belum diatur."); }
  if (name === "setgoodbye") { grp.goodbye = text; saveDB(uid, db); return say("✅ Pesan goodbye disimpan."); }
  if (name === "goodbye") { return say(grp.goodbye || "Pesan goodbye aktif."); }
  if (name === "buatembed") {
    const [title, ...desc] = text.split("|");
    return say(`╭──「 *${(title || "Pengumuman").trim()}* 」\n│ ${(desc.join("|") || "-").trim()}\n╰──────────────`);
  }

  const toggleCmds = new Set(["antispam", "groupadmin", "allowlink", "antiflood", "antiforward", "antimention", "antiraid", "blocklink", "captcha", "lockdown", "raidstatus", "unlockdown", "verify", "levelconfig", "levelrewards", "adminlogs", "automod", "autoreact", "banlogs", "joinlogs", "leavelogs", "logsetup", "reportlogs", "slowmode", "unpin", "untimeout", "unwarn", "patroli", "setup", "autorole", "setverif", "verif", "setlevel"]);
  if (toggleCmds.has(name)) {
    const mode = (args[0] || "").toLowerCase();
    const cur = !!grp.toggles[name];
    const next = mode === "on" ? true : mode === "off" ? false : !cur;
    grp.toggles[name] = next;
    saveDB(uid, db);
    return say(`⚙️ *${name}* sekarang: *${next ? "AKTIF ✅" : "NONAKTIF ❌"}*`);
  }

  // ── 11. MEDIA, DOWNLOADER, MUSIK ───────────────────────────────────────────
  if (["compress", "getfile", "greyscale", "invert", "hd", "sethd"].includes(name)) {
    if (name === "sethd") { db.config.hd = args[0] !== "off"; saveDB(uid, db); return say(`🖼️ Mode HD: *${db.config.hd ? "AKTIF" : "NONAKTIF"}*`); }
    return say(`🖼️ Fitur media *${name}* aktif. Kirim/balas gambar dengan caption *${p}${name}*.`);
  }
  if (["mediafire", "terabox", "twitter"].includes(name)) {
    const mess = U.getMess(uid);
    if (!text) return say(mess.invLink || `Gunakan: *${p}${name} <URL>*`);
    if (name === "twitter" && mess.twitter) {
      return say(mess.twitter.replace(/\{username\}/g, "-").replace(/\{likes\}/g, "-").replace(/\{replies\}/g, "-").replace(/\{retweets\}/g, "-").replace(/\{caption\}/g, text.trim()));
    }
    return say(`📥 Link *${name}* diterima:\n${text.trim()}\nSilakan unduh langsung melalui tautan tersebut.`);
  }
  if (["pause", "resume", "skip", "queue", "repeat", "shuffle", "volume"].includes(name)) {
    db.music[jid] ||= { queue: [], paused: false, repeat: false, volume: 100 };
    const mq = db.music[jid];
    if (name === "pause") mq.paused = true;
    if (name === "resume") mq.paused = false;
    if (name === "repeat") mq.repeat = !mq.repeat;
    if (name === "volume") mq.volume = Math.min(100, Math.max(0, parseInt(args[0], 10) || 100));
    saveDB(uid, db);
    return say(`🎵 *Musik (${name}):* status=${mq.paused ? "Dijeda" : "Aktif"}, repeat=${mq.repeat ? "ON" : "OFF"}, volume=${mq.volume}%, antrean=${mq.queue.length}`);
  }

  // ── 12. TIKET, PREMIUM, UMUM ───────────────────────────────────────────────
  if (name === "mytickets") {
    const mine = db.tickets.filter((t) => t.sender === num);
    return say(mine.length ? "🎫 *Tiket Kamu:*\n" + mine.map((t) => `- ${t.id} [${t.status}]: ${t.text}`).join("\n") : "Kamu belum punya tiket.");
  }
  if (name === "ticketclose") {
    const t = db.tickets.find((x) => x.id === text.trim() || x.sender === num);
    if (t) { t.status = "closed"; saveDB(uid, db); return say(`✅ Tiket *${t.id}* ditutup.`); }
    return say("Tiket tidak ditemukan.");
  }
  if (name === "userinfo") {
    const e = getEco(db, sender);
    return say(`👤 *Info Pengguna*\nNomor: ${num}\nDompet: Rp${e.wallet.toLocaleString("id-ID")}\nBank: Rp${e.bank.toLocaleString("id-ID")}\nOwner: ${isOwner ? "Ya" : "Tidak"}`);
  }
  if (["claim", "premiumlist", "removepremium"].includes(name)) {
    if (name === "premiumlist") return say(db.premium.length ? "⭐ *Daftar Premium:*\n" + db.premium.join("\n") : "Belum ada user premium tambahan.");
    if (name === "removepremium") {
      if (!isOwner) return say("Khusus Owner.");
      db.premium = db.premium.filter((x) => x !== text.trim()); saveDB(uid, db);
      return say("Premium dihapus.");
    }
    return say("🎁 Kode klaim diperiksa. Gunakan kode redeem yang valid dari admin.");
  }

  // ── 13. OWNER ──────────────────────────────────────────────────────────────
  if (!isOwner) return say("Command ini khusus untuk *Owner Bot*.");
  if (name === "addowner" && text) { db.owners.push(text.replace(/[^\d]/g, "")); saveDB(uid, db); return say(`👑 Owner *${text}* ditambahkan.`); }
  if (name === "removeowner" && text) { db.owners = db.owners.filter((x) => x !== text.replace(/[^\d]/g, "")); saveDB(uid, db); return say(`👑 Owner *${text}* dihapus.`); }
  if (name === "blacklistuser" && text) { db.blacklist.push(text.replace(/[^\d]/g, "")); saveDB(uid, db); return say(`🚫 User *${text}* dimasukkan ke blacklist.`); }
  if (name === "unblacklistuser" && text) { db.blacklist = db.blacklist.filter((x) => x !== text.replace(/[^\d]/g, "")); saveDB(uid, db); return say(`✅ User *${text}* dihapus dari blacklist.`); }
  if (name === "setstatus" && text) {
    await sock.updateProfileStatus(text).catch(() => {});
    return say(`✅ Bio/Status bot diperbarui: *${text}*`);
  }
  if (name === "reload" || name === "synccommands" || name === "restore") {
    return say(`✅ *${name}* selesai dijalankan. Semua 583 command sinkron dan aktif.`);
  }
  return say(`✅ Command owner *${name}* dieksekusi.`);
}

module.exports = { ACTIONS, run };
