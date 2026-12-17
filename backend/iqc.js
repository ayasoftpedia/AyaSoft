// Renderer iPhone Quote Chat (iQC) menggunakan build asli 3scode/iqc-generator
// yang dirender lewat Puppeteer (headless Chromium) dari halaman /iqc/export.
// Browser otomatis ditutup setelah idle agar hemat RAM di panel hosting.

const IDLE_MS = 5 * 60 * 1000;
let browserPromise = null;
let idleTimer = null;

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
    const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH || undefined;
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

  const browser = await getBrowser();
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
