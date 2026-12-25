const fs = require("fs");
const path = require("path");
const config = require("./config");

const DB_FILE = path.join(__dirname, "database.json");

function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
      if (!parsed.users) parsed.users = {};
      if (!parsed.groups) parsed.groups = {};
      if (!parsed.streaks) parsed.streaks = {};
      return parsed;
    }
  } catch (err) {
    console.error("[DB] Gagal membaca database.json:", err.message);
  }
  return { users: {}, groups: {}, streaks: {} };
}

function saveDB(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
  } catch (err) {
    console.error("[DB] Gagal menyimpan database.json:", err.message);
  }
}

function formatDateID(date) {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

function dayKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getTier(level) {
  if (level >= 300) return "Mythical Immortal";
  if (level >= 200) return "Mythical Glory";
  if (level >= 150) return "Mythical Honor";
  if (level >= 100) return "Mythic";
  if (level >= 70) return "Legend";
  if (level >= 50) return "Epic";
  if (level >= 35) return "Grandmaster";
  if (level >= 20) return "Master";
  if (level >= 10) return "Elite";
  return "Warrior";
}

function getMaxXp(level) {
  return 1000 + level * 500;
}

const db = loadDB();

function getUser(num, pushName) {
  const isDev = config.ownerNumbers.includes(num);
  if (!db.users[num]) {
    db.users[num] = {
      name: pushName || num,
      status: isDev ? "Developer" : "Free",
      limit: isDev ? "Unlimited" : 25,
      balance: isDev ? 150 : 50,
      level: 0,
      xp: 0,
      memberSince: formatDateID(new Date())
    };
    saveDB(db);
  } else {
    let changed = false;
    if (pushName && db.users[num].name !== pushName) {
      db.users[num].name = pushName;
      changed = true;
    }
    if (isDev && db.users[num].status !== "Developer") {
      db.users[num].status = "Developer";
      db.users[num].limit = "Unlimited";
      changed = true;
    }
    if (changed) saveDB(db);
  }
  return db.users[num];
}

// TikTok-style 2-way mutual streak antara user A dan user B
function pairKey(a, b) {
  return [a, b].sort().join("|");
}

function touchPairStreak(senderNum, targetNum) {
  if (!senderNum || !targetNum || senderNum === targetNum) return null;
  const key = pairKey(senderNum, targetNum);
  const today = dayKey(0);
  const yesterday = dayKey(-1);

  if (!db.streaks[key]) {
    db.streaks[key] = {
      users: [senderNum, targetNum].sort(),
      count: 0,
      best: 0,
      lastCompletedDate: "",
      todayDate: today,
      todaySenders: [senderNum]
    };
    saveDB(db);
    return db.streaks[key];
  }

  const s = db.streaks[key];
  // Reset jika hari baru
  if (s.todayDate !== today) {
    s.todayDate = today;
    s.todaySenders = [];
  }
  // Reset count jika bolong lebih dari 1 hari
  if (s.lastCompletedDate && s.lastCompletedDate !== today && s.lastCompletedDate !== yesterday) {
    s.count = 0;
  }
  if (!s.todaySenders.includes(senderNum)) {
    s.todaySenders.push(senderNum);
    // Jika KEDUA pihak sudah saling kirim pesan hari ini -> streak menyala!
    if (s.todaySenders.length >= 2 && s.lastCompletedDate !== today) {
      s.count = (s.lastCompletedDate === yesterday ? s.count : 0) + 1;
      if (s.count > (s.best || 0)) s.best = s.count;
      s.lastCompletedDate = today;
    }
    saveDB(db);
  }
  return s;
}

function getUserStreaks(num) {
  const today = dayKey(0);
  const yesterday = dayKey(-1);
  const list = [];
  for (const [key, s] of Object.entries(db.streaks || {})) {
    if (!s.users || !s.users.includes(num)) continue;
    const partner = s.users.find((u) => u !== num);
    const activeCount = (s.lastCompletedDate === today || s.lastCompletedDate === yesterday) ? s.count : 0;
    const doneToday = s.lastCompletedDate === today;
    const waiting = !doneToday && s.todayDate === today && s.todaySenders.length === 1;
    if (activeCount > 0 || waiting) {
      list.push({
        partner,
        count: activeCount,
        best: s.best || activeCount,
        doneToday,
        waiting,
        waitingFor: waiting ? s.users.find((u) => !s.todaySenders.includes(u)) : null
      });
    }
  }
  return list.sort((a, b) => b.count - a.count);
}

// TikTok-style Group Streak (minimal 2 anggota berbeda chat di hari yang sama)
function touchGroupStreak(jid, senderNum) {
  if (!jid.endsWith("@g.us")) return null;
  const today = dayKey(0);
  const yesterday = dayKey(-1);

  if (!db.groups[jid]) {
    db.groups[jid] = {
      count: 0,
      best: 0,
      lastCompletedDate: "",
      todayDate: today,
      todayMembers: senderNum ? [senderNum] : []
    };
    saveDB(db);
    return db.groups[jid];
  }

  const g = db.groups[jid];
  if (g.todayDate !== today) {
    g.todayDate = today;
    g.todayMembers = [];
  }
  if (g.lastCompletedDate && g.lastCompletedDate !== today && g.lastCompletedDate !== yesterday) {
    g.count = 0;
  }
  if (senderNum && !g.todayMembers.includes(senderNum)) {
    g.todayMembers.push(senderNum);
    if (g.todayMembers.length >= 2 && g.lastCompletedDate !== today) {
      g.count = (g.lastCompletedDate === yesterday ? g.count : 0) + 1;
      if (g.count > (g.best || 0)) g.best = g.count;
      g.lastCompletedDate = today;
    }
    saveDB(db);
  }
  return g;
}

function addXp(num, xpAmount = 10, balanceAmount = 5) {
  const u = db.users[num];
  if (!u) return;
  u.xp += xpAmount;
  u.balance += balanceAmount;
  while (u.xp >= getMaxXp(u.level)) {
    u.xp -= getMaxXp(u.level);
    u.level += 1;
    u.balance += 50;
  }
  saveDB(db);
}

module.exports = {
  getUser,
  touchPairStreak,
  getUserStreaks,
  touchGroupStreak,
  addXp,
  getTier,
  getMaxXp,
  saveDB,
  db,
  dayKey
};
