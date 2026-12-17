// Pemantauan untuk developer: log server, metrik HTTP, statistik command, daftar sewa, dan diagnostik.
// Modul ini dimuat paling awal di server.js supaya console.log/warn/error sejak start ikut tercatat.
const fs = require("fs");
const os = require("os");
const path = require("path");
const util = require("util");
const { spawnSync } = require("child_process");

// ---------- Log server (ring buffer 500 baris) ----------
const LOGS = [];
let seq = 0;
const SIGNAL_NOISE_RE = /Session error:Error: Bad MAC|Closing open session in favor of incoming prekey bundle|Closing stale open session|Decrypted message with closed session|Failed to decrypt message with any known session/i;
function record(level, msg, src = "server") {
  const s = String(msg);
  if (SIGNAL_NOISE_RE.test(s)) return;
  LOGS.push({ id: ++seq, t: Date.now(), level, src, msg: s.slice(0, 2000) });
  if (LOGS.length > 500) LOGS.shift();
}
const fmtArg = (a) => (typeof a === "string" ? a : a instanceof Error ? a.stack || a.message : util.inspect(a, { depth: 2, breakLength: Infinity }));
for (const [method, level] of [["log", "info"], ["info", "info"], ["warn", "warn"], ["error", "err"]]) {
  const orig = console[method].bind(console);
  console[method] = (...args) => {
    const line = args.map(fmtArg).join(" ");
    if (SIGNAL_NOISE_RE.test(line)) return;
    try { record(level, line); } catch (_) {}
    orig(...args);
  };
}
// Hanya mencatat; tidak mengubah perilaku crash bawaan Node.
process.on("uncaughtExceptionMonitor", (err) => record("err", `uncaughtException: ${err && err.stack || err}`));

function logs({ level, q, limit, after, src } = {}) {
  const order = { info: 0, warn: 1, err: 2 };
  const min = order[level] ?? 0;
  const needle = String(q || "").toLowerCase();
  let rows = LOGS.filter((r) => order[r.level] >= min && (!src || r.src === src) && (!needle || r.msg.toLowerCase().includes(needle)) && (!after || r.id > Number(after)));
  rows = rows.slice(-Math.min(500, Math.max(1, parseInt(limit, 10) || 200)));
  const count = (l) => LOGS.filter((r) => r.level === l).length;
  return { entries: rows, last: seq, size: LOGS.length, counts: { info: count("info"), warn: count("warn"), err: count("err") } };
}
const clearLogs = () => { LOGS.length = 0; };

// ---------- Metrik HTTP (hanya /api/*) ----------
const H = { since: Date.now(), total: 0, s2: 0, s3: 0, s4: 0, s5: 0, lat: [], slow: [], errs: [], routes: new Map() };
function httpMiddleware(req, res, next) {
  if (!req.path.startsWith("/api/") || req.path.endsWith("/events") || req.path.startsWith("/api/admin/serverlog")) return next();
  const t0 = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const st = res.statusCode;
    H.total++;
    H["s" + Math.floor(st / 100)] = (H["s" + Math.floor(st / 100)] || 0) + 1;
    H.lat.push(ms);
    if (H.lat.length > 500) H.lat.shift();
    const route = `${req.method} ${req.route ? (req.baseUrl || "") + req.route.path : req.path.replace(/[0-9a-f-]{12,}|\d{6,}/gi, ":id")}`;
    const r = H.routes.get(route) || { count: 0, ms: 0, max: 0, errors: 0 };
    r.count++; r.ms += ms; r.max = Math.max(r.max, ms); if (st >= 500) r.errors++;
    if (H.routes.size < 200 || H.routes.has(route)) H.routes.set(route, r);
    const row = { t: Date.now(), route, status: st, ms: Math.round(ms) };
    if (ms > 1000) { H.slow.push(row); if (H.slow.length > 30) H.slow.shift(); }
    if (st >= 500) { H.errs.push(row); if (H.errs.length > 30) H.errs.shift(); }
  });
  next();
}
function httpStats() {
  const sorted = [...H.lat].sort((a, b) => a - b);
  const pct = (p) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]) : 0);
  const routes = [...H.routes.entries()].map(([route, r]) => ({ route, count: r.count, avg: Math.round(r.ms / r.count), max: Math.round(r.max), errors: r.errors }))
    .sort((a, b) => b.count - a.count).slice(0, 15);
  return {
    since: H.since, total: H.total, s2: H.s2, s3: H.s3, s4: H.s4, s5: H.s5,
    avg: sorted.length ? Math.round(sorted.reduce((n, v) => n + v, 0) / sorted.length) : 0, p95: pct(0.95), p99: pct(0.99),
    routes, slow: [...H.slow].reverse(), errs: [...H.errs].reverse(),
  };
}

