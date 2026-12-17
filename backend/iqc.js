// Renderer iPhone Quote Chat (iQC) menggunakan build asli 3scode/iqc-generator
// yang dirender lewat Puppeteer (headless Chromium) dari halaman /iqc/export,
// dengan auto-deteksi Chromium sistem dan fallback Sharp SVG-to-PNG jika Chrome tidak terpasang.
const fs = require("fs");
const { execFile } = require("child_process");
const sharp = require("sharp");

const IDLE_MS = 5 * 60 * 1000;
let browserPromise = null;
let idleTimer = null;
let installPromise = null;

function ensurePuppeteerChrome() {
  if (!installPromise) {
    installPromise = new Promise((resolve, reject) => {
      console.log("[iQC] Chrome belum terpasang, mengunduh Chromium Puppeteer...");
      execFile(
        process.platform === "win32" ? "npx.cmd" : "npx",
        ["puppeteer", "browsers", "install", "chrome"],
        { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            console.error("[iQC] Gagal mengunduh Chrome:", stderr || err.message);
            installPromise = null;
            return reject(err);
          }
          console.log("[iQC] Chrome Puppeteer berhasil dipasang.");
          resolve(stdout);
        }
      );
    });
  }
  return installPromise;
}

function findSystemChrome() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/snap/bin/chromium",
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return undefined;
}

function escXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text, maxChars = 28) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) { cur = w; continue; }
    if ((cur + " " + w).length <= maxChars) cur += " " + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 14);
}

async function renderIqcFallback(state) {
  const W = 880, H = 1560;
  const msg = state.messages[0]?.text || "";
  const isSent = state.messages[0]?.sender === "you";
  const lines = wrapLines(msg, 28);
  const lineH = 44;
  const bubbleW = 680;
  const bubbleH = Math.max(120, lines.length * lineH + 92);
  const bubbleX = isSent ? W - bubbleW - 56 : 56;
  const bubbleY = Math.round((H - bubbleH) / 2);
  const bubbleBg = isSent ? "#005c4b" : "#202c33";
  const batPct = Math.min(100, Math.max(1, state.battery || 85));
  const batFillW = Math.round((42 * batPct) / 100);
  const batColor = batPct <= 20 ? "#ef4444" : "#22c55e";

  const textTspans = lines
    .map((ln, i) => `<tspan x="${bubbleX + 34}" dy="${i === 0 ? 0 : lineH}">${escXml(ln)}</tspan>`)
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${escXml(state.bgColor || "#0b141a")}"/>
        <stop offset="100%" stop-color="${escXml(state.bgGradientEnd || "#111b21")}"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <!-- iOS Status Bar -->
    <text x="58" y="84" fill="#ffffff" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="700">${escXml(state.time)}</text>
    <text x="${W - 210}" y="82" fill="#d1d5db" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="600" text-anchor="end">${escXml(state.carrier)}</text>
    <!-- Battery -->
    <rect x="${W - 122}" y="54" width="54" height="28" rx="7" fill="none" stroke="#ffffff" stroke-width="3"/>
    <rect x="${W - 116}" y="60" width="${batFillW}" height="16" rx="3" fill="${batColor}"/>
    <rect x="${W - 65}" y="62" width="5" height="12" rx="2" fill="#ffffff"/>
    <!-- Chat Bubble -->
    <rect x="${bubbleX}" y="${bubbleY}" width="${bubbleW}" height="${bubbleH}" rx="28" fill="${bubbleBg}"/>
    <text x="${bubbleX + 34}" y="${bubbleY + 62}" fill="#e9edef" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="500">${textTspans}</text>
    <text x="${bubbleX + bubbleW - 30}" y="${bubbleY + bubbleH - 22}" fill="#8696a0" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" text-anchor="end">${escXml(state.time)}${isSent ? " ✓✓" : ""}</text>
    <!-- Home Indicator -->
    <rect x="${(W - 280) / 2}" y="${H - 36}" width="280" height="10" rx="5" fill="#ffffff" opacity="0.4"/>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

function defaultTime() {
  return new Date()
    .toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
    .replace(".", ":");
}

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const bp = browserPromise;
    browserPromise = null;
    if (!bp) return;
    try {
      const b = await bp;
      await b.close();
    } catch {}
  }, IDLE_MS);
  if (idleTimer.unref) idleTimer.unref();
}

