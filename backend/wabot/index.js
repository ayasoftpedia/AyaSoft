// Filter noisy libsignal session rotation logs
for (const fn of ["log", "info", "warn"]) {
  const orig = console[fn].bind(console);
  console[fn] = (...args) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    if (first.startsWith("Closing session:") || first.startsWith("Closing stale open session")) return;
    orig(...args);
  };
}

process.on("uncaughtException", (err) => console.error("[UNCAUGHT]", err?.message || err));
process.on("unhandledRejection", (err) => console.error("[REJECTION]", err?.message || err));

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

const config = require("./config");
const fb = require("./feedback");
const handleMessage = require("./handler");
const { autoStartSubBots } = require("./jadibot");
const { checkAndPostAutoUpdate } = require("./channel_updater");
const { handleGroupParticipantsUpdate } = require("./group");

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

const SESSION_DIR = path.join(__dirname, "session");
const PAIRING_FILE = path.join(__dirname, "pairing_code.txt");
const QR_FILE = path.join(__dirname, "qr_code.txt");
const AUTH_STATE_FILE = path.join(__dirname, "auth_state.json");
const logger = pino({ level: "silent" });

function writeAuthState(patch) {
  const payload = {
    loginMethod: (config.loginMethod || "pairing").toLowerCase(),
    status: "idle",
    qr: null,
    pairingCode: null,
    updatedAt: new Date().toISOString(),
    ...patch
  };
  try {
    fs.writeFileSync(AUTH_STATE_FILE, JSON.stringify(payload, null, 2), "utf8");
  } catch {}
}

let activeSock = null;
let pairingRequested = false;

async function startBot(overrideMethod) {
  const method = (overrideMethod || config.loginMethod || "pairing").toLowerCase() === "qr" ? "qr" : "pairing";
  config.loginMethod = method;
  pairingRequested = false;

  // Matikan socket lama jika sedang ganti metode (QR <-> Pairing) agar tidak bertabrakan
  if (activeSock) {
    try { activeSock.ev.removeAllListeners(); } catch {}
    try { activeSock.end(undefined); } catch {}
    activeSock = null;
  }

  // Bersihkan file metode lawan supaya selalu eksklusif
  if (method === "qr") {
    if (fs.existsSync(PAIRING_FILE)) try { fs.unlinkSync(PAIRING_FILE); } catch {}
  } else {
    if (fs.existsSync(QR_FILE)) try { fs.unlinkSync(QR_FILE); } catch {}
  }

  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    // QR hanya aktif jika method === "qr"; saat "pairing", QR dimatikan total
    printQRInTerminal: method === "qr",
    browser: Browsers.macOS("Safari"),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    keepAliveIntervalMs: 25000,
    msgRetryCounterCache,
    getMessage: getMessageFromStore,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    retryRequestDelayMs: 500
  });

  activeSock = sock;

  // Mode PAIRING (QR mati total)
  if (method === "pairing" && !sock.authState.creds.registered) {
    const rawNumber = (config.pairingNumber || "").replace(/[^0-9]/g, "");
    if (!rawNumber) {
      console.log("[PAIRING] pairingNumber di config.js masih kosong.");
      writeAuthState({ status: "waiting_number", qr: null, pairingCode: null });
    } else if (!pairingRequested) {
      pairingRequested = true;
      setTimeout(async () => {
        if (config.loginMethod !== "pairing" || sock !== activeSock) return;
        try {
          const code = await sock.requestPairingCode(rawNumber);
          const formatted = code?.match(/.{1,4}/g)?.join("-") || code;
          console.log("========================================");
          console.log("KODE PAIRING WA :", formatted);
          console.log("NOMOR           :", rawNumber);
          console.log("========================================");
          fs.writeFileSync(PAIRING_FILE, `CODE=${formatted}\nNUMBER=${rawNumber}\nTIME=${new Date().toISOString()}\n`, "utf8");
          writeAuthState({ status: "pairing", qr: null, pairingCode: formatted });
        } catch (err) {
          console.error("[PAIRING] Gagal meminta kode pairing:", err.message);
          writeAuthState({ status: "error", error: err.message });
        }
      }, 3000);
    }
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (sock !== activeSock) return;

    // Mode QR (Pairing mati total)
    if (qr && method === "qr") {
      fs.writeFileSync(QR_FILE, qr, "utf8");
      writeAuthState({ status: "qr", qr, pairingCode: null });
      console.log("[QR] Kode QR baru siap dipindai (tersimpan di qr_code.txt & auth_state.json).");
    }

    if (connection === "open") {
      console.log(`[BOT] ${config.botName} terhubung ke WhatsApp (metode: ${method}).`);
      if (fs.existsSync(QR_FILE)) try { fs.unlinkSync(QR_FILE); } catch {}
      writeAuthState({ status: "connected", qr: null, pairingCode: null });
      autoStartSubBots(sock, handleMessage).catch(() => {});
      setTimeout(() => checkAndPostAutoUpdate(sock).catch(() => {}), 5000);
    } else if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(`[BOT] Koneksi terputus (code: ${statusCode}). Reconnect: ${shouldReconnect}`);
      writeAuthState({ status: "disconnected", code: statusCode });
      if (shouldReconnect) {
        try { sock.ev.removeAllListeners(); } catch {}
        try { sock.ws?.close(); } catch {}
        setTimeout(() => startBot(config.loginMethod), 3000);
      } else {
        console.log("[BOT] Session logged out. Hapus folder session/ untuk tautkan ulang.");
      }
    }
  });

  sock.ev.on("call", async (calls) => {
    if (!config.rejectCall) return;
    for (const c of calls) {
      if (c.status === "offer") {
        try { await sock.rejectCall(c.id, c.from); await sock.sendMessage(c.from, { text: fb.rejectCall }); } catch {}
      }
    }
  });

  sock.ev.on("group-participants.update", async (update) => {
    try {
      await handleGroupParticipantsUpdate(sock, update);
    } catch (err) {
      console.error("[GROUP EVENT]", err.message);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages || []) {
      if (!msg || !msg.message || msg.key.remoteJid === "status@broadcast") continue;
      try {
        await handleMessage(sock, msg);
      } catch (err) {
        console.error("[HANDLER ERROR]", err);
      }
    }
  });
}

startBot().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});


function gracefulExit(sig) {
  console.log(`[BOT] Menerima ${sig}, menutup koneksi dengan rapi...`);
  if (activeSock) {
    try { activeSock.ev.removeAllListeners(); } catch {}
    try { activeSock.ws?.close(); } catch {}
  }
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", () => gracefulExit("SIGINT"));
process.on("SIGTERM", () => gracefulExit("SIGTERM"));

module.exports = { startBot };