// ---------- Statistik command (gabungan semua bot) ----------
const cache = new Map();
const cached = (key, ttl, fn) => {
  const c = cache.get(key);
  if (c && Date.now() - c.at < ttl) return c.v;
  const v = fn();
  cache.set(key, { at: Date.now(), v });
  return v;
};
const wib = (t) => new Date(t + 7 * 3600e3);

function commandStats(days) {
  const d = Math.min(90, Math.max(1, parseInt(days, 10) || 7));
  return cached(`cmd${d}`, 30000, () => {
    const auth = require("./auth"), U = require("./userdata");
    const per = new Map(), cat = new Map(), day = new Map(), hours = Array(24).fill(0), people = new Map(), bots = new Map();
    const uniq = new Set();
    let total = 0, group = 0;
    for (const u of auth.listUsers()) {
      for (const r of U.readStats(u.id, d)) {
        total++;
        if (r.group) group++;
        uniq.add(r.user);
        const p = per.get(r.cmd) || { count: 0, users: new Set() };
        p.count++; p.users.add(r.user); per.set(r.cmd, p);
        cat.set(r.cat || "-", (cat.get(r.cat || "-") || 0) + 1);
        const w = wib(r.t);
        const key = w.toISOString().slice(0, 10);
        day.set(key, (day.get(key) || 0) + 1);
        hours[w.getUTCHours()]++;
        people.set(r.user, (people.get(r.user) || 0) + 1);
        bots.set(u.email, (bots.get(u.email) || 0) + 1);
      }
    }
    const daily = [];
    for (let i = d - 1; i >= 0; i--) {
      const key = wib(Date.now() - i * 86400e3).toISOString().slice(0, 10);
      daily.push({ d: key, count: day.get(key) || 0 });
    }
    const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    return {
      days: d, total, uniqueUsers: uniq.size, groupPct: total ? Math.round((group / total) * 100) : 0,
      topCmds: [...per.entries()].map(([cmd, v]) => ({ cmd, count: v.count, users: v.users.size })).sort((a, b) => b.count - a.count).slice(0, 20),
      cats: top(cat, 20).map(([cat, count]) => ({ cat, count })),
      daily, hours,
      topUsers: top(people, 10).map(([phone, count]) => ({ phone, count })),
      topBots: top(bots, 10).map(([bot, count]) => ({ bot, count })),
    };
  });
}

// ---------- Sewa grup semua bot ----------
function sewaAll() {
  const auth = require("./auth"), sewa = require("./sewa");
  const rows = [];
  for (const u of auth.listUsers()) {
    for (const [jid, s] of Object.entries(sewa.list(u.id))) {
      const left = s.until - Date.now();
      rows.push({ bot: u.email, jid, until: s.until, left, status: left <= 0 ? "habis" : left <= 86400e3 ? "segera" : "aktif" });
    }
  }
  rows.sort((a, b) => a.until - b.until);
  const n = (st) => rows.filter((r) => r.status === st).length;
  return { total: rows.length, aktif: n("aktif"), segera: n("segera"), habis: n("habis"), rows: rows.slice(0, 300) };
}

