const os = require("os");
const config = require("./config");
const fs = require("fs");
const path = require("path");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers
} = require("@whiskeysockets/baileys");
const fb = require("./feedback");
const { handleGroupParticipantsUpdate } = require("./group");

const SUB_DIR = path.join(__dirname, "sub_sessions");
if (!fs.existsSync(SUB_DIR)) fs.mkdirSync(SUB_DIR, { recursive: true });

function formatShortUptime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${d}h ${h}j ${m}m`;
}

function buildConnectedMessage() {
  const vpsUptime = formatShortUptime(os.uptime());
  const botUptime = formatShortUptime(process.uptime());
  const now = new Date();
  const waktu = now.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false
  });
  const totalRam = Math.round(os.totalmem() / 1024 / 1024);
  const usedRam = Math.round((os.totalmem() - os.freemem()) / 1024 / 1024);
  const botRam = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const cpuLoad = Math.min(100, (os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100).toFixed(1);
  const webUrl = config.websiteUrl || "https://ayasoft.my.id";
  return (
    `🟢 *BOT TERHUBUNG*\n\n` +
    `⏱️ *Uptime VPS:* 🕒 ${vpsUptime}\n` +
    `📅 *Waktu:* ${waktu}\n` +
    `📊 CPU: ${cpuLoad}% | RAM: ${usedRam}/${totalRam}MB\n` +
    `🤖 *Uptime Bot:* ${botUptime}\n` +
    `💾 *RAM Bot:* ${botRam}MB\n\n` +
    `*LINK WEBSITE :* ${webUrl}\n\n` +
    `Ketik *.menu* untuk daftar perintah.`
  );
}

const _waGroupMetaCache = new Map();
async function cachedGroupMetadata(jid) {
  const hit = _waGroupMetaCache.get(jid);
  if (hit && Date.now() - hit.at < 60000) return hit.meta;
  return undefined;
}
const msgRetryCounterCache = {
  _m: new Map(),
  get(k) { return this._m.get(k); },
  set(k, v) {
    this._m.set(k, v);
    if (this._m.size > 500) this._m.delete(this._m.keys().next().value);
  },
  del(k) { this._m.delete(k); },
  flushAll() { this._m.clear(); }
};
const recentSentMessages = new Map();
function rememberSentMessage(res) {
  if (res?.key?.id && res?.message) {
    recentSentMessages.set(res.key.id, res.message);
    if (recentSentMessages.size > 300) recentSentMessages.delete(recentSentMessages.keys().next().value);
  }
}
async function getMessageFromStore(key) {
  return (key?.id && recentSentMessages.get(key.id)) || undefined;
}

const subBots = new Map(); // num -> { sock, status, dir }
const logger = pino({ level: "silent" });

async function startSubBot(num, notifySock, notifyJid, quotedMsg, handleMessageFn) {
  const dir = path.join(SUB_DIR, num);
  const { state, saveCreds } = await useMultiFileAuthState(dir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: false,
    browser: Browsers.macOS("Safari"),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
    keepAliveIntervalMs: 25000,
    msgRetryCounterCache,
    getMessage: getMessageFromStore,
    markOnlineOnConnect: true,
    defaultQueryTimeoutMs: 60000,
    shouldSyncHistoryMessage: () => false,
    keepAliveIntervalMs: 25000
  });

  subBots.set(num, { sock, status: "starting", dir });

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      if (!subBots.has(num)) return;
      try {
        const code = await sock.requestPairingCode(num);
        const formatted = code?.match(/.{1,4}/g)?.join("-") || code;
        subBots.get(num).status = "pairing";
        await notifySock.sendMessage(
          notifyJid,
          {
            text:
              `*Kode Pairing Bot #2 (${num})*\n\n` +
              `Kode: *${formatted}*\n\n` +
              `_Masukkan di WhatsApp → Perangkat Tertaut → Tautkan dengan nomor telepon._`
          },
          { quoted: quotedMsg }
        );
      } catch (err) {
        await notifySock.sendMessage(
          notifyJid,
          { text: `Gagal meminta kode pairing untuk ${num}: ${err.message}` },
          { quoted: quotedMsg }
        );
      }
    }, 3000);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect }) => {
    const entry = subBots.get(num);
    if (!entry || entry.sock !== sock) return;
    if (connection === "open") {
      entry.status = "connected";
      await notifySock.sendMessage(notifyJid, { text: buildConnectedMessage() }).catch(() => {});
    } else if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        subBots.delete(num);
        fs.rmSync(dir, { recursive: true, force: true });
        await notifySock.sendMessage(notifyJid, { text: `Sub-bot *${num}* logged out dan sesi dihapus.` }).catch(() => {});
      } else if (subBots.has(num)) {
        entry.status = "reconnecting";
        setTimeout(() => {
          if (subBots.has(num)) startSubBot(num, notifySock, notifyJid, quotedMsg, handleMessageFn).catch(() => {});
        }, 3000);
      }
    }
  });

  sock.ev.on("group-participants.update", async (u) => {
    try { await handleGroupParticipantsUpdate(sock, u); } catch {}
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const m of messages || []) {
      if (!m || !m.message || m.key.remoteJid === "status@broadcast") continue;
      try { await handleMessageFn(sock, m); } catch (e) { console.error("[SUBBOT MSG]", num, e.message); }
    }
  });
}

