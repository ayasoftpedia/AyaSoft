// AyaSoft backend: login/register, lalu satu sesi bot WhatsApp (Baileys) per user.
// Jalankan: npm install && node server.js
const path = require("path");
const fs = require("fs");
const dev = require("./devmonitor"); // dimuat paling awal agar log sejak start tercatat
const express = require("express");
const QRCode = require("qrcode");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestWaWebVersion,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require("@whiskeysockets/baileys");
const multer = require("multer");
const auth = require("./auth");
const aiUsage = require("./ai-usage");
const aiCollab = require("./ai-collab");
setInterval(() => { try { aiCollab.runCleanupWorker(); } catch {} }, 6 * 60 * 60 * 1000);
const U = require("./userdata");
const E = require("./economy");
const { onMessages, onParticipants } = require("./handler");
let handleWabotMessage = null;
try {
  handleWabotMessage = require("./wabot/handler");
} catch (err) {
  console.error("[wabot] Gagal memuat ./wabot/handler:", err && err.stack ? err.stack : err);
}
const promotedetect = require("./promotedetect");
const antikudeta = require("./antikudeta");
const sewa = require("./sewa");
const groupextra = require("./groupextra");
const mod = require("./moderation");
const monitor = require("./monitor");
const insights = require("./insights");
const logicmonitor = require("./logicmonitor");
const maintenance = require("./maintenance");
const aichat = require("./aichat");
const devStore = require("./developer");
const { COUNTRIES, checkPhone } = require("./countries");

const PORT = process.env.PORT || process.env.SERVER_PORT || 3000;
const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const { SESSIONS_DIR: SESSIONS_ROOT, DATA_DIR } = require("./config");
const { backupNow } = require("./backup");
const logger = pino({ level: "silent" });

const app = express();
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1); // di belakang reverse proxy (HTTPS)
app.disable("x-powered-by");
const sec = require("./security");
app.use(sec.securityHeaders);
app.use("/api", sec.sameOriginWrites, sec.apiRateLimit());
app.use(dev.httpMiddleware);
// Webhook Terimanta butuh body mentah untuk verifikasi tanda tangan (harus sebelum express.json).
app.use("/api/pay/terimanta-webhook", express.raw({ type: "*/*", limit: "16kb" }));
app.use(express.json({ limit: "200kb" }));
app.use("/avatars", express.static(path.join(DATA_DIR, "avatars"), { maxAge: "7d" }));
// Sites: situs statis user di subdomain (host middleware harus sebelum express.static) + API /api/sites.
app.use(require("./sites")(app, { auth, DATA_DIR }));

// Label perangkat sederhana dari User-Agent, untuk daftar sesi.
function describeDevice(req) {
  const ua = String(req.headers["user-agent"] || "");
  const os = /android/i.test(ua) ? "Android" : /iphone|ipad/i.test(ua) ? "iOS" :
    /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "";
  const br = /edg\//i.test(ua) ? "Edge" : /chrome\//i.test(ua) ? "Chrome" : /firefox\//i.test(ua) ? "Firefox" :
    /safari\//i.test(ua) ? "Safari" : "";
  return [br, os].filter(Boolean).join(" di ") || "Perangkat tidak dikenal";
}

// ---------- Auth ----------
// Daftar negara untuk input nomor pairing (kode negara, digit nasional).
app.get("/api/countries", (_req, res) => res.json({ countries: COUNTRIES }));

// Status publik: dipakai halaman login untuk memberi tahu user (maintenance / server bermasalah).
app.get("/api/status", (_req, res) => {
  res.set("Cache-Control", "no-store");
  const m = maintenance.read();
  res.json({ ok: true, maintenance: { on: m.on, message: m.on ? m.message : "" } });
});

// REST API & Web publik: iPhone Quote Chat (iQC) berbasis 3scode/iqc-generator + Puppeteer
const iqcMaker = require("./iqc");
app.get(["/iqc", "/iqc/export", "/iqc/templates", "/iqc/about"], (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "iqc", "index.html"));
});
async function handleIqcRequest(req, res) {
  const text = String(req.query.text || req.query.message || "").trim();
  if (!text) {
    return res.status(400).json({
      ok: false,
      error: 'Parameter "text" atau "message" wajib diisi. Contoh: /api/iqc?text=Halo+dunia&name=Aya&time=19:45&battery=85&carrier=Telkomsel',
    });
  }
  try {
    const buf = await iqcMaker.renderIqc({
      text,
      name: req.query.name || req.query.sender,
      time: req.query.time,
      battery: req.query.battery,
      carrier: req.query.carrier,
      type: req.query.type,
      layout: req.query.layout,
    });
    res.set("Content-Type", "image/png");
    res.set("Cache-Control", "public, max-age=300");
    return res.send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Gagal merender gambar iQC" });
  }
}
app.get("/api/iqc", handleIqcRequest);
app.get("/api/maker/iqc", handleIqcRequest);

// REST API publik: Quoted Chat (QC) generator lokal (PNG/WebP transparan)
const qcMaker = require("./qc");
async function handleQcRequest(req, res) {
  const text = String(req.query.text || req.query.message || "").trim();
  if (!text) {
    return res.status(400).json({
      ok: false,
      error: 'Parameter "text" atau "message" wajib diisi. Contoh: /api/qc?text=Halo+dunia&name=Aya&color=dark',
    });
  }
  try {
    const format = String(req.query.format || "png").toLowerCase() === "webp" ? "webp" : "png";
    const buf = await qcMaker.renderQc({
      text,
      name: req.query.name || req.query.sender,
      number: req.query.number || req.query.phone,
      avatar: req.query.avatar || req.query.pp,
      color: req.query.color || req.query.bg,
      nameColor: req.query.nameColor,
      time: req.query.time,
      format,
    });
    res.set("Content-Type", format === "webp" ? "image/webp" : "image/png");
    res.set("Cache-Control", "public, max-age=300");
    return res.send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Gagal merender gambar QC" });
  }
}
app.get("/api/qc", handleQcRequest);
app.get("/api/maker/qc", handleQcRequest);

// REST API publik: HD / Upscale gambar lokal (sharp Lanczos3 + sharpen)
const hdMaker = require("./hd");
async function handleHdRequest(req, res) {
  const url = String(req.query.url || "").trim();
  if (!url) {
    return res.status(400).json({
      ok: false,
      error: 'Parameter "url" wajib diisi. Contoh: /api/hd?url=https://example.com/foto.jpg&scale=2',
    });
  }
  try {
    const out = await hdMaker.renderHd({
      url,
      scale: req.query.scale,
      format: req.query.format || "jpeg",
    });
    res.set("Content-Type", out.contentType);
    res.set("X-HD-Engine", out.engine || "local-sharp");
    res.set("Cache-Control", "public, max-age=300");
    return res.send(out.buffer);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Gagal memproses gambar HD" });
  }
}
app.get(["/api/hd", "/api/upscale", "/api/maker/hd", "/api/maker/upscale"], handleHdRequest);

// REST API publik: Fake Free Fire Lobby / Profile Card lokal (sharp)
const fakeffMaker = require("./fakeff");
async function handleFakeFfRequest(req, res) {
  const name = String(req.query.name || req.query.text || "").trim();
  if (!name) {
    return res.status(400).json({
      ok: false,
      error: 'Parameter "name" atau "text" wajib diisi. Contoh: /api/fakeff?name=AYA%E2%80%A2PRO&guild=AYASOFT&level=76',
    });
  }
  try {
    const buf = await fakeffMaker.renderFakeFf({
      name,
      guild: req.query.guild,
      level: req.query.level,
      rank: req.query.rank,
      likes: req.query.likes,
      diamonds: req.query.diamonds,
      gold: req.query.gold,
      template: req.query.template,
    });
    res.set("Content-Type", "image/png");
    res.set("Cache-Control", "public, max-age=300");
    return res.send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Gagal merender FakeFF" });
  }
}
app.get(["/api/fakeff", "/api/maker/fakeff", "/api/fflobby"], handleFakeFfRequest);

app.post("/api/auth/register", (req, res) => {
  const m = maintenance.read();
  if (m.on) return res.status(503).json({ error: m.message, maintenance: true });
  const name = String(req.body?.name || "").trim();
  const email = String(req.body?.email || "").trim();
  const password = String(req.body?.password || "");
  const ref = String(req.body?.ref || "").trim();
  const err = auth.validateRegister({ name, email, password });
  if (err) return res.status(400).json({ error: err });
  const result = auth.createUser({ name, email, password, ref });
  if (result.error) return res.status(result.error.includes("referral") ? 400 : 409).json({ error: result.error });
  res.json({ ok: true });
});

