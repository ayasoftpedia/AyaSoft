// Pengelola bot Telegram/Discord per user: nyalakan, matikan, status, log, dan nyalakan ulang saat server start.
const fs = require("fs");
const path = require("path");
const S = require("./store");
const core = require("./core");
const { TelegramClient } = require("./telegram");
const { DiscordClient } = require("./discord");

const PLATFORMS = ["telegram", "discord"];
const runners = new Map(); // `${uid}:${platform}` -> { client, state, username, error, since, logs }

const rk = (uid, p) => `${uid}:${p}`;
const stateOf = (uid, p) => runners.get(rk(uid, p)) || { state: "offline", username: "", error: "", since: 0, logs: [] };

function status(uid, p) {
  const r = stateOf(uid, p);
  const d = S.load(uid)[p];
  return {
    hasToken: S.hasToken(uid, p),
    tokenHint: S.tokenHint(uid, p),
    enabled: !!d.enabled,
    state: r.state,
    username: r.username || "",
    error: r.error || "",
    since: r.since || 0,
    owners: d.owners || [],
    ...(p === "discord" ? { memberIntent: !!d.memberIntent } : {}),
    logs: (r.logs || []).slice(-15),
  };
}

async function start(uid, p) {
  const key = rk(uid, p);
  if (runners.get(key) && ["online", "connecting"].includes(runners.get(key).state)) throw new Error("Bot sudah berjalan.");
  const token = S.getToken(uid, p);
  if (!token) throw new Error("Token belum diisi.");
  const run = { client: null, state: "connecting", username: "", error: "", since: Date.now(), logs: [] };
  runners.set(key, run);
  const log = (text, level = "info") => { run.logs.push({ t: Date.now(), level, text: String(text).slice(0, 300) }); if (run.logs.length > 60) run.logs.shift(); };
  const onState = (state, info = {}) => {
    run.state = state;
    if (info.username) run.username = info.username;
    if (state === "error") run.error = info.error || "Terjadi kesalahan.";
    if (state === "online") { run.error = ""; run.since = Date.now(); log(`Online sebagai ${run.username}`); }
    if (state === "error") log(run.error, "err");
  };
  const handlers = {
    onState, log,
    onMessage: (msg) => core.onMessage(uid, msg),
    onJoin: (j) => core.onJoin(uid, j),
    onLeave: (l) => core.onLeave?.(uid, l),
    onInteraction: (ev) => core.onInteraction?.(uid, ev),
  };
  const client = p === "telegram"
    ? new TelegramClient(token, handlers)
    : new DiscordClient(token, { ...handlers, memberIntent: S.load(uid).discord.memberIntent });
  run.client = client;
  client.log = log;
  client.getRecentLogs = () => (run.logs || []).slice(-30);
  try {
    await client.start();
  } catch (e) {
    run.state = "error"; run.error = e.message; log(e.message, "err");
    S.load(uid)[p].enabled = false; S.save(uid);
    throw e;
  }
  S.load(uid)[p].enabled = true; S.save(uid);
}

function stop(uid, p, { keepEnabled = false } = {}) {
  const run = runners.get(rk(uid, p));
  if (run?.client) { try { run.client.stop(); } catch (_) {} }
  runners.delete(rk(uid, p));
  if (!keepEnabled) { S.load(uid)[p].enabled = false; S.save(uid); }
}

// Dipanggil saat server start: nyalakan ulang bot yang sebelumnya aktif.
function restore() {
  const root = path.join(require("../config").DATA_DIR, "users");
  if (!fs.existsSync(root)) return;
  let delay = 3000;
  for (const uid of fs.readdirSync(root)) {
    if (!fs.existsSync(path.join(root, uid, "multibot.json"))) continue;
    for (const p of PLATFORMS) {
      const d = S.load(uid)[p];
      if (!d.enabled || !d.token) continue;
      if (!core.planActive(uid, p)) continue;
      setTimeout(() => {
        console.log(`Menyalakan ulang bot ${p} user ${uid}`);
        start(uid, p).catch((e) => console.warn(`[multibot] ${p} ${uid}: ${e.message}`));
      }, delay);
      delay += 1500;
    }
  }
}

function stopAll() {
  for (const k of [...runners.keys()]) { const [uid, p] = k.split(":"); stop(uid, p, { keepEnabled: true }); }
  S.flushAll();
}

// Hentikan bot milik user yang paketnya habis atau di-ban (dicek berkala).
setInterval(() => {
  for (const k of [...runners.keys()]) {
    const [uid, p] = k.split(":");
    if (!core.planActive(uid, p)) { console.log(`[multibot] paket ${p} milik ${uid} tidak aktif, bot dihentikan`); stop(uid, p, { keepEnabled: true }); }
  }
}, 5 * 60 * 1000).unref();

module.exports = { PLATFORMS, status, start, stop, restore, stopAll };