async function getBrowser() {
  if (!browserPromise) {
    const puppeteer = require("puppeteer");
    const executablePath = findSystemChrome();
    browserPromise = puppeteer
      .launch({
        headless: true,
        executablePath,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--no-first-run",
          "--no-zygote",
        ],
      })
      .then((browser) => {
        browser.on("disconnected", () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  resetIdleTimer();
  return browserPromise;
}

function buildExportState(opts = {}) {
  const text = String(opts.text || opts.message || "").trim().slice(0, 500);
  const time = String(opts.time || defaultTime()).trim().slice(0, 10) || defaultTime();
  const battery = Number.isFinite(Number(opts.battery))
    ? Math.min(100, Math.max(1, Math.round(Number(opts.battery))))
    : 85;
  const carrier = String(opts.carrier || "Telkomsel").trim().slice(0, 18) || "Telkomsel";
  const senderName = String(opts.name || opts.senderName || "Aya").trim().slice(0, 30) || "Aya";
  const isSent = String(opts.type || "received").toLowerCase() === "sent";
  const layout = ["9:16", "1:1", "4:5"].includes(opts.layout) ? opts.layout : "9:16";

  return {
    messages: [{ id: "1", text, sender: isSent ? "you" : "other" }],
    senderName,
    time,
    battery,
    carrier,
    quoteMessageId: "1",
    bgType: opts.bgType === "gradient" ? "gradient" : "solid",
    bgColor: opts.bgColor || "#0b141a",
    bgGradientEnd: opts.bgGradientEnd || "#1e293b",
    bgImage: null,
    layout,
    showWifi: opts.showWifi !== "false" && opts.showWifi !== false,
    airplaneMode: opts.airplaneMode === "true" || opts.airplaneMode === true,
    showContact: opts.showContact !== "false" && opts.showContact !== false,
    chatMode: opts.chatMode === "group" ? "group" : "personal",
    groupName: opts.groupName || "Grup",
    showSenderName: opts.showSenderName === "true" || opts.showSenderName === true,
  };
}

async function renderIqc(opts = {}) {
  const state = buildExportState(opts);
  if (!state.messages[0].text) {
    throw new Error('Parameter "text" wajib diisi.');
  }

  const port = process.env.PORT || process.env.SERVER_PORT || 3000;
  const origin = `http://127.0.0.1:${port}`;
  const encoded = Buffer.from(JSON.stringify(state), "utf8").toString("base64");
  const url = `${origin}/iqc/export#${encoded}`;

  let browser;
  try {
    browser = await getBrowser();
  } catch (err) {
    if (/Could not find Chrome/i.test(String(err && err.message))) {
      try {
        await ensurePuppeteerChrome();
        browser = await getBrowser();
      } catch {
        return renderIqcFallback(state);
      }
    } else {
      return renderIqcFallback(state);
    }
  }
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 440, height: 956, deviceScaleFactor: 2 });
    await page.goto(url, { waitUntil: "networkidle0", timeout: 25000 });
    await page.waitForSelector("[data-export-root]", { timeout: 10000 });
    await page.evaluate(() => document.fonts && document.fonts.ready);

    const el = await page.$("[data-export-root]");
    const buffer = el
      ? await el.screenshot({ type: "png" })
      : await page.screenshot({ type: "png" });
    return Buffer.from(buffer);
  } finally {
    await page.close().catch(() => {});
  }
}

module.exports = { renderIqc, buildExportState };