app.post("/api/auth/login", (req, res) => {
  const email = String(req.body?.email || "").trim();
  const key = `${req.ip}|${email.toLowerCase()}`;
  if (auth.loginBlocked(key)) {
    return res.status(429).json({ error: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi." });
  }
  const user = auth.authenticate(email, String(req.body?.password || ""));
  if (!user) {
    auth.recordLoginFail(key);
    return res.status(401).json({ error: "Email atau kata sandi salah." });
  }
  // Saat maintenance, hanya admin yang boleh masuk (supaya bisa mematikannya lagi).
  const mt = maintenance.read();
  if (mt.on && user.role !== "admin") {
    return res.status(503).json({ error: mt.message, maintenance: true });
  }
  auth.clearLoginFails(key);
  const token = auth.createSession(user.id, { device: describeDevice(req), ip: req.ip });
  auth.setCookie(req, res, token, !!req.body?.remember);
  res.json({ ok: true, user: auth.publicUser(user) });
});

app.post("/api/auth/logout", (req, res) => {
  const token = auth.getToken(req);
  if (token) auth.deleteSession(token);
  auth.clearCookie(req, res);
  res.json({ ok: true });
});

// Login & logout khusus Panel Admin (sesi terpisah dari dashboard publik, tahan lama 90 hari sliding).
app.post("/api/admin/auth/login", (req, res) => {
  const email = String(req.body?.email || "").trim();
  const key = `admin|${req.ip}|${email.toLowerCase()}`;
  if (auth.loginBlocked(key)) {
    return res.status(429).json({ error: "Terlalu banyak percobaan login admin. Coba lagi beberapa menit lagi." });
  }
  const user = auth.authenticate(email, String(req.body?.password || ""));
  if (!user) {
    auth.recordLoginFail(key);
    return res.status(401).json({ error: "Email atau kata sandi salah." });
  }
  if (user.role !== "admin") {
    auth.recordLoginFail(key);
    return res.status(403).json({ error: "Akun ini tidak memiliki akses Administrator." });
  }
  auth.clearLoginFails(key);
  const token = auth.createSession(user.id, { scope: "admin", device: describeDevice(req) + " (Admin)", ip: req.ip });
  auth.setAdminCookie(req, res, token);
  res.json({ ok: true, user: auth.publicUser(user) });
});

app.post("/api/admin/auth/logout", (req, res) => {
  const token = auth.getAdminToken(req);
  if (token) auth.deleteSession(token);
  auth.clearAdminCookie(req, res);
  res.json({ ok: true });
});

app.get("/api/auth/me", auth.requireAuth, (req, res) => {
  const user = auth.findUserById(req.userId);
  if (!user) return res.status(401).json({ error: "Silakan login terlebih dahulu." });
  res.json({ user: auth.publicUser(user) });
});

// ---------- Google OAuth 2.0 (Masuk & Daftar) ----------
// Konfigurasi lewat env GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET, atau file ayasoft-data/google-oauth.json
// berisi {"clientId":"...","clientSecret":"...","redirectUri":""}.
function getGoogleOAuthConfig(req) {
  let clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  let clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || "").trim();
  let redirectUri = String(process.env.GOOGLE_REDIRECT_URI || "").trim();
  if (!clientId || !clientSecret) {
    try {
      const cfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "google-oauth.json"), "utf8"));
      if (!clientId && cfg.clientId) clientId = String(cfg.clientId).trim();
      if (!clientSecret && cfg.clientSecret) clientSecret = String(cfg.clientSecret).trim();
      if (!redirectUri && cfg.redirectUri) redirectUri = String(cfg.redirectUri).trim();
    } catch (_) {}
  }
  if (!redirectUri && req) redirectUri = `${req.protocol}://${req.get("host")}/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}
const googleStates = new Map(); // state -> { ref, createdAt }
setInterval(() => {
  const cut = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of googleStates) if (v.createdAt < cut) googleStates.delete(k);
}, 5 * 60 * 1000).unref();

app.get("/api/auth/google", (req, res) => {
  const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig(req);
  if (!clientId || !clientSecret) return res.redirect("/login?err=google_unconfigured");
  const ref = String(req.query.ref || "").trim().toUpperCase().slice(0, 24);
  const state = require("crypto").randomBytes(24).toString("hex");
  googleStates.set(state, { ref, createdAt: Date.now() });
  const xfProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  const secure = process.env.COOKIE_SECURE === "1" || !!req.secure || xfProto === "https" ? "; Secure" : "";
  res.append("Set-Cookie", `aya_gstate=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.get("/api/auth/google/callback", async (req, res) => {
  const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig(req);
  if (!clientId || !clientSecret) return res.redirect("/login?err=google_unconfigured");
  if (req.query.error) return res.redirect("/login?err=google_cancelled");
  const code = String(req.query.code || "");
  const state = String(req.query.state || "");
  const rawCookie = String(req.headers.cookie || "");
  const m = rawCookie.match(/(?:^|;\s*)aya_gstate=([^;]+)/);
  const cookieState = m ? m[1] : "";
  const st = state && (!cookieState || state === cookieState) ? googleStates.get(state) : null;
  googleStates.delete(state);
  const xfProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  const secure = process.env.COOKIE_SECURE === "1" || !!req.secure || xfProto === "https" ? "; Secure" : "";
  res.append("Set-Cookie", `aya_gstate=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  if (!code || !st) return res.redirect("/login?err=google_state");

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) throw new Error(tokenData.error_description || "Token gagal");

    const profRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10000),
    });
    const prof = await profRes.json().catch(() => ({}));
    if (!profRes.ok || !prof.email) throw new Error("Profil Google tidak valid");

    const mt = maintenance.read();
    const resUser = auth.findOrCreateGoogleUser({ email: prof.email, name: prof.name, googleId: prof.sub, ref: st.ref });
    if (resUser.error || !resUser.user) return res.redirect("/login?err=google_failed");
    if (mt.on && resUser.user.role !== "admin") return res.redirect("/login?err=maintenance");

    const sidToken = auth.createSession(resUser.user.id, { device: describeDevice(req), ip: req.ip });
    auth.setCookie(req, res, sidToken, true);
    res.redirect("/dashboard");
  } catch (err) {
    console.error("[google-oauth] gagal:", err.message);
    res.redirect("/login?err=google_failed");
  }
});

// URL bersih: /login dibuka sebagai login.html. Alamat lama /login.html dialihkan (301) ke /login.
const CLEAN_PAGE = /^\/([a-z0-9-]+)$/i;
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const qs = req.url.slice(req.path.length);
  const old = req.path.match(/^\/([a-z0-9-]+)\.html$/i);
  if (old) return res.redirect(301, `/${old[1]}${qs}`);
  const clean = req.path.match(CLEAN_PAGE);
  if (clean && fs.existsSync(path.join(PUBLIC_DIR, `${clean[1]}.html`))) req.url = `/${clean[1]}.html${qs}`;
  next();
});

// Semua halaman aplikasi hanya boleh dibuka jika sudah login (login & register tetap publik).
const PROTECTED_PAGES = /^\/(dashboard|config|config-telegram|config-discord|mess|command|command-telegram|command-discord|menu|menu-telegram|menu-discord|statistik|setting|script|ai|galeri|galeri-kode|platform|telegram|discord|sites|ticket|affiliate)\.html$/;
app.use((req, res, next) => {
  // Halaman admin hanya untuk sesi admin khusus (terpisah dari login dashboard publik).
  if (req.path === "/admin.html" || req.path === "/admin-baru.html") {
    if (auth.isAdminRequest(req)) return next();
    if (auth.userIdFromRequest(req)) return res.status(403).sendFile(path.join(PUBLIC_DIR, "403.html"));
    return res.redirect("/admin-login");
  }
  if (req.path === "/admin-login.html") {
    if (auth.isAdminRequest(req)) return res.redirect("/admin");
    return next();
  }
  if (PROTECTED_PAGES.test(req.path) && !auth.userIdFromRequest(req)) return res.redirect("/login");
  next();
});

// Halaman utama: tampilkan splash screen terlebih dahulu.
 // Splash screen akan memeriksa sesi lalu meneruskan pengguna ke dashboard atau login.
app.get("/", (req, res, next) => (auth.userIdFromRequest(req) ? res.sendFile(path.join(PUBLIC_DIR, "splash.html")) : (req.url = "/landing.html", sendPublicPage(req, res, next))));

// SEO: robots.txt dan sitemap.xml. Alamat publik bisa diatur lewat PUBLIC_URL.
const PUBLIC_URL = (process.env.PUBLIC_URL || "https://ayasoft.my.id").replace(/\/$/, "");
app.get("/robots.txt", (_req, res) => {
  const hidden = ["/api/", "/admin", "/admin-baru", "/dashboard", "/config", "/config-telegram", "/config-discord", "/mess", "/command", "/command-telegram", "/command-discord", "/menu", "/menu-telegram", "/menu-discord", "/statistik", "/setting", "/script", "/galeri", "/galeri-kode", "/platform", "/telegram", "/discord", "/sites", "/ticket", "/affiliate", "/profile", "/splash"];
  res.type("text/plain").send(`User-agent: *\nAllow: /\n${hidden.map((h) => `Disallow: ${h}`).join("\n")}\n\nSitemap: ${PUBLIC_URL}/sitemap.xml\n`);
});
// Sitemap hanya berisi URL bersih (tanpa .html) yang benar-benar menjawab 200, bukan redirect.
const PUBLIC_PAGES = { "/": "landing", "/pricing": "pricing", "/faq": "faq", "/changelog": "changelog", "/dokumentasi": "dokumentasi", "/developer": "developer", "/bot-publik": "bot-publik", "/bot-resmi": "bot-resmi", "/login": "login", "/register": "register" };
app.get("/sitemap.xml", (_req, res) => {
  const body = Object.keys(PUBLIC_PAGES).map((u) => {
    let lm = new Date();
    try { lm = fs.statSync(path.join(PUBLIC_DIR, `${PUBLIC_PAGES[u]}.html`)).mtime; } catch {}
    return `  <url><loc>${PUBLIC_URL}${u === "/" ? "/" : u}</loc><lastmod>${lm.toISOString().slice(0, 10)}</lastmod></url>`;
  }).join("\n");
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
});

// Jangan sajikan data/kode server lewat static (token, user, backup, dll).
const BLOCKED =/^\/(backend|ayasoft-data|ayasoft-backups|deploy|node_modules|\.git)(\/|$)|\/\.|\.(json|txt|md|sh|zip|log|env|lock|conf|db|sqlite)$|^\/(cloudflared|index\.js|ecosystem\.config\.js)$/i;
app.use((req, res, next) => {
  let p = req.path;
  try { p = decodeURIComponent(p); } catch { return res.status(400).end(); }
  if (BLOCKED.test(p.replace(/\\/g, "/"))) return res.status(404).end();
  next();
});
// Halaman publik: isi meta Open Graph dengan domain yang sedang dibuka (preview link WhatsApp)
// dan sisipkan <link rel="canonical"> ke alamat resmi (PUBLIC_URL) supaya Google tidak menganggapnya duplikat.
function sendPublicPage(req, res, next) {
  const slug = path.basename(req.path, ".html");
  const origin = `${req.protocol}://${req.get("host")}`;
  fs.readFile(path.join(PUBLIC_DIR, `${slug}.html`), "utf8", (err, html) => {
    if (err) return next();
    const canon = `${PUBLIC_URL}${slug === "landing" ? "/" : "/" + slug}`;
    html = html.replace(/__SITE_ORIGIN__/g, origin);
    if (!/rel="canonical"/.test(html)) html = html.replace("</head>", `<link rel="canonical" href="${canon}" />\n</head>`);
    res.type("html").send(html);
  });
}
app.get(["/login.html", "/landing.html", "/pricing.html", "/faq.html", "/changelog.html", "/dokumentasi.html", "/dokumentasi", "/register.html", "/privacy.html", "/terms.html", "/privacy", "/terms"], sendPublicPage);
app.get("/docs", (_req, res) => res.redirect(301, "/dokumentasi"));
app.get(["/ai-script", "/ai-script.html"], (_req, res) => res.redirect(301, "/ai"));

const GLOBAL_MSG_STATS_FILE = path.join(DATA_DIR, "global-msg-stats.json");
let __ayaStatsDirty = false;
try {
  if (fs.existsSync(GLOBAL_MSG_STATS_FILE)) {
    const _gs = JSON.parse(fs.readFileSync(GLOBAL_MSG_STATS_FILE, "utf8"));
    global.__ayaMsgIn = Number(_gs.messagesIn || 0);
    global.__ayaMsgOut = Number(_gs.messagesOut || 0);
  }
} catch {}
setInterval(() => {
  if (!__ayaStatsDirty) return;
  __ayaStatsDirty = false;
  try {
    fs.writeFileSync(GLOBAL_MSG_STATS_FILE, JSON.stringify({ messagesIn: Number(global.__ayaMsgIn || 0), messagesOut: Number(global.__ayaMsgOut || 0) }));
  } catch {}
}, 30000);

app.post("/api/public/ai-chat", async (req, res) => {
  try {
    const body = req.body || {};
    let apiKey = process.env.GROQ_API_KEY || "";
    if (!apiKey) {
      try {
        const gcfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "groq-config.json"), "utf8"));
        if (gcfg && gcfg.apiKey) apiKey = String(gcfg.apiKey).trim();
      } catch {}
    }
    if (!apiKey) return res.status(503).json({ ok: false, error: "API Key AI belum dikonfigurasi." });
    const incoming = Array.isArray(body.messages)
      ? body.messages
      : (body.message ? [{ role: "user", content: String(body.message) }] : []);
    const clean = incoming
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && String(m.content || "").trim())
      .slice(-20)
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    if (!clean.length) return res.status(400).json({ ok: false, error: "Pesan tidak boleh kosong." });

    const sys = body.mode === "code"
      ? {
          role: "system",
          content: "Kamu adalah Velza, asisten AI serba bisa dari AYASOFT (setara dengan Antigravity, Claude, Gemini, dan GPT). Kamu bebas menjawab APA PUN dalam Bahasa Indonesia yang jelas, rapi, dan natural: pertanyaan umum, coding berbagai bahasa (JS, Python, HTML/CSS, Node, dll), debugging, ide kreatif, penulisan, analisis, dan otomasi — tidak terbatas pada AyaSoft. Jika pengguna meminta membuat fitur/script bot WhatsApp DAN menyebut atau meminta memakai referensi API Custom Script AyaSoft, gunakan API bot.* v1.8.0 (bot.msg, bot.reply, bot.send, bot.react, bot.sendHtml, bot.editMsg, bot.deleteMsg, bot.sleep, bot.createSticker, bot.convertSticker, bot.profilePic, bot.MessageBuilder/bot.MB, bot.http.get/post & fetch, bot.store, bot.secret, bot.session, bot.user, bot.users.get, bot.group/warn, bot.groups.fromLink/join, bot.html, bot.owner, bot.config, bot.mess, bot.handled) tanpa require/import/fs/process/setTimeout/setInterval. Jika pengguna tidak meminta referensi tertentu, bebas berkreasi dengan ide dan solusi terbaikmu sendiri."
        }
      : {
          role: "system",
          content: "Kamu adalah Asisten Bantuan resmi AyaSoft (platform hosting bot WhatsApp, Telegram, dan Discord tanpa coding). Jawab singkat, jelas, ramah, dan langsung ke inti dalam Bahasa Indonesia. Info penting AyaSoft: tersedia Trial gratis 10 hari di tiap platform; paket berbayar Nitro 15 hari & 30 hari terpisah per platform (harga terbaru tampil di halaman /pricing, bayar via QRIS); koneksi WhatsApp pakai Scan QR/Pairing Code di dashboard; Telegram pakai token @BotFather; Discord pakai token dari Discord Developer Portal; tersedia 800+ fitur/command (AI, downloader, game, proteksi grup, stiker, store, analitik) yang online 24 jam tanpa menyalakan HP/PC. Jika pertanyaan di luar AyaSoft atau butuh tindakan admin langsung, arahkan pengguna ke halaman /faq, /dokumentasi, atau /pricing."
        };

    const effortCfg = {
      Low: { maxTokens: 1024, temp: 0.4, note: "" },
      Medium: { maxTokens: 1536, temp: 0.5, note: " Berikan jawaban yang terstruktur dan jelas." },
      High: { maxTokens: 2048, temp: 0.55, note: " Berpikir lebih mendalam, sertakan penjelasan langkah demi langkah dan edge case penting." },
      "Extra High": { maxTokens: 3072, temp: 0.6, note: " Berpikir sangat mendalam dan menyeluruh, berikan solusi paling optimal beserta alasan teknisnya." },
    };
    const ef = effortCfg[body.effort] || effortCfg.Low;
    if (body.mode === "code" && ef.note) sys.content += ef.note;

    const callGroq = (model) => fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ model, messages: [sys, ...clean], temperature: body.mode === "code" ? ef.temp : 0.5, max_tokens: body.mode === "code" ? ef.maxTokens : 450 }),
    });

    const openrouterModels = new Set([
      "openrouter/free",
      "google/gemma-4-31b-it:free",
      "google/gemma-4-26b-a4b-it:free",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "nvidia/nemotron-3.5-super-vl:free",
      "nvidia/nemotron-3.5-lightning:free",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    ]);
    let orKey = process.env.OPENROUTER_API_KEY || "";
    if (!orKey) {
      try {
        const ocfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "openrouter-config.json"), "utf8"));
        if (ocfg && ocfg.apiKey) orKey = String(ocfg.apiKey).trim();
      } catch {}
    }
    const callOpenRouter = (model) => fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${orKey}`,
        "HTTP-Referer": "https://ayasoft.my.id",
        "X-Title": "AYASOFT AI",
      },
      signal: AbortSignal.timeout(35000),
      body: JSON.stringify({ model, messages: [sys, ...clean], temperature: body.mode === "code" ? ef.temp : 0.5, max_tokens: body.mode === "code" ? ef.maxTokens : 450 }),
    });

    if (openrouterModels.has(body.model) && orKey) {
      let r = await callOpenRouter(body.model);
      if (!r.ok && body.model !== "openrouter/free") r = await callOpenRouter("openrouter/free");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(502).json({ ok: false, error: d?.error?.message || "OpenRouter sedang sibuk, coba lagi sebentar." });
      const reply = d?.choices?.[0]?.message?.content?.trim();
      if (!reply) return res.status(502).json({ ok: false, error: "Tidak ada balasan dari AI." });
      return res.json({ ok: true, reply });
    }

    const allowedModels = new Set(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
    const preferred = allowedModels.has(body.model) ? body.model : (body.mode === "code" ? "qwen/qwen3.8-27b" : "openai/gpt-oss-120b");
    let r = await callGroq(preferred);
    if (!r.ok) r = await callGroq("openai/gpt-oss-20b");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ ok: false, error: d?.error?.message || "AI sedang sibuk, coba lagi sebentar." });
    const reply = d?.choices?.[0]?.message?.content?.trim();
    if (!reply) return res.status(502).json({ ok: false, error: "Tidak ada balasan dari AI." });
    res.json({ ok: true, reply });
  } catch (err) {
    res.status(502).json({ ok: false, error: "Gagal menghubungi AI. Coba lagi sebentar." });
  }
});

app.get("/api/ai/usage", auth.requireAuth, (req, res) => {
  const user = auth.findUserById ? auth.findUserById(req.userId) : req.user;
  if (!user) return res.status(401).json({ ok: false, error: "Sesi tidak valid." });
  res.json(aiUsage.getUsageSummary(user));
});

app.post("/api/ai/chat", auth.requireAuth, async (req, res) => {
  try {
    const user = auth.findUserById ? auth.findUserById(req.userId) : req.user;
    if (!user) return res.status(401).json({ ok: false, error: "Sesi tidak valid." });
    const body = req.body || {};
    const requestId = body.requestId ? String(body.requestId).slice(0, 80) : "";
    const incoming = Array.isArray(body.messages)
      ? body.messages
      : (body.message ? [{ role: "user", content: String(body.message) }] : []);
    const clean = incoming
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && String(m.content || "").trim())
      .slice(-24)
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 12000) }));
    if (!clean.length) return res.status(400).json({ ok: false, error: "Pesan tidak boleh kosong." });

    const isPro = aiUsage.isUserPro(user);
    const modelId = String(body.model || "openai/gpt-oss-20b");
    const resv = await aiUsage.reserveCredits(user.id, isPro, modelId, requestId);
    if (!resv.ok) return res.status(resv.status || 403).json({ ok: false, error: resv.error });
    if (resv.idempotent && resv.cached && resv.cached.responsePayload) {
      return res.json(resv.cached.responsePayload);
    }

    const { txId, model } = resv;
    const effortMap = {
      Low: { maxTokens: Math.min(2048, model.maxOutputTokens || 4096), temp: 0.45 },
      Medium: { maxTokens: Math.min(3072, model.maxOutputTokens || 4096), temp: 0.5 },
      High: { maxTokens: Math.min(4096, model.maxOutputTokens || 4096), temp: 0.55 },
      "Extra High": { maxTokens: Math.min(4096, model.maxOutputTokens || 4096), temp: 0.6 },
    };
    const ef = effortMap[body.effort] || effortMap.High;

    const mem = aiCollab.getProjectMemory(user.id);
    const memNote = (mem && (mem.projectName || mem.goal || mem.techStack || mem.notes))
      ? `\n[Project Memory Pengguna: Project=${mem.projectName || "-"}; Tujuan=${mem.goal || "-"}; Stack=${mem.techStack || "-"}; Catatan=${mem.notes || "-"}]`
      : "";

    const sys = {
      role: "system",
      content: "Kamu adalah Velza, asisten AI profesional dari AYASOFT (setara Claude, ChatGPT, dan Google Antigravity). Jawab dalam bahasa yang digunakan pengguna secara natural, mendalam, akurat, dan terstruktur tanpa batasan panjang buatan. Untuk pertanyaan sederhana, jawab langsung dan jelas; untuk analisis teknis atau coding, jelaskan akar masalah, pertimbangkan edge case, dan berikan kode lengkap siap pakai. Jika pengguna meminta script bot WhatsApp dengan referensi API Custom Script AyaSoft, gunakan API bot.* v1.8.0 tanpa require/import/fs/process/setTimeout/setInterval. Jangan mengarang informasi yang tidak pasti." + memNote
    };

    let apiKey = "";
    if (model.provider === "openrouter") {
      apiKey = process.env.OPENROUTER_API_KEY || "";
      if (!apiKey) {
        try {
          const ocfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "openrouter-config.json"), "utf8"));
          if (ocfg && ocfg.apiKey) apiKey = String(ocfg.apiKey).trim();
        } catch {}
      }
    } else {
      apiKey = process.env.GROQ_API_KEY || "";
      if (!apiKey) {
        try {
          const gcfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "groq-config.json"), "utf8"));
          if (gcfg && gcfg.apiKey) apiKey = String(gcfg.apiKey).trim();
        } catch {}
      }
    }

    if (!apiKey) {
      await aiUsage.settleCredits(user.id, isPro, txId, { ok: false });
      return res.status(503).json({ ok: false, error: "API Key AI belum dikonfigurasi." });
    }

    const endpoint = model.provider === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : "https://api.groq.com/openai/v1/chat/completions";
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    };
    if (model.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://ayasoft.my.id";
      headers["X-Title"] = "AYASOFT AI";
    }

    let r;
    const startedAt = Date.now();
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
    const apiMessages = clean.map((m) => ({ role: m.role, content: m.content }));
    if (attachments.length && apiMessages.length) {
      const last = apiMessages[apiMessages.length - 1];
      const textFiles = attachments.filter((a) => a && a.text).map((a) => `\n[File: ${a.name}]\n${String(a.text).slice(0, 6000)}`).join("\n");
      const imgs = attachments.filter((a) => a && a.dataUrl && String(a.dataUrl).startsWith("data:image/"));
      const zips = attachments.filter((a) => a && a.base64 && /\.zip$/i.test(a.name || ""));
      if (zips.length) {
        const zlib = require("zlib");
        for (const z of zips) {
          try {
            const buf = Buffer.from(z.base64, "base64");
            const entries = [];
            let off = 0;
            while (off + 30 < buf.length && buf.readUInt32LE(off) === 0x04034b50 && entries.length < 30) {
              const comp = buf.readUInt16LE(off + 8);
              const cSize = buf.readUInt32LE(off + 18);
              const nLen = buf.readUInt16LE(off + 26);
              const eLen = buf.readUInt16LE(off + 28);
              const fname = buf.toString("utf8", off + 30, off + 30 + nLen);
              const dataStart = off + 30 + nLen + eLen;
              const rawSlice = buf.subarray(dataStart, dataStart + cSize);
              let preview = "";
              if (!fname.endsWith("/") && cSize > 0 && cSize < 50000 && /\.(js|ts|json|html|css|md|txt|py|env|yml|yaml)$/i.test(fname)) {
                try {
                  const dec = comp === 0 ? rawSlice : (comp === 8 ? zlib.inflateRawSync(rawSlice) : null);
                  if (dec) preview = dec.toString("utf8").slice(0, 1200);
                } catch {}
              }
              entries.push(preview ? `- ${fname}:\n${preview}` : `- ${fname}`);
              off = dataStart + cSize;
            }
            if (entries.length) last.content += `\n[Isi ZIP ${z.name}]:\n${entries.join("\n")}`;
          } catch {}
        }
      }
      if (textFiles) last.content += textFiles;
      if (imgs.length && model.provider === "openrouter") {
        last.content = [
          { type: "text", text: last.content },
          ...imgs.map((img) => ({ type: "image_url", image_url: { url: img.dataUrl } })),
        ];
      } else if (imgs.length) {
        let orVisKey = process.env.OPENROUTER_API_KEY || "";
        if (!orVisKey) {
          try {
            const ocfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "openrouter-config.json"), "utf8"));
            if (ocfg && ocfg.apiKey) orVisKey = String(ocfg.apiKey).trim();
          } catch {}
        }
        if (orVisKey) {
          try {
            const vr = await fetch("https://openrouter.ai/api/v1/chat/completions", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${orVisKey}`, "HTTP-Referer": "https://ayasoft.my.id", "X-Title": "AYASOFT AI" },
              signal: AbortSignal.timeout(25000),
              body: JSON.stringify({
                model: "google/gemma-4-31b-it:free",
                messages: [{ role: "user", content: [{ type: "text", text: "Deskripsikan isi gambar ini secara detail dan akurat dalam Bahasa Indonesia." }, ...imgs.map((img) => ({ type: "image_url", image_url: { url: img.dataUrl } }))] }],
                max_tokens: 800,
              }),
            });
            const vd = await vr.json().catch(() => ({}));
            const vdesc = vd && vd.choices && vd.choices[0] && vd.choices[0].message && vd.choices[0].message.content;
            if (vdesc) last.content += `\n[Hasil Analisis Gambar]:\n${vdesc}`;
          } catch {}
        }
      }
    }
    try {
      r = await fetch(endpoint, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model: model.id,
          messages: [sys, ...apiMessages],
          temperature: ef.temp,
          max_tokens: ef.maxTokens,
        }),
      });
    } catch (fetchErr) {
      await aiUsage.settleCredits(user.id, isPro, txId, { ok: false });
      return res.status(502).json({ ok: false, error: "Koneksi ke provider AI timeout. Kredit dikembalikan." });
    }

    const d = await r.json().catch(() => ({}));
    const choice = d && d.choices && d.choices[0];
    const reply = choice && choice.message && choice.message.content ? choice.message.content.trim() : "";
    if (!r.ok || !reply) {
      await aiUsage.settleCredits(user.id, isPro, txId, { ok: false });
      return res.status(502).json({ ok: false, error: (d && d.error && d.error.message) || "Provider AI sedang sibuk. Kredit dikembalikan." });
    }

    const rawUsage = d.usage || {};
    const hasActualUsage = Number.isFinite(Number(rawUsage.prompt_tokens)) && Number.isFinite(Number(rawUsage.completion_tokens));
    const inputTokens = hasActualUsage
      ? Number(rawUsage.prompt_tokens)
      : Math.ceil(clean.reduce((a, m) => a + m.content.length, sys.content.length) / 4);
    const outputTokens = hasActualUsage
      ? Number(rawUsage.completion_tokens)
      : Math.ceil(reply.length / 4);

    const durationMs = Date.now() - startedAt;
    const settled = await aiUsage.settleCredits(user.id, isPro, txId, {
      ok: true,
      requestedModelId: model.id,
      actualModelId: d.model || model.id,
      inputTokens,
      outputTokens,
      durationMs,
      estimated: !hasActualUsage,
      requestId,
      responsePayload: null,
    });

    const lastUserMsg = clean[clean.length - 1] ? clean[clean.length - 1].content : "";
    const savedChat = aiCollab.saveChatTurn(user.id, body.chatId || null, {
      userMessage: lastUserMsg,
      assistantMessage: reply,
      modelId: d.model || model.id,
      creditsUsed: settled.tx ? settled.tx.credits : 1,
      inputTokens,
      outputTokens,
      requestId,
    });

    const responsePayload = {
      ok: true,
      chatId: savedChat ? savedChat.id : (body.chatId || null),
      chatTitle: savedChat ? savedChat.title : null,
      reply,
      finishReason: choice.finish_reason || "stop",
      actualModel: d.model || model.id,
      estimated: !hasActualUsage,
      creditsUsed: settled.tx ? settled.tx.credits : 1,
      inputTokens,
      outputTokens,
      usage: aiUsage.getUsageSummary(user),
    };
    if (requestId) {
      // Update idempotency cache with final response
      await aiUsage.settleCredits(user.id, isPro, txId, { ok: true, requestId, responsePayload });
    }
    res.json(responsePayload);
  } catch (err) {
    res.status(500).json({ ok: false, error: "Terjadi kesalahan internal saat memproses AI." });
  }
});