// ---------- Diagnostik ----------
function dirSize(dir) {
  let n = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
    }
  } catch (_) {}
  return n;
}
function pkgVersion(name) {
  try {
    let dir = path.dirname(require.resolve(name));
    while (dir !== path.dirname(dir)) {
      try { const j = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")); if (j.name === name) return j.version; } catch (_) {}
      dir = path.dirname(dir);
    }
    return "terpasang";
  } catch (_) { return null; }
}

function diagnostics() {
  return cached("diag", 30000, () => {
    const { DATA_DIR, BACKUP_DIR, SESSIONS_DIR } = require("./config");
    const auth = require("./auth"), U = require("./userdata");
    const deps = ["@whiskeysockets/baileys", "express", "sharp", "multer", "pino", "qrcode"].map((n) => ({ name: n, version: pkgVersion(n) }));
    const ff = spawnSync("ffmpeg", ["-version"], { timeout: 3000, encoding: "utf8" });
    const ffmpeg = ff.status === 0 ? String(ff.stdout).split("\n")[0].slice(0, 60) : null;

    let writable = false;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const f = path.join(DATA_DIR, `.write-test-${process.pid}`);
      fs.writeFileSync(f, "ok"); fs.unlinkSync(f); writable = true;
    } catch (_) {}
    let disk = null;
    try { const s = fs.statfsSync(DATA_DIR); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch (_) {}
    let lastBackup = null;
    try {
      const names = fs.readdirSync(BACKUP_DIR).sort();
      if (names.length) lastBackup = { name: names[names.length - 1], t: fs.statSync(path.join(BACKUP_DIR, names[names.length - 1])).mtimeMs, count: names.length };
    } catch (_) {}

    const storage = auth.listUsers().map((u) => ({
      bot: u.email, data: dirSize(U.dirOf(u.id)), session: dirSize(path.join(SESSIONS_DIR, u.id)),
    })).map((r) => ({ ...r, total: r.data + r.session })).sort((a, b) => b.total - a.total).slice(0, 10);

    const major = Number(process.versions.node.split(".")[0]);
    const checks = [
      { name: "Node.js ≥ 20", ok: major >= 20, detail: process.version },
      { name: "Folder data bisa ditulis", ok: writable, detail: DATA_DIR },
      { name: "ffmpeg (stiker video/animasi)", ok: !!ffmpeg, detail: ffmpeg || "tidak ditemukan" },
      { name: "sharp (gambar/stiker)", ok: !!deps.find((d) => d.name === "sharp").version, detail: deps.find((d) => d.name === "sharp").version || "tidak terpasang" },
      { name: "Ruang disk ≥ 10%", ok: !disk || disk.free / disk.total >= 0.1, detail: disk ? `${Math.round((disk.free / disk.total) * 100)}% kosong` : "tidak terbaca" },
      { name: "Cadangan ≤ 48 jam", ok: !!lastBackup && Date.now() - lastBackup.t <= 48 * 3600e3, detail: lastBackup ? new Date(lastBackup.t).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "belum ada cadangan" },
      { name: "Cookie aman (HTTPS)", ok: process.env.COOKIE_SECURE === "1", detail: process.env.COOKIE_SECURE === "1" ? "COOKIE_SECURE=1" : "COOKIE_SECURE belum diisi (abaikan bila tanpa HTTPS)" },
    ];
    const env = ["PORT", "NODE_ENV", "COOKIE_SECURE", "TRUST_PROXY", "BACKUP_HOURS", "DATA_DIR", "BACKUP_DIR"].map((k) => ({ k, v: process.env[k] || "(bawaan)" }));
    return {
      checks, deps, env, disk, storage, lastBackup,
      host: { name: os.hostname(), platform: `${os.type()} ${os.release()}`, arch: os.arch(), cpus: os.cpus().length, node: process.version, pid: process.pid },
    };
  });
}

module.exports = { record, logs, clearLogs, httpMiddleware, httpStats, commandStats, sewaAll, diagnostics };