async function handleJadiBotCommand(sock, msg, command, args, ctxInfo, handleMessageFn) {
  const { jid, isOwner } = ctxInfo;
  const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: msg });

  if (!isOwner) return reply(fb.ownerOnly);

  if (command === "listbot") {
    if (!subBots.size) return reply("Belum ada sub-bot aktif. Tambah dengan `.jadibot 628xxx`.");
    const lines = [...subBots.entries()].map(([n, info], i) => `${i + 1}. ${n} — *${info.status}*`).join("\n");
    return reply(`*Daftar Sub-Bot (${subBots.size})*\n\n${lines}`);
  }

  if (command === "stopbot") {
    const num = (args[0] || "").replace(/[^0-9]/g, "");
    if (!num) return reply("Masukkan nomor sub-bot. Contoh: `.stopbot 628xxx`");
    const entry = subBots.get(num);
    if (!entry) return reply(`Sub-bot ${num} tidak ditemukan.`);
    subBots.delete(num);
    try { entry.sock.ev.removeAllListeners(); } catch {}
    try { entry.sock.end(undefined); } catch {}
    fs.rmSync(entry.dir, { recursive: true, force: true });
    return reply(`Sub-bot *${num}* dimatikan dan sesinya telah dihapus.`);
  }

  if (command === "jadibot") {
    const num = (args[0] || "").replace(/[^0-9]/g, "");
    if (num.length < 10) return reply("Masukkan nomor WhatsApp valid (format internasional).\nContoh: `.jadibot 6281234567890`");
    if (subBots.size >= 2) return reply("Batas maksimal sub-bot sementara adalah 2 agar RAM 1 GB tetap stabil.");
    if (subBots.has(num)) return reply(`Sub-bot ${num} sudah berjalan. Gunakan \`.stopbot ${num}\` untuk menghentikan.`);
    await reply(`Menyiapkan sub-bot *${num}*, tunggu kode pairing...`);
    await startSubBot(num, sock, jid, msg, handleMessageFn);
    return true;
  }
}


async function autoStartSubBots(notifySock, handleMessageFn) {
  if (!fs.existsSync(SUB_DIR)) return;
  const dirs = fs.readdirSync(SUB_DIR).filter((d) => {
    const p = path.join(SUB_DIR, d, "creds.json");
    return fs.existsSync(p);
  });
  for (const num of dirs) {
    if (subBots.has(num)) continue;
    console.log(`[JADIBOT] Auto-reconnect sub-bot ${num}...`);
    startSubBot(num, notifySock, `${num}@s.whatsapp.net`, undefined, handleMessageFn).catch((e) =>
      console.error(`[JADIBOT] Gagal auto-reconnect ${num}:`, e.message)
    );
  }
}

module.exports = { handleJadiBotCommand, autoStartSubBots };