function requireAiAdmin(req, res, next) {
  const user = auth.findUserById ? auth.findUserById(req.userId) : req.user;
  if (!user || user.role !== "admin") return res.status(403).json({ ok: false, error: "Akses admin diperlukan." });
  req.adminUser = user;
  next();
}

app.get("/api/admin/ai/config", auth.requireAuth, requireAiAdmin, (_req, res) => {
  res.json({ ok: true, config: aiUsage.getConfig(), audit: aiUsage.getAuditLogs().slice(0, 50) });
});

app.put("/api/admin/ai/config", auth.requireAuth, requireAiAdmin, (req, res) => {
  const body = req.body || {};
  const next = aiUsage.saveConfig(body);
  aiUsage.addAudit({ adminId: req.adminUser.id, action: "update_config", detail: Object.keys(body) });
  res.json({ ok: true, config: next });
});

app.get("/api/admin/ai/users", auth.requireAuth, requireAiAdmin, (_req, res) => {
  const state = aiUsage.getAllUsersState();
  const list = (auth.listUsers ? auth.listUsers() : []).map((u) => {
    const st = state[u.id] || null;
    return {
      id: u.id,
      name: u.name || u.email || u.id,
      email: u.email || "",
      plan: aiUsage.isUserPro(u) ? "PRO" : "FREE",
      weekly: st ? st.weekly : null,
      fiveHour: st ? st.fiveHour : null,
      totalInputTokens: st ? st.totalInputTokens || 0 : 0,
      totalOutputTokens: st ? st.totalOutputTokens || 0 : 0,
      transactions: st && Array.isArray(st.transactions) ? st.transactions.slice(0, 15) : [],
    };
  });
  res.json({ ok: true, users: list });
});

app.post("/api/admin/ai/users/:userId/adjust", auth.requireAuth, requireAiAdmin, (req, res) => {
  const { userId } = req.params;
  const body = req.body || {};
  const target = auth.findUserById ? auth.findUserById(userId) : null;
  if (!target) return res.status(404).json({ ok: false, error: "User tidak ditemukan." });
  const cfg = aiUsage.getConfig();
  const isPro = aiUsage.isUserPro(target);
  const all = aiUsage.getAllUsersState();
  const u = aiUsage.ensureUserState(userId, isPro, cfg);
  if (body.resetWeekly) {
    u.weekly = { remaining: isPro ? cfg.proWeeklyQuota : cfg.freeWeeklyQuota, used: 0, resetAt: Date.now() + cfg.weeklyResetMs };
  }
  if (body.reset5h && isPro) {
    u.fiveHour = { remaining: cfg.pro5hQuota, used: 0, resetAt: Date.now() + cfg.fiveHourMs };
  }
  const delta = Number(body.deltaCredits || 0);
  if (Number.isFinite(delta) && delta !== 0) {
    u.weekly.remaining = Math.max(0, u.weekly.remaining + delta);
    if (isPro) u.fiveHour.remaining = Math.max(0, u.fiveHour.remaining + delta);
  }
  all[userId] = u;
  aiUsage.saveAllUsersState(all);
  aiUsage.addAudit({ adminId: req.adminUser.id, action: "adjust_user", targetUserId: userId, detail: body });
  res.json({ ok: true, user: u });
});

// ===== AI PERSISTENT CHATS, MEMORY & STRICT APPROVAL GATE =====
app.get("/api/ai/chats", auth.requireAuth, (req, res) => {
  res.json({ ok: true, chats: aiCollab.listUserChats(req.userId, req.query.q || "") });
});

app.get("/api/ai/chats/:id", auth.requireAuth, (req, res) => {
  const c = aiCollab.getUserChat(req.userId, req.params.id, true);
  if (!c) return res.status(404).json({ ok: false, error: "Percakapan tidak ditemukan." });
  res.json({ ok: true, chat: c });
});

app.patch("/api/ai/chats/:id", auth.requireAuth, (req, res) => {
  const c = aiCollab.renameUserChat(req.userId, req.params.id, (req.body && req.body.title) || "");
  if (!c) return res.status(404).json({ ok: false, error: "Percakapan tidak ditemukan." });
  res.json({ ok: true, chat: c });
});

app.delete("/api/ai/chats/:id", auth.requireAuth, (req, res) => {
  const ok = aiCollab.deleteUserChat(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ ok: false, error: "Percakapan tidak ditemukan." });
  res.json({ ok: true });
});

app.delete("/api/ai/chats", auth.requireAuth, (req, res) => {
  const removed = aiCollab.clearUserChats(req.userId);
  res.json({ ok: true, removed });
});

app.get("/api/ai/memory", auth.requireAuth, (req, res) => {
  res.json({ ok: true, memory: aiCollab.getProjectMemory(req.userId) });
});

app.put("/api/ai/memory", auth.requireAuth, (req, res) => {
  const memory = aiCollab.saveProjectMemory(req.userId, req.body || {});
  res.json({ ok: true, memory });
});

app.post("/api/ai/approvals", auth.requireAuth, (req, res) => {
  const b = req.body || {};
  const r = aiCollab.createApprovalRequest(req.userId, b.chatId || null, b.toolName, b.args || {}, b.description || "");
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});

app.post("/api/ai/approvals/:id/approve", auth.requireAuth, (req, res) => {
  const r = aiCollab.executeApprovedAction(req.userId, req.params.id, req.body && req.body.args !== undefined ? req.body.args : null);
  if (!r.ok) return res.status(r.status || 400).json(r);
  res.json(r);
});

app.post("/api/ai/approvals/:id/reject", auth.requireAuth, (req, res) => {
  const r = aiCollab.rejectApprovalRequest(req.userId, req.params.id);
  if (!r.ok) return res.status(r.status || 400).json(r);
  res.json(r);
});

app.get("/api/public/stats", (_req, res) => {
  try {
    const users = auth.listUsers ? auth.listUsers() : [];
    let features = 818;
    try {
      const defs = JSON.parse(fs.readFileSync(path.join(__dirname, "defaults.json"), "utf8"));
      if (defs && Array.isArray(defs.commands) && defs.commands.length) features = defs.commands.length;
    } catch {}
    res.json({
      ok: true,
      users: Array.isArray(users) ? users.length : 0,
      messagesIn: Number(global.__ayaMsgIn || 0),
      messagesOut: Number(global.__ayaMsgOut || 0),
      features,
      uptimeSeconds: Math.floor(process.uptime()),
      rating: "4.9/5",
      uptimePercent: "99.9%",
      trialDays: auth.getTrialDays ? auth.getTrialDays() : 10,
    });
  } catch {
    res.json({ ok: true, users: 0, messagesIn: 0, messagesOut: 0, features: 818, uptimeSeconds: Math.floor(process.uptime()), rating: "4.9/5", uptimePercent: "99.9%" });
  }
});

// Media publik hasil bot.msg.upload(): nama acak, kedaluwarsa 1 jam (dibersihkan customscript.js).
app.get("/media/:file", (req, res) => {
  const f = String(req.params.file || "");
  if (!/^[a-f0-9]{32}\.[a-z0-9]{2,5}$/.test(f)) return res.status(404).end();
  const p = path.join(DATA_DIR, "public-media", f);
  try {
    if (Date.now() - fs.statSync(p).mtimeMs > 60 * 60 * 1000) return res.status(404).end();
  } catch (_) { return res.status(404).end(); }
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(p);
});

app.use(express.static(PUBLIC_DIR, sec.staticOptions()));

// ---------- Bot per user ----------
function toMatrix(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  return { size: qr.modules.size, data: Array.from(qr.modules.data) };
}

const MAX_EXTRA = 1; // jumlah sesi WhatsApp tambahan per user (pairing)
const extraBots = new Map(); // `${userId}:${nomor}` -> Bot sesi tambahan

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Minta kode pairing untuk sesi tambahan. Socket perlu waktu untuk terhubung ke WhatsApp dulu,
// dan bisa tertutup sebentar lalu tersambung ulang (koneksi putus = "Connection Closed").
// Karena itu tunggu 3 detik, lalu coba beberapa kali dengan memakai socket terbaru.
async function requestExtraCode(b, phone) {
  await sleep(3000);
  let code = null;
  let lastErr = null;
  for (let i = 0; i < 6 && !code; i++) {
    if (!b.wanted) throw new Error("Sesi dibatalkan.");
    if (b.sock) {
      try {
        code = await b.sock.requestPairingCode(phone);
      } catch (err) {
        lastErr = err;
      }
    } else {
      lastErr = new Error("koneksi ke WhatsApp belum siap");
    }
    if (!code) await sleep(2500);
  }
  if (!code) throw new Error(`Gagal membuat kode pairing${lastErr ? `: ${lastErr.message}` : ""}. Coba lagi beberapa detik lagi.`);
  return code;
}

// Kode putus koneksi dari WhatsApp yang berarti "restart required" (dikirim setelah pairing berhasil).
const RESTART_REQUIRED = DisconnectReason.restartRequired ?? 515;

// Identitas perangkat saat tertaut. Bisa diganti lewat env WA_BROWSER:
//   macos (bawaan) | ubuntu | windows | desktop
// Nama yang tidak standar kadang ditolak WhatsApp saat login dengan kode pairing, jadi pilih
// yang sudah diuji. Nilai ini hanya dipakai saat sesi baru ditautkan.
const BROWSERS = {
  ubuntu: ["Ubuntu", "Chrome", "20.0.04"],
  windows: ["Windows", "Chrome", "10.0.22631"],
  macos: ["Mac OS", "Chrome", "14.4.1"],
  desktop: ["Mac OS", "Desktop", "14.4.1"],
};
function browserIdentity() {
  const key = String(process.env.WA_BROWSER || "ubuntu").toLowerCase();
  return BROWSERS[key] || BROWSERS.ubuntu;
}

// Versi Baileys terbaru, diambil sekali dan di-cache 1 jam.
let versionCache = { at: 0, version: undefined };
async function waVersion() {
  if (versionCache.version && Date.now() - versionCache.at < 60 * 60 * 1000) return versionCache.version;
  let version;
  if (typeof fetchLatestWaWebVersion === "function") {
    const r = await fetchLatestWaWebVersion({}).catch(() => ({}));
    if (r?.isLatest !== false && Array.isArray(r?.version)) version = r.version;
  }
  if (!version) {
    const r = await fetchLatestBaileysVersion().catch(() => ({}));
    if (Array.isArray(r?.version)) version = r.version;
  }
  if (version) versionCache = { at: Date.now(), version };
  return version;
}

class Bot {
  // slot = null untuk bot utama user; nomor WhatsApp untuk sesi tambahan.
  constructor(userId, slot = null) {
    this.userId = userId;
    this.slot = slot;
    this.sessionDir = slot
      ? path.join(SESSIONS_ROOT, userId, "extra", slot)
      : path.join(SESSIONS_ROOT, userId);
    this.state = "offline";     // offline | connecting | online
    this.qr = null;
    this.pairingCode = null;
    this.sock = null;
    this.wanted = false;        // true jika user menekan Start (untuk auto-reconnect)
    this.startedAt = null;
    this.clients = new Set();
    this._connecting = false;
    this._reconnectTimer = null;
    this._presenceTimer = null;
    this._retryCount = 0;
    this._replacedRetries = 0;
    // Metrik untuk halaman admin (reset saat server restart).
    this.metrics = { msgIn: 0, cmd: 0, errors: 0, blocked: 0, reconnects: 0, lastMsgAt: 0 };
  }

  persistRun(v) {
    if (!this.slot) U.setRunning(this.userId, v);
  }
  snapshot() {
    return { state: this.state, qr: this.qr, pairingCode: this.pairingCode, startedAt: this.startedAt };
  }
  emit(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.clients) res.write(payload);
  }
  setState(state) {
    this.state = state;
    if (state === "online" && !this.startedAt) {
      if (this.slot) this.startedAt = Date.now();
      else {
        // Lanjutkan waktu sesi yang tersimpan supaya runtime tidak reset saat server/panel restart.
        this.startedAt = U.getSessionStart(this.userId) || Date.now();
        U.setSessionStart(this.userId, this.startedAt);
      }
    }
    if (state !== "online") this.startedAt = null;
    if (state === "offline") { this.qr = null; this.pairingCode = null; }
    this.emit("state", this.snapshot());
  }
  log(msg, cls = "") {
    const entry = { msg, cls, ts: Date.now() };
    (this.logs || (this.logs = [])).push(entry);
    if (this.logs.length > 200) this.logs.shift();
    dev.record(cls === "err" ? "err" : cls === "warn" ? "warn" : "info", `[${this.userId || "?"}${this.slot ? "/" + this.slot : ""}] ${msg}`, "bot");
    this.emit("log", entry);
  }
  fail(err) {
    this.log(`Error koneksi: ${err.message}`, "err");
    if (this.wanted) {
      // Jangan matikan bot permanen karena error jaringan sesaat; coba sambung ulang otomatis.
      this.clearReconnectTimer();
      this.setState("connecting");
      this._reconnectTimer = setTimeout(() => {
        this._reconnectTimer = null;
        if (this.wanted) this.connect().catch((e) => this.fail(e));
      }, 10_000);
      return;
    }
    this.setState("offline");
  }

  clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  // Bersihkan hanya file session-*.json / sender-key-*.json yang korup (pertahankan creds.json agar tidak logout).
  healSignalSessions() {
    if (this._healingSignal || !this.wanted) return;
    this._healingSignal = true;
    try {
      if (fs.existsSync(this.sessionDir)) {
        for (const f of fs.readdirSync(this.sessionDir)) {
          if (/^(session-|sender-key-)/.test(f)) {
            fs.rmSync(path.join(this.sessionDir, f), { force: true });
          }
        }
      }
      this.log("Menyinkronkan ulang kunci sesi pesan otomatis (tanpa logout)…", "warn");
      if (this.sock) {
        try { this.sock.end(new Error("Signal session refresh")); } catch (_) {}
      }
    } catch (_) {
    } finally {
      setTimeout(() => { this._healingSignal = false; }, 15000);
    }
  }
  clearPresenceTimer() {
    if (this._presenceTimer) {
      clearInterval(this._presenceTimer);
      this._presenceTimer = null;
    }
  }

  async connect() {
    if (this._connecting) return;
    this._connecting = true;
    this.clearReconnectTimer();
    try {
      // Tutup socket lama jika masih ada agar tidak bentrok (440 Connection Replaced / korup sesi).
      if (this.sock) {
        const oldSock = this.sock;
        this.sock = null;
        try { oldSock.ev.removeAllListeners(); } catch (_) {}
        try { oldSock.end(undefined); } catch (_) {}
      }
      await this.credsSaving;
      fs.mkdirSync(this.sessionDir, { recursive: true });
      const { state: authState, saveCreds } = await useMultiFileAuthState(this.sessionDir);
      const version = await waVersion();

      const sock = makeWASocket({
        version,
        auth: authState,
        logger,
        printQRInTerminal: false,
        syncFullHistory: false,
        markOnlineOnConnect: !!U.getSettings(this.userId).allow?.nOnline,
        connectTimeoutMs: 60_000,
        keepAliveIntervalMs: 25_000,
        qrTimeout: 120_000,
        browser: browserIdentity(),
        getMessage: async (key) => {
          const hit = key?.id && global.__ayasoftMsgStore?.get(key.id);
          return hit || undefined;
        },
      });
      this.sock = sock;
    // Catat ID pesan yang dikirim bot, supaya balasan bot tidak diproses lagi sebagai command,
    // sekaligus menandai pesan resmi ekosistem AyaSoft untuk fitur cekplatform.
    this.sentIds = new Set();
    if (!global.__ayasoftSentIds) {
      global.__ayasoftSentIds = new Set();
      try {
        const arr = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "ayasoft-sent-ids.json"), "utf8"));
        if (Array.isArray(arr)) arr.slice(-5000).forEach((x) => global.__ayasoftSentIds.add(x));
      } catch (_) {}
      global.__ayasoftSaveIds = () => {
        clearTimeout(global.__ayasoftSaveT);
        global.__ayasoftSaveT = setTimeout(() => {
          try { fs.writeFileSync(path.join(DATA_DIR, "ayasoft-sent-ids.json"), JSON.stringify([...global.__ayasoftSentIds].slice(-5000))); } catch (_) {}
        }, 1500);
      };
    }
    if (!global.__ayasoftBotPhones) global.__ayasoftBotPhones = new Set();
    const rawSend = sock.sendMessage.bind(sock);
    sock.sendMessage = async (...args) => {
      const r = await rawSend(...args);
      const myNum = String(sock.user?.id || "").split("@")[0].split(":")[0].replace(/\D/g, "");
      const myLid = String(sock.user?.lid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
      if (myNum) global.__ayasoftBotPhones.add(myNum);
      if (myLid) global.__ayasoftBotPhones.add(myLid);
      if (r?.key?.id) {
        this.sentIds.add(r.key.id);
        if (this.sentIds.size > 500) this.sentIds.delete(this.sentIds.values().next().value);
        global.__ayasoftSentIds.add(r.key.id);
        if (global.__ayasoftSentIds.size > 5000) global.__ayasoftSentIds.delete(global.__ayasoftSentIds.values().next().value);
        global.__ayasoftSaveIds?.();
        if (r.message) {
          if (!global.__ayasoftMsgStore) global.__ayasoftMsgStore = new Map();
          global.__ayasoftMsgStore.set(r.key.id, r.message);
          if (global.__ayasoftMsgStore.size > 1500) global.__ayasoftMsgStore.delete(global.__ayasoftMsgStore.keys().next().value);
        }
      }
      return r;
    };
    // Antrikan penulisan creds.json agar tidak saling timpa/korup saat event creds.update cepat.
    sock.ev.on("creds.update", () => {
      this.credsSaving = (this.credsSaving || Promise.resolve())
        .then(() => saveCreds())
        .catch(() => {});
    });
    sock.ev.on("messages.upsert", (event) => {
      // Auto-heal jika ada banyak pesan live gagal dekripsi (Bad MAC / No sessions), dengan cooldown 30 menit agar tidak loop reconnect.
      if (event.type === "notify") {
        const now = Date.now();
        for (const m of event.messages || []) {
          if (m && m.key) {
            if (m.key.fromMe) global.__ayaMsgOut = Number(global.__ayaMsgOut || 0) + 1;
            else global.__ayaMsgIn = Number(global.__ayaMsgIn || 0) + 1;
            __ayaStatsDirty = true;
          }
          if (m.messageStubType === 2 && !this._healingSignal && now - (this._lastHealAt || 0) > 30 * 60_000) {
            this._decryptFails = (this._decryptFails || 0) + 1;
            if (this._decryptFails >= 15) {
              this._decryptFails = 0;
              this._lastHealAt = now;
              this.healSignalSessions();
            }
          }
        }
      }
      if (event.type === "notify" || event.type === "append") {
        const nowSec = Math.floor(Date.now() / 1000);
        for (const m of event.messages || []) {
          if (event.type === "append") {
            if (!m.key?.fromMe) continue;
            if (this.sentIds?.has(m.key.id)) continue;
            const ts = Number(m.messageTimestamp || 0);
            if (ts && Math.abs(nowSec - ts) > 30) continue;
          }
          if (this.metrics && !m.key?.fromMe) { this.metrics.msgIn++; this.metrics.lastMsgAt = Date.now(); }
          const wSettings = U.getSettings(this.userId);
          Promise.resolve().then(() => (handleWabotMessage ? handleWabotMessage(sock, m, { uid: this.userId, settings: wSettings, bot: this }) : onMessages(this, sock, { type: event.type, messages: [m] }))).catch((err) => {
            if (this.metrics) this.metrics.errors++;
            this.log(`Error pesan wabot: ${err?.message || err}`, "err");
          });
        }
      }
      require("./waweb").onMessagesUpsert(this.userId, sock, event).catch(() => {});
    });
    sock.ev.on("messaging-history.set", (data) => {
      require("./waweb").onHistorySet(this.userId, data);
    });
    sock.ev.on("chats.upsert", (chats) => {
      require("./waweb").onHistorySet(this.userId, { chats, messages: [] });
    });
    sock.ev.on("contacts.upsert", (contacts) => {
      require("./waweb").onContactsUpsert(this.userId, contacts);
    });
    // Listener lama (welcome, promote/demote, antikudeta) dinonaktifkan agar tidak bentrok dengan backend/wabot/.
    // anticall: tolak panggilan masuk jika diaktifkan owner.
    // Saat fitur AI aktif, panggilan juga ditolak dan pengirim diarahkan ke voice note.
    sock.ev.on("call", (calls) => {
      const aiOn = aichat.voiceEnabled(this.userId);
      if (!U.getSettings(this.userId).anticall) return;
      for (const c of calls || []) {
        if (c.status !== "offer") continue;
        sock.rejectCall(c.id, c.from).catch(() => {});
        this.log(`Panggilan dari ${String(c.from).split("@")[0]} ditolak otomatis.`, "warn");
      }
    });

    sock.ev.on("connection.update", (update) => {
      // Abaikan event dari socket lama yang sudah digantikan.
      if (this.sock && this.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        this.qr = toMatrix(qr);
        this.setState("connecting");
        this.log("QR baru dibuat, silakan scan.", "warn");
      }

      if (connection === "open") {
        this.qr = null;
        this.pairingCode = null;
        this._retryCount = 0;
        this._replacedRetries = 0;
        this._badSessionRetries = 0;
        this.clearReconnectTimer();
        // Simpan nomor WhatsApp asli bot (bukan ID LID), dipakai di kartu profil.
        const jidNow = this.sock?.user?.id || "";
        if (jidNow.endsWith("@s.whatsapp.net") && !this.slot) U.setSettings(this.userId, { linkedPhone: jidNow.split("@")[0].split(":")[0] });
        this.disconnectReason = "";
        this.disconnectCode = null;
        this.disconnectedAt = null;
        this.setState("online");
        this.log("Bot terhubung ke WhatsApp.", "ok");
        this.clearPresenceTimer();
        sewa.startWatcher(this);
        groupextra.startScheduler(this);
      }

      if (connection === "close") {
        this.clearPresenceTimer();
        const code = lastDisconnect?.error?.output?.statusCode;
        const rawErr = String(lastDisconnect?.error?.message || "");
        if (this.sock === sock) this.sock = null;
        this.disconnectCode = code ?? null;
        this.disconnectedAt = Date.now();

        const isBanned = code === 403 || /ban|blocked|restricted|forbidden/i.test(rawErr);
        const isReplaced = code === DisconnectReason.connectionReplaced || code === 440;
        const isBadSession = code === DisconnectReason.badSession || code === 500;
        const isLoggedOut = code === DisconnectReason.loggedOut || code === 401;
        // 405 (Connection Failure) sering terjadi karena cache versi WA Web lama: kosongkan cache versi agar retry memakai versi terbaru.
        if (code === 405) versionCache = { at: 0, version: undefined };

        if (isBanned) this.disconnectReason = "Akun WhatsApp dibatasi / terkena ban (" + (code || "403") + ")";
        else if (isLoggedOut) this.disconnectReason = "Keluar dari perangkat tertaut (Logout 401)";
        else if (isReplaced) this.disconnectReason = "Sesi digantikan oleh koneksi lain (440)";
        else if (isBadSession) this.disconnectReason = "Sesi rusak, perlu reset sesi & tautkan ulang (500)";
        else if (code === 405) this.disconnectReason = "Handshake WhatsApp ditolak sementara (405)";
        else if (code === DisconnectReason.timedOut || code === 408) this.disconnectReason = "Koneksi timeout (408)";
        else if (code === DisconnectReason.connectionClosed || code === 428) this.disconnectReason = "Koneksi ditutup server WhatsApp (428)";
        else if (code === RESTART_REQUIRED || code === 515) this.disconnectReason = "Restart koneksi diminta WhatsApp (515)";
        else this.disconnectReason = `Koneksi terputus (${code ?? "unknown"})${rawErr ? ": " + rawErr.slice(0, 80) : ""}`;

        // Selama user belum menekan Stop / Hapus Sesi (this.wanted === true), jangan pernah hentikan bot atau hapus sesi pada error sementara (440 / 500).
        if ((isReplaced || isBadSession) && this.wanted) {
          this.metrics.reconnects++;
          this.clearReconnectTimer();
          const retryCount = isReplaced ? ++this._replacedRetries : (this._badSessionRetries = (this._badSessionRetries || 0) + 1);
          const delayMs = Math.min(15000, 3000 * retryCount);
          this.log(`${this.disconnectReason}, menyambung ulang otomatis (${retryCount}) dalam ${Math.round(delayMs / 1000)} dtk…`, "warn");
          this.setState("connecting");
          this._reconnectTimer = setTimeout(async () => {
            this._reconnectTimer = null;
            await this.credsSaving;
            if (this.wanted) this.connect().catch((e) => this.fail(e));
          }, delayMs);
          return;
        }

        if (isLoggedOut || isBanned) {
          this.clearReconnectTimer();
          this.log(this.disconnectReason, "err");
          this.wanted = false;
          this.persistRun(false);
          if (this.slot) {
            extraBots.delete(`${this.userId}:${this.slot}`);
            fs.rmSync(this.sessionDir, { recursive: true, force: true });
          } else if (isLoggedOut) {
            // Hapus creds.json yang sudah mati/401 (pertahankan folder extra/) agar tidak nyangkut "sudah tertaut".
            try {
              if (fs.existsSync(this.sessionDir)) {
                for (const f of fs.readdirSync(this.sessionDir)) {
                  if (f !== "extra") fs.rmSync(path.join(this.sessionDir, f), { recursive: true, force: true });
                }
              }
            } catch (_) {}
          }
          this.setState("offline");
          return;
        }
        if (this.wanted) {
          this.metrics.reconnects++;
          this.clearReconnectTimer();
          // Setelah pairing WhatsApp meminta restart (515): beri jeda 2 detik agar creds.json & sesi di server WA benar-benar tersimpan.
          const restartRequired = code === RESTART_REQUIRED || code === 515;
          const delays = [3000, 5000, 10000, 15000, 30000];
          const delay = restartRequired ? 100 : delays[Math.min(this._retryCount, delays.length - 1)];
          if (!restartRequired) this._retryCount++;
          this.log(`${this.disconnectReason}, menyambung ulang dalam ${Math.round(delay / 1000)} dtk…`, "warn");
          this.setState("connecting");
          this._reconnectTimer = setTimeout(async () => {
            this._reconnectTimer = null;
            await this.credsSaving;
            if (this.wanted) this.connect().catch((e) => this.fail(e));
          }, delay);
        } else {
          this.setState("offline");
        }
      }
    });
    } finally {
      this._connecting = false;
    }
  }

  async start() {
    this.wanted = true;
    this.persistRun(true);
    if (this.state === "online" && this.sock) return;
    if (this._connecting) return;
    this._retryCount = 0;
    this.setState("connecting");
    this.log("Memulai bot…");
    await this.connect();
  }

  stop() {
    this.wanted = false;
    this.persistRun(false);
    this.clearReconnectTimer();
    this.clearPresenceTimer();
    const oldSock = this.sock;
    this.sock = null;
    try { oldSock?.ev?.removeAllListeners(); } catch (_) {}
    try { oldSock?.end(undefined); } catch (_) {}
    this.setState("offline");
    this.log("Bot dihentikan.", "warn");
  }

  async logout() {
    this.wanted = false;
    this.persistRun(false);
    this.clearReconnectTimer();
    this.clearPresenceTimer();
    const oldSock = this.sock;
    this.sock = null;
    try { oldSock?.ev?.removeAllListeners(); } catch (_) {}
    try { await oldSock?.logout(); } catch (_) {}
    fs.rmSync(this.sessionDir, { recursive: true, force: true });
    this.setState("offline");
    this.log("Sesi dihapus.", "err");
  }

  async pair(phone) {
    if (!this.sock) throw new Error("Jalankan bot (Start) terlebih dahulu.");
    if (this.sock.authState?.creds?.registered) throw new Error("Bot ini sudah tertaut. Logout dulu untuk login ulang dengan kode.");
    let cleanPhone = String(phone || "").replace(/\D/g, "");
    if (cleanPhone.startsWith("0")) cleanPhone = "62" + cleanPhone.slice(1);
    if (cleanPhone.length < 9) throw new Error("Nomor WhatsApp tidak valid. Gunakan format 628xxx.");
    // Beri waktu socket terhubung ke server WhatsApp sebelum meminta kode (sesuai contoh Baileys).
    await new Promise((r) => setTimeout(r, 3000));
    let code = null;
    let lastErr = null;
    for (let i = 0; i < 3 && !code; i++) {
      if (!this.sock) break;
      try {
        code = await this.sock.requestPairingCode(cleanPhone);
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    if (!code) throw new Error(`Gagal membuat kode pairing${lastErr ? `: ${lastErr.message}` : ""}. Coba lagi beberapa detik lagi.`);
    this.pairingCode = code;
    this.emit("state", this.snapshot());
    this.log(`Kode pairing dibuat untuk ${cleanPhone}.`, "warn");
    return code;
  }

  // Dipanggil dari command owner `pairing <nomor>`: membuat sesi WhatsApp tambahan
  // untuk nomor itu dan mengembalikan kode pairing untuk dimasukkan di HP nomor tersebut.
  async pairExtra(phone) {
    const key = `${this.userId}:${phone}`;
    const existing = extraBots.get(key);
    if (existing && existing.state === "online") throw new Error("Nomor itu sudah tersambung sebagai bot tambahan.");
    if (!existing) {
      const count = [...extraBots.keys()].filter((k) => k.startsWith(`${this.userId}:`)).length;
      if (count >= MAX_EXTRA) throw new Error(`Batas bot tambahan ${MAX_EXTRA} nomor sudah tercapai.`);
    }
    if (existing) { try { existing.sock?.end(undefined); } catch (_) {} existing.wanted = false; }

    const b = new Bot(this.userId, phone);
    b.wanted = true;
    extraBots.set(key, b);
    let code;
    try {
      await b.connect();
      b.setState("connecting");
      code = await requestExtraCode(b, phone);
    } catch (err) {
      b.wanted = false;
      try { b.sock?.end(undefined); } catch (_) {}
      b.setState("offline");
      if (extraBots.get(key) === b) extraBots.delete(key);
      throw err;
    }
    b.pairingCode = code;
    b.emit("state", b.snapshot());
    this.log(`Kode pairing bot tambahan dibuat untuk ${phone}.`, "warn");
    return code;
  }
}

const bots = new Map();

// Sampel throughput tiap menit untuk grafik tren di halaman admin.
setInterval(() => {
  const all = [...bots.values(), ...extraBots.values()];
  const sum = (k) => all.reduce((n, b) => n + (b.metrics?.[k] || 0), 0);
  insights.recordSample({ msgIn: sum("msgIn"), cmd: sum("cmd"), errors: sum("errors"), online: all.filter((b) => b.state === "online").length });
}, 60 * 1000);
function botFor(userId) {
  if (!bots.has(userId)) bots.set(userId, new Bot(userId));
  return bots.get(userId);
}

// ---------- API bot (wajib login) ----------
const bot = (req) => botFor(req.userId);

app.get("/api/bot/state", auth.requireAuth, (req, res) => res.json(bot(req).snapshot()));

// Server-Sent Events: dashboard menerima perubahan state dan log secara realtime.
app.get("/api/bot/events", auth.requireAuth, (req, res) => {
  const b = bot(req);
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  res.write(`event: state\ndata: ${JSON.stringify(b.snapshot())}\n\n`);
  b.clients.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => { clearInterval(ping); b.clients.delete(res); });
});

const EXPIRED_MSG = "Masa trial 10 hari sudah habis. Silakan perpanjang paket untuk melanjutkan.";

// Cek apakah user boleh memakai bot (trial atau paket aktif).
function requireActive(req, res, next) {
  const user = auth.findUserById(req.userId);
  if (!user || !auth.getAccess(user).active) {
    return res.status(402).json({ error: EXPIRED_MSG, expired: true });
  }
  next();
}

// Ban berlaku untuk bot (bukan akun): user tetap bisa login, tapi bot-nya tidak bisa dinyalakan.
function requireBotNotBanned(req, res, next) {
  const ban = mod.getUserBan(req.userId);
  if (ban) return res.status(403).json({ error: auth.banMessage(ban), botBanned: true });
  next();
}

app.post("/api/bot/start", auth.requireAuth, requireBotNotBanned, requireActive, async (req, res) => {
  const b = bot(req);
  if (b.state === "online" && b.sock) return res.json({ ok: true, alreadyOnline: true });
  try {
    // Stop -> Start langsung menyambung ulang memakai sesi yang sudah tersimpan tanpa perlu hapus sesi.
    await b.start();
    res.json({ ok: true });
  } catch (err) {
    b.fail(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/bot/stop", auth.requireAuth, (req, res) => {
  // Dihentikan oleh user: sesi berakhir, runtime mulai dari nol saat dinyalakan lagi.
  U.setSessionStart(req.userId, null);
  bot(req).stop();
  res.json({ ok: true });
});

app.post("/api/bot/logout", auth.requireAuth, async (req, res) => {
  try {
    U.setSessionStart(req.userId, null);
    await bot(req).logout();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login dengan kode pairing (alternatif QR).
app.post("/api/bot/pair", auth.requireAuth, requireBotNotBanned, requireActive, async (req, res) => {
  // Ubah 08xx menjadi 628xx; nomor harus format internasional tanpa tanda +.
  const chk = checkPhone(req.body?.phone);
  if (!chk.ok) return res.status(400).json({ error: chk.error });
  const phone = chk.phone;
  try {
    const code = await bot(req).pair(phone);
    res.json({ code });
  } catch (err) {
    bot(req).log(`Gagal membuat kode pairing: ${err.message}`, "err");
    res.status(err.message.startsWith("Jalankan") ? 409 : 500).json({ error: err.message });
  }
});

// ---------- Bot tambahan (pairing banyak nomor, halaman "Bot tambahan") ----------
function extraListOf(uid) {
  const sessions = [...extraBots.entries()]
    .filter(([k]) => k.startsWith(`${uid}:`))
    .map(([, b]) => ({
      phone: b.slot,
      state: b.state,
      pairingCode: b.pairingCode,
      startedAt: b.startedAt,
      pesan: b.metrics.msgIn,
      dijalankan: b.metrics.cmd,
    }));
  return { max: MAX_EXTRA, sessions };
}
const extraKey = (req) => `${req.userId}:${String(req.params.phone || "").replace(/\D/g, "")}`;

app.get("/api/bot/extra", auth.requireAuth, (req, res) => res.json(extraListOf(req.userId)));

// Buat kode pairing untuk nomor baru (sama seperti command owner !pairing).
app.post("/api/bot/extra", auth.requireAuth, requireBotNotBanned, requireActive, async (req, res) => {
  const chk = checkPhone(req.body?.phone);
  if (!chk.ok) return res.status(400).json({ error: chk.error });
  try {
    const code = await bot(req).pairExtra(chk.phone);
    res.json({ code, phone: chk.phone });
  } catch (err) {
    bot(req).log(`Gagal membuat kode pairing bot tambahan: ${err.message}`, "err");
    res.status(500).json({ error: err.message });
  }
});

// Hentikan sesi tambahan. Kredensial tetap disimpan, tapi sesi lepas dari daftar aktif.
app.post("/api/bot/extra/:phone/stop", auth.requireAuth, (req, res) => {
  const key = extraKey(req);
  const eb = extraBots.get(key);
  if (!eb) return res.status(404).json({ error: "Sesi tambahan tidak ditemukan." });
  eb.wanted = false;
  try { eb.sock?.end(undefined); } catch (_) {}
  eb.setState("offline");
  extraBots.delete(key);
  res.json({ ok: true });
});

// Hapus sesi tambahan: keluar dari perangkat tertaut lalu hapus kredensialnya.
app.post("/api/bot/extra/:phone/remove", auth.requireAuth, async (req, res) => {
  const key = extraKey(req);
  const phone = String(req.params.phone || "").replace(/\D/g, "");
  if (!phone) return res.status(400).json({ error: "Nomor tidak valid." });
  const eb = extraBots.get(key);
  if (eb) {
    eb.wanted = false;
    try { await eb.sock?.logout(); } catch (_) {}
    try { eb.sock?.end(undefined); } catch (_) {}
    eb.setState("offline");
    extraBots.delete(key);
  }
  fs.rmSync(path.join(SESSIONS_ROOT, req.userId, "extra", phone), { recursive: true, force: true });
  res.json({ ok: true });
});

// ---------- API akun (halaman Setting) ----------
const account = express.Router();
account.use(auth.requireAuth);
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const NITRO_BORDERS = new Set(["royal-gold", "fire-blaze", "aurora", "sakura", "galaxy", "sea-pearl"]);
const NITRO_BADGES = new Set(["crown", "cat", "halo", "fire", "wizard", "ribbon", "devil", "bolt", "diamond", "rocket"]);

function accountMe(u) {
  return {
    name: u.name,
    email: u.email,
    role: u.role || "user",
    plan: u.plan || "free",
    isNitro: !!(u.role === "admin" || u.plan === "nitro" || (u.nitroUntil && u.nitroUntil > Date.now())),
    avatar: u.avatarExt ? `/api/account/avatar/${u.id}?v=${u.avatarVer || 0}` : (u.profileAvatarPreset || ""),
    profileBorder: u.profileBorder || "classic-blue",
    profileBadge: u.profileBadge || "none",
    profileBanner: u.profileBanner || "default",
    profileEffect: u.profileEffect || "none",
    profileAvatarPreset: u.profileAvatarPreset || "",
  };
}

account.put("/profile-theme", (req, res) => {
  const u = auth.findUserById(req.userId);
  if (!u) return res.status(401).json({ error: "Sesi tidak ditemukan." });
  const isNitro = !!(u.role === "admin" || u.plan === "nitro" || (u.nitroUntil && u.nitroUntil > Date.now()));
  const border = String(req.body?.border || u.profileBorder || "classic-blue").slice(0, 32);
  const badge = String(req.body?.badge || u.profileBadge || "none").slice(0, 32);
  const banner = String(req.body?.banner || u.profileBanner || "default").slice(0, 32);
  const effect = String(req.body?.effect || u.profileEffect || "none").slice(0, 32);
  const preset = typeof req.body?.avatarPreset === "string" ? req.body.avatarPreset.slice(0, 260) : (u.profileAvatarPreset || "");
  if (!isNitro && (NITRO_BORDERS.has(border) || NITRO_BADGES.has(badge))) {
    return res.status(403).json({ error: "Item ini khusus pengguna Nitro Plan." });
  }
  const updated = auth.updateUser(req.userId, (x) => {
    x.profileBorder = border;
    x.profileBadge = badge;
    x.profileBanner = banner;
    x.profileEffect = effect;
    if (preset && (/^https?:\/\//i.test(preset) || preset.startsWith("/assets/"))) {
      x.profileAvatarPreset = preset;
      x.avatarExt = "";
    } else if (req.body?.avatarPreset === "") {
      x.profileAvatarPreset = "";
    }
  });
  res.json({
    ok: true,
    avatar: updated.avatarExt ? `/api/account/avatar/${updated.id}?v=${updated.avatarVer || 0}` : (updated.profileAvatarPreset || ""),
    profileBorder: updated.profileBorder,
    profileBadge: updated.profileBadge,
    profileBanner: updated.profileBanner,
    profileEffect: updated.profileEffect,
    profileAvatarPreset: updated.profileAvatarPreset || "",
  });
});

account.get("/me", (req, res) => {
  const u = auth.findUserById(req.userId);
  if (!u) return res.status(401).json({ message: "Silakan login terlebih dahulu." });
  res.json(accountMe(u));
});

account.post("/name", (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (name.length < 4 || name.length > 16) return res.status(400).json({ message: "Nama harus 4-16 karakter." });
  const u = auth.changeName(req.userId, name);
  res.json(accountMe(u));
});

account.post("/avatar", (req, res) => {
  avatarUpload.single("avatar")(req, res, (err) => {
    if (err) return res.status(400).json({ message: "Ukuran gambar maksimal 5MB." });
    const f = req.file;
    if (!f) return res.status(400).json({ message: "Pilih gambar terlebih dahulu." });
    const ext = f.mimetype === "image/png" ? "png" : /^image\/jpe?g$/.test(f.mimetype) ? "jpg" : "";
    if (!ext) return res.status(400).json({ message: "Format harus JPG, JPEG, atau PNG." });
    fs.mkdirSync(auth.AVATAR_DIR, { recursive: true });
    for (const e of ["png", "jpg"]) {
      fs.rmSync(path.join(auth.AVATAR_DIR, `${req.userId}.${e}`), { force: true });
    }
    fs.writeFileSync(path.join(auth.AVATAR_DIR, `${req.userId}.${ext}`), f.buffer);
    const u = auth.updateUser(req.userId, (x) => { x.avatarExt = ext; x.avatarVer = Date.now(); });
    res.json({ avatar: accountMe(u).avatar });
  });
});

account.get("/avatar/:id", (req, res) => {
  if (req.params.id !== req.userId) return res.status(403).end();
  const u = auth.findUserById(req.userId);
  if (!u || !u.avatarExt) return res.status(404).end();
  res.sendFile(path.join(auth.AVATAR_DIR, `${u.id}.${u.avatarExt}`));
});

account.post("/password", (req, res) => {
  const current = String(req.body?.current || "");
  const next = String(req.body?.next || "");
  if (next.length < 8 || next.length > 16) return res.status(400).json({ message: "Password baru harus 8-16 karakter." });
  const token = auth.getToken(req);
  if (!auth.changePassword(req.userId, current, next, token)) {
    return res.status(400).json({ message: "Password saat ini salah." });
  }
  res.json({ ok: true });
});

account.get("/sessions", (req, res) => {
  res.json(auth.listSessions(req.userId, auth.getToken(req)));
});

account.post("/sessions/logout", (req, res) => {
  const ok = auth.deleteSessionById(req.userId, String(req.body?.id || ""), auth.getToken(req));
  if (!ok) return res.status(400).json({ message: "Sesi tidak ditemukan." });
  res.json({ ok: true });
});

account.post("/sessions/logout-others", (req, res) => {
  auth.deleteOtherSessions(req.userId, auth.getToken(req));
  res.json({ ok: true });
});

app.use("/api/account", account);

// ---------- API config, mess, command, menu, statistik (per user) ----------
const SETTINGS_TEXT = {
  botName: 30, packname: 30, author: 30, footer: 120, prefixChars: 20, joinId: 60,
};
function cleanSettings(b, maxOwners) {
  const out = {};
  for (const k of Object.keys(SETTINGS_TEXT)) {
    if (b[k] !== undefined) out[k] = String(b[k]).trim().slice(0, SETTINGS_TEXT[k]);
  }
  for (const k of ["limitDaily", "balancePerLimit", "joinCooldown"]) {
    if (b[k] !== undefined) out[k] = Math.max(0, parseInt(b[k], 10) || 0);
  }
  if (["multi", "single", "none"].includes(b.prefixMode)) out.prefixMode = b.prefixMode;
  for (const k of ["joinOn", "joinNoCache", "joinPrivOnly", "joinBypassPremium", "autoread", "autotyping", "anticall", "sewaRequired"]) {
    if (typeof b[k] === "boolean") out[k] = b[k];
  }
  if (b.allow && typeof b.allow === "object") {
    out.allow = {};
    for (const k of ["nOnline", "nPremium", "nGroup", "nOwner"]) out.allow[k] = !!b.allow[k];
  }
  if (Array.isArray(b.owners)) {
    if (b.owners.length > maxOwners) {
      return { error: maxOwners === 1
        ? "Trial hanya boleh 1 owner. Perpanjang paket untuk menambah owner."
        : `Maksimal ${maxOwners} owner.` };
    }
    out.owners = b.owners.map((o) => ({
      name: String(o?.name || "").trim().slice(0, 40),
      phone: String(o?.phone || "").replace(/\D/g, ""),
    }));
    if (out.owners.some((o) => !/^\d{8,15}$/.test(o.phone))) {
      return { error: "Nomor owner harus 8-15 digit." };
    }
  }
  return { out };
}

function settingsView(uid) {
  const max = auth.maxOwners(auth.findUserById(uid));
  return { ...U.getSettings(uid), maxOwners: max };
}

app.get("/api/bot/settings", auth.requireAuth, (req, res) => res.json(settingsView(req.userId)));

app.put("/api/bot/settings", auth.requireAuth, (req, res) => {
  const r = cleanSettings(req.body || {}, auth.maxOwners(auth.findUserById(req.userId)));
  if (r.error) return res.status(400).json({ error: r.error });
  if (r.out.botName === "" || r.out.packname === "" || r.out.author === "") {
    return res.status(400).json({ error: "Nama bot, packname, dan author wajib diisi." });
  }
  U.setSettings(req.userId, r.out);
  res.json(settingsView(req.userId));
});

app.get("/api/bot/mess", auth.requireAuth, (req, res) => res.json(U.getMess(req.userId)));
app.put("/api/bot/mess", auth.requireAuth, (req, res) => res.json(U.setMess(req.userId, req.body || {})));

// Pengaturan command terpisah per platform (whatsapp | telegram | discord), dipilih lewat ?platform=.
const cmdPlat = (q) => (q === "telegram" || q === "discord" ? q : "whatsapp");
// Alias (trigger) hanya boleh diubah developer (akun admin). User biasa hanya melihat.
app.get("/api/bot/commands", auth.requireAuth, (req, res) => {
  // Command khusus Telegram/Discord (field "platforms") hanya muncul di halaman platform-nya.
  const plat = cmdPlat(req.query.platform);
  let cmds = U.getCommands(req.userId, plat).filter((c) => !c.platforms || c.platforms.includes(plat));
  if (plat === "telegram" || plat === "discord") {
    const mb = new Set(Object.keys(require("./multibot/core").CMDS));
    cmds = cmds.filter((c) => mb.has(c.name));
  }
  res.json({
    platform: plat,
    commands: cmds,
    defaults: U.DEFAULTS.commands,
    aliasLocked: !auth.isAdminRequest(req),
  });
});
app.put("/api/bot/commands/:name", auth.requireAuth, (req, res) => {
  const plat = cmdPlat(req.query.platform);
  const body = { ...(req.body || {}) };
  if (!auth.isAdminRequest(req)) delete body.aliases;
  const c = U.setCommandOverride(req.userId, req.params.name, body, plat);
  if (!c) return res.status(404).json({ error: "Command tidak ditemukan." });
  res.json({ command: c });
});
app.delete("/api/bot/commands", auth.requireAuth, (req, res) => {
  const plat = cmdPlat(req.query.platform);
  U.resetCommandOverrides(req.userId, plat);
  let cmds = U.getCommands(req.userId, plat).filter((c) => !c.platforms || c.platforms.includes(plat));
  if (plat === "telegram" || plat === "discord") {
    const mb = new Set(Object.keys(require("./multibot/core").CMDS));
    cmds = cmds.filter((c) => mb.has(c.name));
  }
  res.json({ commands: cmds, defaults: U.DEFAULTS.commands });
});

app.use("/api/bot/scripts", require("./customscript").userRouter());
app.use("/api/scripts/gallery", require("./customscript").galleryRouter());
const menuPlatform = (q) => (q === "telegram" || q === "discord" ? q : "whatsapp");
app.get("/api/bot/menu", auth.requireAuth, (req, res) => res.json(U.getMenu(req.userId, menuPlatform(req.query.platform))));
app.put("/api/bot/menu", auth.requireAuth, (req, res) => res.json(U.setMenu(req.userId, req.body || {}, menuPlatform(req.query.platform))));

// Data ekonomi pengguna bot (limit, balance, level, XP).
app.get("/api/bot/economy", auth.requireAuth, (req, res) => {
  res.json({ users: E.listAll(req.userId, U.getSettings(req.userId)) });
});
app.put("/api/bot/economy/:phone", auth.requireAuth, (req, res) => {
  const phone = String(req.params.phone || "").replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(phone)) return res.status(400).json({ error: "Nomor tidak valid." });
  const patch = {};
  for (const k of ["balance", "addBalance", "level", "xp", "addLimit"]) {
    if (req.body?.[k] !== undefined) {
      const n = Number(req.body[k]);
      if (!Number.isFinite(n)) return res.status(400).json({ error: `${k} harus angka.` });
      patch[k] = n;
    }
  }
  res.json(E.adminEdit(req.userId, phone, patch, U.getSettings(req.userId)));
});

app.get("/api/stats/log", auth.requireAuth, (req, res) => {
  const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 180));
  res.json(U.readStats(req.userId, days));
});

// ---------- API admin (khusus role admin) ----------
const DAY = 24 * 60 * 60 * 1000;

function botStateOf(userId) {
  return bots.get(userId)?.state || "offline";
}

function adminView(u) {
  const pub = auth.publicUser(u);
  const mb = require("./multibot");
  const tg = mb.status(u.id, "telegram");
  const dc = mb.status(u.id, "discord");
  return {
    ...pub,
    createdAt: u.createdAt || 0,
    refCode: u.refCode || "",
    referredBy: u.referredBy || "",
    referredCode: u.referredCode || "",
    googleLinked: !!u.googleId,
    botState: botStateOf(u.id),
    telegramState: tg.state || "offline",
    telegramUser: tg.username || "",
    discordState: dc.state || "offline",
    discordUser: dc.username || "",
    ban: mod.getUserBan(u.id),
  };
}

const admin = express.Router();
admin.use(auth.requireAdmin);

// Catatan aktivitas admin (satu baris JSON per aksi), disimpan di DATA_DIR/admin-audit.log.
const AUDIT_FILE = path.join(DATA_DIR, "admin-audit.log");
function audit(req, action, detail = "") {
  try {
    const me = auth.findUserById(req.userId);
    const line = JSON.stringify({ ts: Date.now(), by: me?.email || req.userId, action, detail: String(detail).slice(0, 300) });
    fs.appendFileSync(AUDIT_FILE, line + "\n");
    if (fs.statSync(AUDIT_FILE).size > 1024 * 1024) {
      const keep = fs.readFileSync(AUDIT_FILE, "utf8").split("\n").filter(Boolean).slice(-2000);
      fs.writeFileSync(AUDIT_FILE, keep.join("\n") + "\n");
    }
  } catch (_) { /* catatan aktivitas tidak boleh menggagalkan aksi */ }
}
function readAudit(limit) {
  try {
    return fs.readFileSync(AUDIT_FILE, "utf8").split("\n").filter(Boolean).slice(-limit).reverse()
      .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
  } catch (_) { return []; }
}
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

admin.get("/stats", (_req, res) => {
  const list = auth.listUsers().map(adminView);
  const count = (fn) => list.filter(fn).length;
  res.json({
    total: list.length,
    trial: count((u) => u.access.status === "trial"),
    paid: count((u) => u.access.status === "paid"),
    expired: count((u) => u.access.status === "expired"),
    admins: count((u) => u.role === "admin"),
    botOnline: count((u) => u.botState === "online"),
    botRunning: count((u) => u.botState !== "offline"),
    newToday: count((u) => u.createdAt > Date.now() - DAY),
    banned: count((u) => !!u.ban),
  });
});

admin.get("/users", (_req, res) => {
  res.json({ users: auth.listUsers().map(adminView).sort((a, b) => b.createdAt - a.createdAt) });
});

function withUser(req, res, fn) {
  const u = auth.findUserById(req.params.id);
  if (!u) return res.status(404).json({ error: "User tidak ditemukan." });
  return fn(u);
}

require("./payments")(app, admin, { auth, DATA_DIR, audit, adminView });
require("./multibot/routes")(app, { auth, requireBotNotBanned }); // bot Telegram + Discord
require("./passreset")(app, admin, { auth, DATA_DIR, audit });
require("./tickets")(app, admin, { auth, DATA_DIR, audit }); // tiket support user <-> admin
require("./waweb").mount(app, { auth, botFor, DATA_DIR }); // WhatsApp Web dashboard multi-user

// Tambah hari paket untuk satu platform (body.platform: whatsapp | telegram | discord, default whatsapp).
admin.post("/users/:id/extend", (req, res) => withUser(req, res, () => {
  const days = Number(req.body?.days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    return res.status(400).json({ error: "Jumlah hari harus 1-3650." });
  }
  const platform = auth.normPlatform(req.body?.platform);
  const field = auth.PAID_FIELD[platform];
  const u = auth.updateUser(req.params.id, (x) => {
    x[field] = Math.max(Date.now(), x[field] || 0) + days * DAY;
  });
  require("./multibot/core").resetAccess(u.id);
  const why = String(req.body?.reason || "").replace(/\s+/g, " ").trim().slice(0, 120);
  audit(req, "perpanjang", `${u.email} ${platform} +${days} hari${why ? " · " + why : ""}`);
  res.json({ user: adminView(u) });
}));

// Hentikan akses user sekarang juga (trial dan semua paket platform dianggap habis).
admin.post("/users/:id/expire", (req, res) => withUser(req, res, () => {
  const u = auth.updateUser(req.params.id, (x) => { x.trialEndsAt = 0; for (const f of Object.values(auth.TRIAL_FIELD)) x[f] = 1; for (const f of Object.values(auth.PAID_FIELD)) x[f] = 0; });
  bots.get(u.id)?.stop();
  const mb = require("./multibot");
  for (const p of mb.PLATFORMS) mb.stop(u.id, p, { keepEnabled: true });
  require("./multibot/core").resetAccess(u.id);
  audit(req, "expire", u.email);
  res.json({ user: adminView(u) });
}));

// Ubah role user (admin / user). Admin tidak bisa mencabut role dirinya sendiri.
admin.post("/users/:id/role", (req, res) => withUser(req, res, (u) => {
  const role = req.body?.role === "admin" ? "admin" : "user";
  if (u.id === req.userId && role !== "admin") {
    return res.status(400).json({ error: "Tidak bisa mencabut akses admin milik sendiri." });
  }
  const updated = auth.updateUser(u.id, (x) => { x.role = role; });
  audit(req, "role", `${u.email} -> ${role}`);
  res.json({ user: adminView(updated) });
}));

admin.post("/users/:id/stop-bot", (req, res) => withUser(req, res, (u) => {
  bots.get(u.id)?.stop();
  audit(req, "stop-bot", u.email);
  res.json({ user: adminView(u) });
}));

// Ekonomi bot milik satu user (daftar pengguna bot user tersebut).
admin.get("/economy/:id", (req, res) => withUser(req, res, (u) => {
  const settings = U.getSettings(u.id);
  res.json({
    owner: { id: u.id, name: u.name, email: u.email },
    limitDaily: settings.limitDaily,
    balancePerLimit: settings.balancePerLimit,
    users: E.listAll(u.id, settings),
  });
}));

admin.put("/economy/:id/:phone", (req, res) => withUser(req, res, (u) => {
  const phone = String(req.params.phone || "").replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(phone)) return res.status(400).json({ error: "Nomor tidak valid." });
  const patch = {};
  for (const k of ["balance", "addBalance", "level", "xp", "addLimit"]) {
    if (req.body?.[k] !== undefined) {
      const n = Number(req.body[k]);
      if (!Number.isFinite(n)) return res.status(400).json({ error: `${k} harus angka.` });
      patch[k] = n;
    }
  }
  audit(req, "ekonomi", `${u.email} / ${phone} ${JSON.stringify(patch)}`);
  res.json(E.adminEdit(u.id, phone, patch, U.getSettings(u.id)));
}));

admin.delete("/users/:id", (req, res) => withUser(req, res, (u) => {
  if (u.id === req.userId) return res.status(400).json({ error: "Tidak bisa menghapus akun sendiri." });
  const b = bots.get(u.id);
  if (b) { b.stop(); bots.delete(u.id); }
  for (const [key, eb] of extraBots) if (key.startsWith(`${u.id}:`)) { eb.wanted = false; try { eb.sock?.end(undefined); } catch (_) {} extraBots.delete(key); }
  auth.deleteUser(u.id);
  audit(req, "hapus-user", u.email);
  fs.rmSync(path.join(SESSIONS_ROOT, u.id), { recursive: true, force: true });
  res.json({ ok: true });
}));

// Ringkasan: statistik, info server, dan pendaftar terbaru.
admin.get("/overview", (_req, res) => {
  const list = auth.listUsers().map(adminView);
  const mem = process.memoryUsage();
  res.json({
    recent: list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 5)
      .map((u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt, status: u.access.status })),
    server: { uptime: Math.round(process.uptime()), rss: mem.rss, heapUsed: mem.heapUsed, node: process.version, port: PORT },
    extraBots: [...extraBots.values()].filter((b) => b.state === "online").length,
  });
});

// Semua bot: bot utama tiap user + sesi tambahan, lengkap dengan metrik.
const metricsOf = (b) => ({ ...(b?.metrics || { msgIn: 0, cmd: 0, errors: 0, blocked: 0, reconnects: 0, lastMsgAt: 0 }) });
admin.get("/bots", (_req, res) => {
  const mb = require("./multibot");
  const rows = auth.listUsers().map((u) => {
    const b = bots.get(u.id);
    const extras = [...extraBots.entries()].filter(([k]) => k.startsWith(`${u.id}:`))
      .map(([k, eb]) => ({ phone: k.split(":")[1], state: eb.state, startedAt: eb.startedAt || null, metrics: metricsOf(eb) }));
    const tg = mb.status(u.id, "telegram");
    const dc = mb.status(u.id, "discord");
    return {
      id: u.id, name: u.name, email: u.email,
      state: b?.state || "offline",
      startedAt: b?.startedAt || null,
      disconnectReason: b?.disconnectReason || "",
      disconnectCode: b?.disconnectCode ?? null,
      disconnectedAt: b?.disconnectedAt || null,
      phone: U.getSettings(u.id).linkedPhone || "",
      active: auth.getAccess(u).active,
      linked: fs.existsSync(path.join(SESSIONS_ROOT, u.id, "creds.json")),
      banned: !!mod.getUserBan(u.id),
      metrics: metricsOf(b),
      extras,
      telegram: { state: tg.state, hasToken: tg.hasToken, username: tg.username, error: tg.error, since: tg.since || null },
      discord: { state: dc.state, hasToken: dc.hasToken, username: dc.username, error: dc.error, since: dc.since || null },
    };
  });
  res.json({ bots: rows });
});

// Kontrol bot Telegram / Discord milik user dari halaman admin.
admin.post("/bots/:id/multibot/:platform/:action", (req, res) => withUser(req, res, async (u) => {
  const mb = require("./multibot");
  const p = String(req.params.platform || "").toLowerCase();
  const act = String(req.params.action || "").toLowerCase();
  if (!mb.PLATFORMS.includes(p)) return res.status(400).json({ error: "Platform tidak valid." });
  try {
    if (act === "stop") {
      mb.stop(u.id, p);
      audit(req, `stop-${p}`, u.email);
      return res.json({ ok: true });
    }
    if (act === "start") {
      if (mod.getUserBan(u.id)) return res.status(403).json({ error: "User sedang dibanned." });
      if (!auth.getAccess(u, p).active) return res.status(402).json({ error: `Masa aktif ${p} user ini sudah habis.` });
      await mb.start(u.id, p);
      audit(req, `start-${p}`, u.email);
      return res.json({ ok: true });
    }
    res.status(400).json({ error: "Aksi tidak dikenal." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}));

// Hentikan semua bot sekaligus (utama, tambahan, Telegram, dan Discord), misalnya saat maintenance.
admin.post("/bots/stop-all", (req, res) => {
  let n = 0;
  for (const b of [...bots.values(), ...extraBots.values()]) {
    if (b.state !== "offline") { b.stop(); n++; }
  }
  try { require("./multibot").stopAll(); } catch (_) {}
  audit(req, "stop-semua-bot", `${n} bot`);
  res.json({ ok: true, stopped: n });
});

// Restart bot utama user (stop, lalu start lagi).
admin.post("/bots/:id/restart", (req, res) => withUser(req, res, async (u) => {
  if (mod.getUserBan(u.id)) return res.status(403).json({ error: "Bot user ini sedang dibanned." });
  if (!auth.getAccess(u).active) return res.status(402).json({ error: "Masa akses user ini sudah habis." });
  if (!fs.existsSync(path.join(SESSIONS_ROOT, u.id, "creds.json"))) {
    return res.status(409).json({ error: "User ini belum pernah menautkan WhatsApp." });
  }
  const b = botFor(u.id);
  try {
    if (b.state !== "offline") b.stop();
    await new Promise((r) => setTimeout(r, 1000));
    await b.start();
    audit(req, "restart-bot", u.email);
    res.json({ ok: true });
  } catch (err) {
    b.fail(err);
    res.status(500).json({ error: err.message });
  }
}));

// Reset sesi WhatsApp user (logout + hapus kredensial). User harus scan/pairing ulang.
admin.post("/bots/:id/reset-session", (req, res) => withUser(req, res, async (u) => {
  const b = bots.get(u.id);
  try {
    if (b) await b.logout();
    else {
      const dir = path.join(SESSIONS_ROOT, u.id);
      if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f !== "extra") fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    }
    audit(req, "reset-sesi-bot", u.email);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
}));

// Hentikan satu sesi bot tambahan.
admin.post("/bots/:id/extra/:phone/stop", (req, res) => withUser(req, res, (u) => {
  const key = `${u.id}:${String(req.params.phone).replace(/\D/g, "")}`;
  const eb = extraBots.get(key);
  if (!eb) return res.status(404).json({ error: "Sesi tambahan tidak ditemukan." });
  eb.wanted = false;
  try { eb.sock?.end(undefined); } catch (_) {}
  eb.setState("offline");
  extraBots.delete(key);
  audit(req, "stop-bot-tambahan", `${u.email} / ${req.params.phone}`);
  res.json({ ok: true });
}));

admin.get("/bots/:id/logs", (req, res) => withUser(req, res, (u) => {
  res.json({ logs: (bots.get(u.id)?.logs || []).slice(-100) });
}));

admin.post("/bots/:id/start", (req, res) => withUser(req, res, async (u) => {
  if (mod.getUserBan(u.id)) return res.status(403).json({ error: "Bot user ini sedang dibanned." });
  if (!auth.getAccess(u).active) return res.status(402).json({ error: "Masa akses user ini sudah habis." });
  if (!fs.existsSync(path.join(SESSIONS_ROOT, u.id, "creds.json"))) {
    return res.status(409).json({ error: "User ini belum pernah menautkan WhatsApp." });
  }
  const b = botFor(u.id);
  if (b.state !== "offline") return res.status(409).json({ error: "Bot sudah berjalan." });
  try {
    await b.start();
    audit(req, "start-bot", u.email);
    res.json({ ok: true });
  } catch (err) {
    b.fail(err);
    res.status(500).json({ error: err.message });
  }
}));

// Info sistem dan cadangan.
admin.get("/system", (_req, res) => {
  const { BACKUP_DIR } = require("./config");
  let backups = [];
  try {
    backups = fs.readdirSync(BACKUP_DIR).sort().reverse().slice(0, 20)
      .map((n) => ({ name: n, size: dirSize(path.join(BACKUP_DIR, n)) }));
  } catch (_) {}
  const mem = process.memoryUsage();
  res.json({
    node: process.version, platform: process.platform, pid: process.pid, port: PORT,
    uptime: Math.round(process.uptime()), rss: mem.rss, heapUsed: mem.heapUsed,
    dataDir: DATA_DIR, dataSize: dirSize(DATA_DIR), backups,
    users: auth.listUsers().length,
  });
});

admin.get("/maintenance", (_req, res) => res.json(maintenance.read()));

// Konfigurasi Google OAuth dari halaman admin (disimpan di ayasoft-data/google-oauth.json).
admin.get("/google-oauth", (req, res) => {
  const cfg = getGoogleOAuthConfig(req);
  const mask = (s) => (s ? s.slice(0, 6) + "••••••••" + s.slice(-4) : "");
  res.json({
    configured: !!(cfg.clientId && cfg.clientSecret),
    clientId: cfg.clientId,
    secretHint: mask(cfg.clientSecret),
    redirectUri: cfg.redirectUri,
    callbackUrl: `${req.protocol}://${req.get("host")}/api/auth/google/callback`,
  });
});
admin.put("/google-oauth", (req, res) => {
  const file = path.join(DATA_DIR, "google-oauth.json");
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) {}
  const clientId = String(req.body?.clientId ?? prev.clientId ?? "").trim();
  const rawSec = String(req.body?.clientSecret ?? "").trim();
  const clientSecret = rawSec || String(prev.clientSecret || "").trim();
  const redirectUri = String(req.body?.redirectUri ?? prev.redirectUri ?? "").trim();
  fs.writeFileSync(file, JSON.stringify({ clientId, clientSecret, redirectUri }, null, 2));
  audit(req, "ubah-google-oauth", clientId ? "aktif" : "dikosongkan");
  res.json({ ok: true, configured: !!(clientId && clientSecret) });
});
admin.post("/maintenance", (req, res) => {
  const cur = maintenance.read();
  if (cur.source === "file") {
    return res.status(409).json({ error: "Maintenance dinyalakan lewat file maintenance.txt di folder data. Hapus file itu untuk mematikan." });
  }
  const m = maintenance.set(!!req.body?.on, req.body?.message);
  audit(req, m.on ? "maintenance_on" : "maintenance_off", m.on ? m.message : "");
  res.json(m);
});

admin.post("/system/backup", (req, res) => {
  try {
    const dest = backupNow();
    audit(req, "backup", dest || "");
    res.json({ ok: true, name: dest ? path.basename(dest) : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.get("/audit", (req, res) => {
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  res.json({ entries: readAudit(limit) });
});

// ---------- Monitoring server ----------
// ---------- Insights: tren throughput, langganan, login gagal, kesehatan bot ----------
admin.get("/insights/throughput", (req, res) => res.json(insights.throughput(parseFloat(req.query.hours) || 6)));
admin.get("/insights/subscriptions", (req, res) => res.json(insights.subscriptions({ days: parseInt(req.query.days, 10) || 7 })));
admin.get("/insights/logins", (req, res) => res.json(insights.loginFails(parseFloat(req.query.hours) || 24)));
admin.get("/insights/bots", (_req, res) => {
  const now = Date.now();
  const rows = [...bots.values(), ...extraBots.values()].map((b) => {
    const owner = auth.findUserById(b.userId);
    return {
      owner: owner?.email || b.userId,
      slot: b.slot || null,
      state: b.state,
      uptimeSec: b.startedAt ? Math.round((now - b.startedAt) / 1000) : 0,
      msgIn: b.metrics?.msgIn || 0,
      cmd: b.metrics?.cmd || 0,
      errors: b.metrics?.errors || 0,
      reconnects: b.metrics?.reconnects || 0,
      lastMsgAt: b.metrics?.lastMsgAt || 0,
    };
  }).sort((x, y) => (y.errors + y.reconnects) - (x.errors + x.reconnects) || y.msgIn - x.msgIn);
  res.json({ bots: rows, counts: { total: rows.length, online: rows.filter((r) => r.state === "online").length, withErrors: rows.filter((r) => r.errors > 0).length } });
});

admin.get("/monitor", (_req, res) => {
  const all = [...bots.values(), ...extraBots.values()];
  const sum = (k) => all.reduce((n, b) => n + (b.metrics?.[k] || 0), 0);
  res.json({
    ...monitor.snapshot(),
    port: PORT,
    bots: {
      online: all.filter((b) => b.state === "online").length,
      connecting: all.filter((b) => b.state === "connecting").length,
      total: all.length,
      msgIn: sum("msgIn"), cmd: sum("cmd"), errors: sum("errors"), blocked: sum("blocked"), reconnects: sum("reconnects"),
    },
    sseClients: all.reduce((n, b) => n + b.clients.size, 0),
    sessions: auth.listAllSessions().length,
    dataSize: dirSize(DATA_DIR),
  });
});

// ---------- Pantau logika bot (pipeline pesan, command, modul, timer, pemeriksaan) ----------
admin.get("/logic", (req, res) => {
  const r = logicmonitor.report({
    userId: String(req.query.user || ""),
    bots,
    extraBots,
    backupHours: parseFloat(process.env.BACKUP_HOURS ?? "24"),
  });
  if (!r) return res.status(404).json({ error: "User tidak ditemukan." });
  res.json(r);
});

// ---------- Pemantauan developer ----------
admin.get("/serverlog", (req, res) => res.json(dev.logs(req.query)));
admin.post("/serverlog/clear", (req, res) => { dev.clearLogs(); audit(req, "clear-serverlog", ""); res.json({ ok: true }); });
admin.get("/http", (_req, res) => res.json(dev.httpStats()));
admin.get("/cmdstats", (req, res) => res.json(dev.commandStats(req.query.days)));
admin.get("/sewa", (_req, res) => res.json(dev.sewaAll()));
admin.get("/diagnostics", (_req, res) => res.json(dev.diagnostics()));

// ---------- Kelola bot user dari admin (semua kontrol halaman pengguna) ----------
admin.get("/manage/:id/state", (req, res) => withUser(req, res, (u) => {
  const ban = mod.getUserBan(u.id);
  res.json({
    ...botFor(u.id).snapshot(),
    user: { id: u.id, name: u.name, email: u.email },
    banned: ban ? { reason: ban.reason, until: ban.until, by: ban.by } : null,
    active: auth.getAccess(u).active,
    linked: fs.existsSync(path.join(SESSIONS_ROOT, u.id, "creds.json")),
    extras: [...extraBots.entries()].filter(([k]) => k.startsWith(`${u.id}:`))
      .map(([k, eb]) => ({ phone: k.split(":")[1], state: eb.state, startedAt: eb.startedAt || null })),
  });
}));

admin.get("/manage/:id/settings", (req, res) => withUser(req, res, (u) => res.json(settingsView(u.id))));
admin.put("/manage/:id/settings", (req, res) => withUser(req, res, (u) => {
  const r = cleanSettings(req.body || {}, auth.maxOwners(u));
  if (r.error) return res.status(400).json({ error: r.error });
  if (r.out.botName === "" || r.out.packname === "" || r.out.author === "") {
    return res.status(400).json({ error: "Nama bot, packname, dan author wajib diisi." });
  }
  U.setSettings(u.id, r.out);
  audit(req, "ubah-config-bot", u.email);
  res.json(settingsView(u.id));
}));

admin.get("/manage/:id/mess", (req, res) => withUser(req, res, (u) => res.json(U.getMess(u.id))));
admin.put("/manage/:id/mess", (req, res) => withUser(req, res, (u) => {
  audit(req, "ubah-mess-bot", u.email);
  res.json(U.setMess(u.id, req.body || {}));
}));

admin.get("/manage/:id/commands", (req, res) => withUser(req, res, (u) =>
  res.json({ commands: U.getCommands(u.id, cmdPlat(req.query.platform)), defaults: U.DEFAULTS.commands })));
admin.put("/manage/:id/commands/:name", (req, res) => withUser(req, res, (u) => {
  const plat = cmdPlat(req.query.platform);
  const c = U.setCommandOverride(u.id, req.params.name, req.body || {}, plat);
  if (!c) return res.status(404).json({ error: "Command tidak ditemukan." });
  audit(req, "ubah-command-bot", `${u.email} / ${c.name} / ${plat}`);
  res.json({ command: c });
}));
admin.delete("/manage/:id/commands", (req, res) => withUser(req, res, (u) => {
  const plat = cmdPlat(req.query.platform);
  U.resetCommandOverrides(u.id, plat);
  audit(req, "reset-command-bot", `${u.email} / ${plat}`);
  res.json({ commands: U.getCommands(u.id, plat), defaults: U.DEFAULTS.commands });
}));

admin.get("/manage/:id/menu", (req, res) => withUser(req, res, (u) => res.json(U.getMenu(u.id))));
admin.put("/manage/:id/menu", (req, res) => withUser(req, res, (u) => {
  audit(req, "ubah-menu-bot", u.email);
  res.json(U.setMenu(u.id, req.body || {}));
}));

admin.post("/manage/:id/pair", (req, res) => withUser(req, res, async (u) => {
  if (mod.getUserBan(u.id)) return res.status(403).json({ error: auth.banMessage(mod.getUserBan(u.id)), botBanned: true });
  const chk = checkPhone(req.body?.phone);
  if (!chk.ok) return res.status(400).json({ error: chk.error });
  const phone = chk.phone;
  const b = botFor(u.id);
  try {
    const code = await b.pair(phone);
    audit(req, "pairing-bot", u.email);
    res.json({ code });
  } catch (err) {
    b.log(`Gagal membuat kode pairing: ${err.message}`, "err");
    res.status(err.message.startsWith("Jalankan") ? 409 : 500).json({ error: err.message });
  }
}));

admin.get("/manage/:id/stats", (req, res) => withUser(req, res, (u) => {
  const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
  const rows = U.readStats(u.id, days);
  const perCmd = {}, perDay = {}, senders = new Set();
  for (const r of rows) {
    const cmd = r.cmd || "?";
    perCmd[cmd] = (perCmd[cmd] || 0) + 1;
    const day = new Date(r.t).toISOString().slice(0, 10);
    perDay[day] = (perDay[day] || 0) + 1;
    if (r.user) senders.add(r.user);
  }
  res.json({
    total: rows.length,
    users: senders.size,
    perCmd: Object.entries(perCmd).sort((a, b) => b[1] - a[1]).slice(0, 30),
    perDay: Object.entries(perDay).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  });
}));

// Ubah nama dan reset kata sandi akun user (sesi user dicabut bila kata sandi diubah).
admin.put("/manage/:id/account", (req, res) => withUser(req, res, (u) => {
  const hasName = req.body?.name !== undefined;
  const name = hasName ? String(req.body.name).trim().slice(0, 40) : null;
  const pw = req.body?.password ? String(req.body.password) : null;
  if (hasName && !name) return res.status(400).json({ error: "Nama tidak boleh kosong." });
  if (pw !== null && (pw.length < 8 || pw.length > 16)) return res.status(400).json({ error: "Kata sandi harus 8-16 karakter." });
  if (hasName) auth.changeName(u.id, name);
  if (pw !== null) auth.resetPassword(u.id, pw);
  audit(req, "ubah-akun-user", `${u.email}${hasName ? " · nama" : ""}${pw !== null ? " · kata sandi direset" : ""}`);
  res.json({ user: adminView(auth.findUserById(u.id)) });
}));

admin.post("/manage/:id/logout", (req, res) => withUser(req, res, async (u) => {
  try {
    await botFor(u.id).logout();
    audit(req, "logout-wa-bot", u.email);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

// Hentikan bot utama satu user (tanpa mengubah status ban atau akses).
admin.post("/bots/:id/stop", (req, res) => withUser(req, res, (u) => {
  const b = bots.get(u.id);
  if (!b || b.state === "offline") return res.status(409).json({ error: "Bot sedang tidak berjalan." });
  b.stop();
  audit(req, "stop-bot", u.email);
  res.json({ ok: true });
}));

// ---------- Ban bot dan ban nomor ----------
admin.post("/users/:id/ban", (req, res) => withUser(req, res, (u) => {
  if (u.id === req.userId) return res.status(400).json({ error: "Tidak bisa mem-ban bot sendiri." });
  const days = Number(req.body?.days) || 0;
  if (days < 0 || days > 3650) return res.status(400).json({ error: "Durasi harus 0 (permanen) sampai 3650 hari." });
  const me = auth.findUserById(req.userId);
  const ban = mod.banUser(u.id, { reason: req.body?.reason, days, by: me?.email });
  const b = bots.get(u.id);
  if (b) { b.log("Bot dibanned admin, bot dihentikan.", "err"); b.stop(); }
  for (const [key, eb] of extraBots) if (key.startsWith(`${u.id}:`)) { eb.wanted = false; try { eb.sock?.end(undefined); } catch (_) {} eb.setState("offline"); }
  audit(req, "ban-bot", `${u.email} ${days ? days + " hari" : "permanen"}${ban.reason ? " · " + ban.reason : ""}`);
  res.json({ user: adminView(auth.findUserById(u.id)) });
}));

admin.post("/users/:id/unban", (req, res) => withUser(req, res, (u) => {
  mod.unbanUser(u.id);
  audit(req, "unban-bot", u.email);
  res.json({ user: adminView(u) });
}));

admin.get("/bans", (_req, res) => {
  const users = mod.listUserBans().map((b) => {
    const u = auth.findUserById(b.id);
    return { ...b, name: u?.name || "(terhapus)", email: u?.email || "" };
  });
  res.json({ users, numbers: mod.listNumberBans() });
});

admin.post("/bans/numbers", (req, res) => {
  const days = Number(req.body?.days) || 0;
  if (days < 0 || days > 3650) return res.status(400).json({ error: "Durasi harus 0 (permanen) sampai 3650 hari." });
  let phone = String(req.body?.phone || "").replace(/\D/g, "");
  if (phone.startsWith("0")) phone = "62" + phone.slice(1);
  const me = auth.findUserById(req.userId);
  const row = mod.banNumber(phone, { reason: req.body?.reason, days, by: me?.email });
  if (!row) return res.status(400).json({ error: "Nomor tidak valid. Contoh: 628123456789" });
  audit(req, "ban-nomor", `${row.phone} ${days ? days + " hari" : "permanen"}${row.reason ? " · " + row.reason : ""}`);
  res.json({ ok: true, ban: row });
});

admin.delete("/bans/numbers/:phone", (req, res) => {
  if (!mod.unbanNumber(req.params.phone)) return res.status(404).json({ error: "Nomor tidak ada di daftar ban." });
  audit(req, "unban-nomor", req.params.phone);
  res.json({ ok: true });
});

// ---------- Sesi login semua user ----------
admin.get("/sessions", (req, res) => {
  const mine = auth.getToken(req);
  const myId = mine ? auth.sid(mine) : null;
  const names = new Map(auth.listUsers().map((u) => [u.id, u]));
  res.json({
    sessions: auth.listAllSessions().map((s) => ({
      ...s, name: names.get(s.userId)?.name || "?", email: names.get(s.userId)?.email || "", current: s.id === myId,
    })),
  });
});

admin.post("/sessions/revoke", (req, res) => {
  const id = String(req.body?.id || "");
  const mine = auth.getToken(req);
  if (mine && auth.sid(mine) === id) return res.status(400).json({ error: "Tidak bisa mencabut sesi yang sedang dipakai." });
  if (!auth.revokeSessionById(id)) return res.status(404).json({ error: "Sesi tidak ditemukan." });
  audit(req, "cabut-sesi", id);
  res.json({ ok: true });
});

// ---------- Direktori Publikasi Nomor Bot (/bot-publik) ----------
const PUBLIC_BOTS_FILE = path.join(DATA_DIR, "public-bots.json");
function readPublicBots() {
  try {
    const arr = JSON.parse(fs.readFileSync(PUBLIC_BOTS_FILE, "utf8"));
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function savePublicBots(arr) {
  fs.writeFileSync(PUBLIC_BOTS_FILE, JSON.stringify(arr, null, 2));
}
function linkedBotsOf(uid) {
  const out = [];
  const s = U.getSettings(uid);
  const mainPhone = String(s.linkedPhone || "").replace(/\D/g, "");
  if (mainPhone) {
    const b = bots.get(uid);
    out.push({
      slot: "main",
      label: "Bot Utama",
      name: s.botName || "AyaSoft Bot",
      phone: mainPhone,
      prefix: (s.prefixChars && s.prefixChars[0]) || ".",
      online: !!(b && b.state === "online"),
    });
  }
  const extraDir = path.join(SESSIONS_ROOT, uid, "extra");
  if (fs.existsSync(extraDir)) {
    for (const ph of fs.readdirSync(extraDir)) {
      const clean = String(ph).replace(/\D/g, "");
      if (!clean || !fs.existsSync(path.join(extraDir, ph, "creds.json"))) continue;
      const eb = extraBots.get(`${uid}:${ph}`);
      out.push({
        slot: ph,
        label: "Bot Tambahan",
        name: (s.botName || "AyaSoft Bot") + " (" + clean.slice(-4) + ")",
        phone: clean,
        prefix: (s.prefixChars && s.prefixChars[0]) || ".",
        online: !!(eb && eb.state === "online"),
      });
    }
  }
  return out;
}
// Cache statistik grup & anggota real-time per bot (30 detik) + cache foto profil WA (10 menit).
const liveGroupStatsCache = new Map(); // key -> { at, groups, members }
const liveAvatarCache = new Map(); // key -> { at, url }
async function getLiveBotAvatar(botObj, key, userId, phone, item) {
  if (userId) {
    const u = auth.findUserById(userId);
    if (u?.avatarExt) return `/avatars/${u.id}.${u.avatarExt}?v=${u.avatarVer || 0}`;
    if (u?.profileAvatarPreset) return u.profileAvatarPreset;
  }
  return "";
}
function findRunningBot(item) {
  const isExtra = item.slot && item.slot !== "main";
  const key = isExtra ? `${item.userId}:${item.slot}` : String(item.userId || item.phone);
  let b = isExtra ? extraBots.get(key) : (item.userId ? bots.get(item.userId) : null);
  if (b && b.state === "online") return { b, key };
  const cleanPhone = String(item.phone || "").replace(/\D/g, "");
  if (cleanPhone) {
    for (const [k, cand] of bots.entries()) {
      const cid = String(cand?.sock?.user?.id || "").replace(/:.*|@.*/g, "").replace(/\D/g, "");
      if (cand?.state === "online" && cid === cleanPhone) return { b: cand, key: String(k) };
    }
    for (const [k, cand] of extraBots.entries()) {
      const cid = String(cand?.sock?.user?.id || "").replace(/:.*|@.*/g, "").replace(/\D/g, "");
      if (cand?.state === "online" && cid === cleanPhone) return { b: cand, key: String(k) };
    }
  }
  return { b, key };
}
async function getLiveGroupStats(botObj, key) {
  const cached = liveGroupStatsCache.get(key);
  if (cached && Date.now() - cached.at < 30_000) return cached;
  if (!botObj || botObj.state !== "online" || !botObj.sock?.groupFetchAllParticipating) {
    return cached || { at: Date.now(), groups: 0, members: 0 };
  }
  try {
    const all = await botObj.sock.groupFetchAllParticipating();
    const vals = Object.values(all || {});
    let members = 0;
    for (const g of vals) members += Array.isArray(g?.participants) ? g.participants.length : Number(g?.size || 0);
    const res = { at: Date.now(), groups: vals.length, members };
    liveGroupStatsCache.set(key, res);
    return res;
  } catch {
    return cached || { at: Date.now(), groups: 0, members: 0 };
  }
}
const PUBLIC_BOT_INACTIVE_TTL = 15 * 24 * 60 * 60 * 1000; // 15 hari (setengah bulan)
function detectCountryOfPhone(phone) {
  const p = String(phone || "").replace(/\D/g, "");
  const sorted = [...COUNTRIES].sort((a, b) => String(b.dial).length - String(a.dial).length);
  const hit = sorted.find((c) => p.startsWith(String(c.dial)));
  return hit ? { name: hit.name, code: hit.code, dial: hit.dial } : { name: "Internasional", code: "INT", dial: "" };
}
app.get("/api/public-bots", async (req, res) => {
  const me = auth.userIdFromRequest(req);
  const meUser = me ? auth.findUserById(me) : null;
  const isAdm = !!meUser && meUser.role === "admin";
  const now = Date.now();
  const raw = readPublicBots();
  const kept = [];
  let changed = false;
  for (const item of raw) {
    const { b, key } = findRunningBot(item);
    const online = !!(b && b.state === "online");
    const ownerUser = item.userId ? auth.findUserById(item.userId) : null;
    const isOfficial = !!(ownerUser && ownerUser.role === "admin");
    if (online) {
      if (!item.lastOnlineAt || now - item.lastOnlineAt > 60_000 || item.wasOnline !== true) {
        item.lastOnlineAt = now;
        item.wasOnline = true;
        changed = true;
      }
      kept.push({ item, b, key, online, isOfficial });
    } else {
      if (item.wasOnline === true) {
        item.offlineHits = Number(item.offlineHits || 0) + 1;
        item.wasOnline = false;
        changed = true;
      }
      const lastSeen = item.lastOnlineAt || item.updatedAt || item.createdAt || now;
      if (!isOfficial && now - lastSeen >= PUBLIC_BOT_INACTIVE_TTL) {
        changed = true; // Bot publik non-resmi tidak aktif >= 15 hari: otomatis hapus.
        continue;
      }
      kept.push({ item, b, key, online, isOfficial });
    }
  }
  if (changed) savePublicBots(kept.map((x) => x.item));
  const mapped = await Promise.all(kept.map(async ({ item, b, key, online, isOfficial }) => {
    const [st, avatar] = await Promise.all([
      online ? getLiveGroupStats(b, key) : Promise.resolve({ groups: 0, members: 0 }),
      getLiveBotAvatar(b, key, item.userId, item.phone, item),
    ]);
    const uSet = item.userId ? U.getSettings(item.userId) : {};
    const prefixMode = uSet.prefixMode || "multi";
    const rawPref = uSet.prefixChars;
    const prefixChars = Array.isArray(rawPref)
      ? rawPref.filter(Boolean)
      : (typeof rawPref === "string" && rawPref.trim().length ? [...rawPref.trim()] : [item.prefix || "."]);
    const country = detectCountryOfPhone(item.phone);
    const uptimeMs = online && b && (b.connectedAt || b.startedAt) ? Math.max(0, now - (b.connectedAt || b.startedAt)) : 0;
    const offlineHits = Number(item.offlineHits || 0);
    const reconnects = Number(b?.metrics?.reconnects || 0);
    const errors = Number(b?.metrics?.errors || 0);
    const isRestricted = !!(b && (b.disconnectCode === 403 || /ban|blocked|restricted|forbidden/i.test(String(b.disconnectReason || ""))));
    // Kestabilan real-time (bisa naik saat uptime stabil, turun saat reconnect/error/offline/banned).
    const uptimeBonus = Math.min(10, Math.floor(uptimeMs / 60_000)); // +1% per menit online stabil (maks +10%)
    let stabilityScore = isRestricted
      ? 10
      : (online
        ? 90 + uptimeBonus - Math.min(35, reconnects * 3 + errors * 2 + offlineHits * 4)
        : Math.max(10, 55 - Math.min(45, offlineHits * 6 + reconnects * 2)));
    stabilityScore = Math.max(10, Math.min(100, Math.round(stabilityScore)));
    const rMap = item.ratings && typeof item.ratings === "object" ? item.ratings : {};
    const rVals = Object.values(rMap).map(Number).filter((v) => v >= 1 && v <= 5);
    const ratingCount = rVals.length;
    const rating = ratingCount ? Number((rVals.reduce((a, b) => a + b, 0) / ratingCount).toFixed(1)) : 0;
    const myVoterKey = me ? `u:${me}` : `ip:${String(req.ip || "").replace(/[^a-f0-9.:]/gi, "")}`;
    const myRating = Number(rMap[myVoterKey] || 0);
    return {
      id: item.id,
      name: item.name,
      phone: item.phone,
      slot: item.slot || "main",
      prefix: prefixChars[0] || ".",
      prefixMode,
      prefixChars,
      country,
      ownerName: isOfficial ? "Tim Resmi AyaSoft" : (item.ownerName || "User AyaSoft"),
      isOfficial,
      avatar,
      online,
      groups: st.groups,
      members: st.members,
      uptimeMs,
      offlineHits,
      stabilityScore,
      rating,
      ratingCount,
      myRating,
      createdAt: item.createdAt || now,
      canDelete: !!(isAdm || (me && item.userId === me)),
    };
  }));
  mapped.sort((a, b) => (b.online - a.online) || (b.rating - a.rating) || (b.ratingCount - a.ratingCount) || (b.groups - a.groups) || (b.members - a.members) || (b.createdAt - a.createdAt));
  mapped.forEach((item, idx) => {
    if (idx === 0 && (item.groups > 0 || item.online)) item.tag = "Terpopuler";
    else if (item.groups >= 5) item.tag = "Aktif";
    else item.tag = "";
  });
  const activeRaw = kept.map((x) => x.item);
  const myBots = me ? linkedBotsOf(me).map((mb) => ({
    ...mb,
    published: activeRaw.some((x) => x.phone === mb.phone),
  })) : [];
  res.json({ bots: mapped, myBots, loggedIn: !!me, ts: now });
});
app.post("/api/public-bots/join-random", async (req, res) => {
  const raw = String(req.body?.link || "").trim();
  const m = raw.match(/(?:chat\.whatsapp\.com\/)?([A-Za-z0-9]{15,30})/);
  if (!m) return res.status(400).json({ error: "Link undangan grup WhatsApp tidak valid." });
  const now = Date.now();
  const list = readPublicBots();
  const candidates = [];
  for (const item of list) {
    const { b, key } = findRunningBot(item);
    if (!b || b.state !== "online" || !b.sock?.groupAcceptInvite) continue;
    const ownerUser = item.userId ? auth.findUserById(item.userId) : null;
    const isOfficial = !!(ownerUser && ownerUser.role === "admin");
    const uptimeMs = (b.connectedAt || b.startedAt) ? Math.max(0, now - (b.connectedAt || b.startedAt)) : 0;
    const offlineHits = Number(item.offlineHits || 0);
    let stabilityScore = 84 + (isOfficial ? 12 : 0) + Math.min(12, Math.floor(uptimeMs / 3_600_000)) - Math.min(35, offlineHits * 5);
    if (offlineHits === 0) stabilityScore = Math.max(stabilityScore, isOfficial ? 99 : 95);
    stabilityScore = Math.max(10, Math.min(99, stabilityScore));
    const cached = liveGroupStatsCache.get(key);
    const groups = cached ? cached.groups : 0;
    const members = cached ? cached.members : 0;
    // Skor prioritas: resmi + stabilitas tinggi (jarang logout) + populer
    const rankScore = (isOfficial ? 40 : 0) + stabilityScore + Math.min(30, groups * 2) + Math.min(20, Math.floor(members / 50));
    candidates.push({ item, b, key, isOfficial, stabilityScore, rankScore });
  }
  if (!candidates.length) {
    return res.status(503).json({ error: "Belum ada bot yang sedang online saat ini. Coba lagi sebentar." });
  }
  candidates.sort((a, b) => b.rankScore - a.rankScore);
  // Pilih salah satu dari top 3 terbaik (kalau ada banyak) agar beban merata, namun tetap aman & stabil
  const topPool = candidates.slice(0, Math.min(3, candidates.length));
  const firstIdx = Math.floor(Math.random() * topPool.length);
  const ordered = [topPool[firstIdx], ...candidates.filter((c) => c !== topPool[firstIdx])];
  let lastErr = null;
  for (const c of ordered.slice(0, 4)) {
    try {
      const jid = await c.b.sock.groupAcceptInvite(m[1]);
      liveGroupStatsCache.delete(c.key);
      return res.json({
        ok: true,
        jid: jid || "",
        bot: {
          id: c.item.id,
          name: c.item.name,
          phone: c.item.phone,
          isOfficial: c.isOfficial,
          stabilityScore: c.stabilityScore,
        },
      });
    } catch (err) {
      lastErr = err;
    }
  }
  res.status(400).json({ error: lastErr?.message || "Gagal memasukkan bot ke grup. Pastikan link masih aktif." });
});
app.post("/api/public-bots/:id/rate", (req, res) => {
  const stars = Math.round(Number(req.body?.stars || 0));
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return res.status(400).json({ error: "Rating harus antara 1 sampai 5 bintang." });
  }
  const list = readPublicBots();
  const item = list.find((x) => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Bot tidak ditemukan." });
  const me = auth.userIdFromRequest(req);
  const voterKey = me ? `u:${me}` : `ip:${String(req.ip || "").replace(/[^a-f0-9.:]/gi, "")}`;
  item.ratings = item.ratings && typeof item.ratings === "object" ? item.ratings : {};
  item.ratings[voterKey] = stars;
  savePublicBots(list);
  const vals = Object.values(item.ratings).map(Number).filter((v) => v >= 1 && v <= 5);
  const avg = vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
  res.json({ ok: true, rating: avg, ratingCount: vals.length, myRating: stars });
});
app.post("/api/public-bots/:id/join-group", async (req, res) => {
  const list = readPublicBots();
  const item = list.find((x) => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Bot publik tidak ditemukan." });
  const { b, key } = findRunningBot(item);
  if (!b || b.state !== "online" || !b.sock?.groupAcceptInvite) {
    return res.status(503).json({ error: "Bot sedang offline. Coba lagi saat bot online." });
  }
  const raw = String(req.body?.link || "").trim();
  const m = raw.match(/(?:chat\.whatsapp\.com\/)?([A-Za-z0-9]{15,30})/);
  if (!m) return res.status(400).json({ error: "Link undangan grup WhatsApp tidak valid." });
  try {
    const jid = await b.sock.groupAcceptInvite(m[1]);
    liveGroupStatsCache.delete(key); // Segarkan statistik grup langsung
    res.json({ ok: true, jid: jid || "" });
  } catch (err) {
    res.status(400).json({ error: err.message || "Gagal memasukkan bot ke grup. Pastikan link masih aktif." });
  }
});
app.post("/api/public-bots", auth.requireAuth, (req, res) => {
  const user = auth.findUserById(req.userId);
  if (!user) return res.status(401).json({ error: "Silakan login terlebih dahulu." });
  const slot = String(req.body?.slot || "main");
  const mine = linkedBotsOf(user.id).find((x) => x.slot === slot || x.phone === String(req.body?.phone || "").replace(/\D/g, ""));
  if (!mine) return res.status(400).json({ error: "Bot belum tertaut. Tautkan nomor WhatsApp di Dashboard atau Bot Tambahan terlebih dahulu." });
  const list = readPublicBots();
  const now = Date.now();
  const idx = list.findIndex((x) => x.phone === mine.phone);
  if (idx >= 0 && list[idx].userId !== user.id && user.role !== "admin") {
    return res.status(409).json({ error: "Nomor bot ini sudah dipublikasikan oleh pengguna lain." });
  }
  const prev = idx >= 0 ? list[idx] : {};
  const entry = {
    id: prev.id || "pb_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    userId: user.id,
    ownerName: user.name || "User AyaSoft",
    slot: mine.slot,
    name: mine.name,
    phone: mine.phone,
    prefix: mine.prefix,
    uses: Number(prev.uses || 0),
    likes: Number(prev.likes || 0),
    likedBy: Array.isArray(prev.likedBy) ? prev.likedBy : [],
    createdAt: prev.createdAt || now,
    updatedAt: now,
  };
  if (idx >= 0) list[idx] = entry;
  else list.unshift(entry);
  savePublicBots(list);
  res.json({ ok: true, bot: entry });
});
app.post("/api/public-bots/:id/use", (req, res) => {
  const list = readPublicBots();
  const item = list.find((x) => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Bot tidak ditemukan." });
  item.uses = Number(item.uses || 0) + 1;
  savePublicBots(list);
  res.json({ ok: true, uses: item.uses });
});
app.post("/api/public-bots/:id/like", auth.requireAuth, (req, res) => {
  const list = readPublicBots();
  const item = list.find((x) => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Bot tidak ditemukan." });
  if (!Array.isArray(item.likedBy)) item.likedBy = [];
  const i = item.likedBy.indexOf(req.userId);
  let liked = false;
  if (i >= 0) item.likedBy.splice(i, 1);
  else { item.likedBy.push(req.userId); liked = true; }
  item.likes = item.likedBy.length;
  savePublicBots(list);
  res.json({ ok: true, likes: item.likes, liked });
});
app.delete("/api/public-bots/:id", auth.requireAuth, (req, res) => {
  const user = auth.findUserById(req.userId);
  if (!user) return res.status(401).json({ error: "Silakan login terlebih dahulu." });
  const list = readPublicBots();
  const idx = list.findIndex((x) => x.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: "Data bot tidak ditemukan." });
  if (list[idx].userId !== user.id && user.role !== "admin") {
    return res.status(403).json({ error: "Kamu tidak berhak menghapus publikasi ini." });
  }
  list.splice(idx, 1);
  savePublicBots(list);
  res.json({ ok: true });
});

app.get("/api/public/developer", (req, res) => {
  try {
    let allowDraft = false;
    if (req.query.preview === "1") {
      const tok = auth.getToken ? auth.getToken(req) : null;
      const uid = tok && auth.verifyToken ? auth.verifyToken(tok) : null;
      const u = uid ? auth.findUserById(uid) : null;
      if (u && u.role === "admin") allowDraft = true;
    }
    res.json({ ok: true, ...devStore.getPublicData(allowDraft) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Gagal memuat data developer." });
  }
});

// ---------- Manajemen Developer (khusus admin) ----------
admin.get("/developer", (_req, res) => {
  try {
    res.json({ ok: true, ...devStore.getAdminData() });
  } catch (err) {
    res.status(500).json({ error: err.message || "Gagal memuat data developer." });
  }
});
admin.put("/developer/profile", (req, res) => {
  try {
    const profile = devStore.updateProfile(req.body || {});
    audit(req, "dev-profile", profile.name);
    res.json({ ok: true, profile });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/stats", (req, res) => {
  try {
    const stats = devStore.updateStats(req.body || {});
    audit(req, "dev-stats", "update statistik");
    res.json({ ok: true, stats });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/projects", (req, res) => {
  try {
    const project = devStore.upsertProject(null, req.body || {});
    audit(req, "dev-project-add", project.name);
    res.json({ ok: true, project });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/projects/:id", (req, res) => {
  try {
    const project = devStore.upsertProject(req.params.id, req.body || {});
    audit(req, "dev-project-edit", project.name);
    res.json({ ok: true, project });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/projects/:id/archive", (req, res) => {
  try {
    const project = devStore.archiveProject(req.params.id);
    audit(req, "dev-project-archive", project.name);
    res.json({ ok: true, project });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/technologies", (req, res) => {
  try {
    const technology = devStore.upsertTechnology(null, req.body || {});
    audit(req, "dev-tech-add", technology.name);
    res.json({ ok: true, technology });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/technologies/:id", (req, res) => {
  try {
    const technology = devStore.upsertTechnology(req.params.id, req.body || {});
    audit(req, "dev-tech-edit", technology.name);
    res.json({ ok: true, technology });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.delete("/developer/technologies/:id", (req, res) => {
  try {
    devStore.deleteTechnology(req.params.id);
    audit(req, "dev-tech-del", req.params.id);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/changelogs", (req, res) => {
  try {
    const changelog = devStore.upsertChangelog(null, req.body || {});
    audit(req, "dev-changelog-add", `${changelog.version} ${changelog.title}`);
    res.json({ ok: true, changelog });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/changelogs/:id", (req, res) => {
  try {
    const changelog = devStore.upsertChangelog(req.params.id, req.body || {});
    audit(req, "dev-changelog-edit", `${changelog.version} ${changelog.title}`);
    res.json({ ok: true, changelog });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/changelogs/:id/archive", (req, res) => {
  try {
    const changelog = devStore.archiveChangelog(req.params.id);
    audit(req, "dev-changelog-archive", changelog.version);
    res.json({ ok: true, changelog });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/contacts", (req, res) => {
  try {
    const contacts = devStore.updateContacts(req.body || {});
    audit(req, "dev-contacts", "update kontak");
    res.json({ ok: true, contacts });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.post("/developer/docs", (req, res) => {
  try {
    const doc = devStore.upsertDoc(null, req.body || {});
    audit(req, "dev-doc-add", doc.title);
    res.json({ ok: true, doc });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/docs/:id", (req, res) => {
  try {
    const doc = devStore.upsertDoc(req.params.id, req.body || {});
    audit(req, "dev-doc-edit", doc.title);
    res.json({ ok: true, doc });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.delete("/developer/docs/:id", (req, res) => {
  try {
    devStore.deleteDoc(req.params.id);
    audit(req, "dev-doc-del", req.params.id);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});
admin.put("/developer/publication", (req, res) => {
  try {
    const publication = devStore.updatePublication(req.body || {});
    audit(req, "dev-publication", "update publikasi");
    res.json({ ok: true, publication });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

require("./customscript").adminRoutes(admin, { audit });
app.use("/api/admin", admin);

// Hentikan bot milik user yang masa aksesnya sudah habis saat sedang berjalan.
setInterval(() => {
  for (const b of bots.values()) {
    if (b.state === "offline") continue;
    const user = auth.findUserById(b.userId);
    if (!user || !auth.getAccess(user).active) {
      b.log(EXPIRED_MSG, "err");
      b.stop();
    } else if (mod.getUserBan(user.id)) {
      b.log("Bot dibanned admin, bot dihentikan.", "err");
      b.stop();
    }
  }
  // Ban sementara yang sudah lewat tidak perlu tindakan: getUserBan mengabaikannya otomatis.
}, 60 * 1000);

// Nyalakan lagi bot yang sedang berjalan sebelum server dimatikan/restart.
// Hanya untuk user yang masih punya akses aktif dan sudah pernah tertaut (ada creds.json).
function restoreBots() {
  const root = path.join(require("./config").DATA_DIR, "users");
  if (!fs.existsSync(root)) return;
  let delay = 0;
  for (const uid of fs.readdirSync(root)) {
    if (!U.getRunning(uid)) continue;
    const user = auth.findUserById(uid);
    if (!user || !auth.getAccess(user).active || mod.getUserBan(uid)) continue;
    if (!fs.existsSync(path.join(SESSIONS_ROOT, uid, "creds.json"))) continue;
    const b = botFor(uid);
    setTimeout(() => {
      console.log(`Menyalakan ulang bot user ${user.email}`);
      b.start().catch((e) => b.fail(e));
    }, delay);
    delay += 2000; // jeda agar tidak menyambung bersamaan
  }
  // Sesi WhatsApp tambahan yang sudah tertaut ikut dinyalakan lagi.
  for (const uid of fs.readdirSync(root)) {
    const dir = path.join(SESSIONS_ROOT, uid, "extra");
    if (!fs.existsSync(dir)) continue;
    const user = auth.findUserById(uid);
    if (!user || !auth.getAccess(user).active || mod.getUserBan(uid)) continue;
    for (const slot of fs.readdirSync(dir)) {
      if (!fs.existsSync(path.join(dir, slot, "creds.json"))) continue;
      const eb = new Bot(uid, slot);
      eb.wanted = true;
      extraBots.set(`${uid}:${slot}`, eb);
      setTimeout(() => eb.connect().catch((e) => eb.fail(e)), delay);
      delay += 2000;
    }
  }
  require("./multibot").restore(); // bot Telegram dan Discord yang sebelumnya aktif
}

// Cadangan otomatis. BACKUP_HOURS=0 untuk mematikan.
const BACKUP_HOURS = parseFloat(process.env.BACKUP_HOURS ?? "24");
if (BACKUP_HOURS > 0) {
  try { backupNow(); } catch (err) { console.error("Cadangan gagal:", err.message); }
  setInterval(() => {
    try { backupNow(); } catch (err) { console.error("Cadangan gagal:", err.message); }
  }, BACKUP_HOURS * 60 * 60 * 1000);
}

// Tutup koneksi WhatsApp dengan rapi. Status "jalan" tetap disimpan agar bot nyala lagi nanti.
function shutdown(sig) {
  console.log(`Menerima ${sig}, menutup server…`);
  for (const b of [...bots.values(), ...extraBots.values()]) {
    b.wanted = false;
    try { b.sock?.end(undefined); } catch (_) {}
  }
  try { require("./multibot").stopAll(); } catch (_) {}
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// Setup admin tanpa console: buat file "admin-setup.txt" di folder data (ayasoft-data) berisi email
// akun yang sudah didaftarkan. Saat server start, akun itu dijadikan admin lalu file dihapus.
function applyAdminSetupFile() {
  const file = path.join(DATA_DIR, "admin-setup.txt");
  if (!fs.existsSync(file)) return;
  const email = fs.readFileSync(file, "utf8").trim().toLowerCase();
  const user = auth.listUsers().find((x) => String(x.email || "").toLowerCase() === email);
  if (!user) {
    console.warn(`[AyaSoft] admin-setup.txt: akun ${email} belum terdaftar. Daftar dulu di register.html, lalu restart panel.`);
    return;
  }
  auth.updateUser(user.id, (x) => { x.role = "admin"; });
  fs.rmSync(file, { force: true });
  console.log(`[AyaSoft] ${email} dijadikan admin lewat admin-setup.txt.`);
}

// Custom 404 handler (API returns JSON; web routes render public/404.html)
app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ ok: false, error: "Endpoint tidak ditemukan." });
  res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

app.listen(PORT, () => {
  console.log(`AyaSoft backend jalan di http://localhost:${PORT}`);
  applyAdminSetupFile();
  restoreBots();
  // Email pengingat masa aktif (3 hari, 1 hari, expired). Isi backend/mail-config.json agar aktif.
  try {
    require("./expiryemail").start({ dataDir: DATA_DIR, getUsers: () => auth.listUsers(), getAccess: (u, p) => auth.getAccess(u, p) });
  } catch (e) { console.error("[expiryemail]", e.message); }
});
