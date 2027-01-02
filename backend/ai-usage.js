const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");

const CONFIG_FILE = path.join(DATA_DIR, "ai-usage-config.json");
const USERS_FILE = path.join(DATA_DIR, "ai-usage-users.json");
const AUDIT_FILE = path.join(DATA_DIR, "ai-usage-audit.json");

const DEFAULT_MODELS = [
  { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B", provider: "groq", multiplier: 1, access: "FREE_PRO", active: true, maxOutputTokens: 4096, logo: "openai", tag: "Fast" },
  { id: "openrouter/free", name: "OpenRouter Auto", provider: "openrouter", multiplier: 1, access: "FREE_PRO", active: true, maxOutputTokens: 4096, logo: "openrouter", tag: "Auto" },
  { id: "nvidia/nemotron-3.5-lightning:free", name: "NVIDIA Nemotron 3.5 Lightning", provider: "openrouter", multiplier: 1, access: "FREE_PRO", active: true, maxOutputTokens: 4096, logo: "nvidia", tag: "Fast" },
  { id: "google/gemma-4-26b-a4b-it:free", name: "Google Gemma 4 26B A4B", provider: "openrouter", multiplier: 1, access: "FREE_PRO", active: true, maxOutputTokens: 4096, logo: "google", tag: "Free" },
  { id: "google/gemma-4-31b-it:free", name: "Google Gemma 4 31B", provider: "openrouter", multiplier: 1.5, access: "FREE_PRO", active: true, maxOutputTokens: 4096, logo: "google", tag: "1.5x" },
  { id: "qwen/qwen3.8-27b", name: "Qwen 3.8 27B", provider: "groq", multiplier: 2, access: "PRO", active: true, maxOutputTokens: 4096, logo: "qwen", tag: "Pro" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", name: "NVIDIA Nemotron 3 Nano Omni", provider: "openrouter", multiplier: 2, access: "PRO", active: true, maxOutputTokens: 4096, logo: "nvidia", tag: "Pro" },
  { id: "nvidia/nemotron-3.5-super-vl:free", name: "NVIDIA Nemotron 3.5 Super VL", provider: "openrouter", multiplier: 3, access: "PRO", active: true, maxOutputTokens: 4096, logo: "nvidia", tag: "Pro" },
  { id: "openai/gpt-oss-120b", name: "OpenAI GPT-OSS 120B", provider: "groq", multiplier: 4, access: "PRO", active: true, maxOutputTokens: 4096, logo: "openai", tag: "Pro" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", name: "NVIDIA Nemotron 3 Ultra", provider: "openrouter", multiplier: 5, access: "PRO", active: true, maxOutputTokens: 4096, logo: "nvidia", tag: "Pro" },
];

const DEFAULT_CONFIG = {
  freeWeeklyQuota: 150,
  pro5hQuota: 250,
  proWeeklyQuota: 1500,
  inputWeight: 1,
  outputWeight: 2,
  fiveHourMs: 5 * 60 * 60 * 1000,
  weeklyResetMs: 7 * 24 * 60 * 60 * 1000,
  timezone: "Asia/Jakarta",
  reserveCredits: 10,
  models: DEFAULT_MODELS,
};

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  return JSON.parse(JSON.stringify(fallback));
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch {}
}

function getConfig() {
  const saved = readJson(CONFIG_FILE, {});
  const cfg = { ...DEFAULT_CONFIG, ...saved };
  if (!Array.isArray(cfg.models) || !cfg.models.length) cfg.models = DEFAULT_MODELS;
  return cfg;
}

function saveConfig(next) {
  const cur = getConfig();
  const merged = { ...cur, ...next };
  writeJson(CONFIG_FILE, merged);
  return merged;
}

function addAudit(entry) {
  const list = readJson(AUDIT_FILE, []);
  list.unshift({ id: Date.now() + "-" + Math.random().toString(36).slice(2, 7), at: new Date().toISOString(), ...entry });
  if (list.length > 500) list.length = 500;
  writeJson(AUDIT_FILE, list);
}

function getAuditLogs() {
  return readJson(AUDIT_FILE, []);
}

function getAllUsersState() {
  return readJson(USERS_FILE, {});
}

function saveAllUsersState(state) {
  writeJson(USERS_FILE, state);
}

function isUserPro(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.access && user.access.status === "paid") return true;
  if (user.platforms && Object.values(user.platforms).some((p) => p && p.status === "paid")) return true;
  return false;
}

function ensureUserState(userId, isPro, cfg, now = Date.now()) {
  const all = getAllUsersState();
  let u = all[userId];
  if (!u) {
    u = {
      userId,
      plan: isPro ? "PRO" : "FREE",
      fiveHour: { remaining: cfg.pro5hQuota, used: 0, resetAt: now + cfg.fiveHourMs },
      weekly: { remaining: isPro ? cfg.proWeeklyQuota : cfg.freeWeeklyQuota, used: 0, resetAt: now + cfg.weeklyResetMs },
      totalInputTokens: 0,
      totalOutputTokens: 0,
      transactions: [],
    };
  }
  const targetPlan = isPro ? "PRO" : "FREE";
  if (u.plan !== targetPlan) {
    u.plan = targetPlan;
    if (isPro) {
      u.fiveHour = { remaining: cfg.pro5hQuota, used: 0, resetAt: now + cfg.fiveHourMs };
      u.weekly = { remaining: cfg.proWeeklyQuota, used: 0, resetAt: now + cfg.weeklyResetMs };
    } else {
      u.weekly = { remaining: cfg.freeWeeklyQuota, used: 0, resetAt: now + cfg.weeklyResetMs };
    }
  }
  // Independent resets
  if (now >= (u.weekly?.resetAt || 0)) {
    u.weekly = {
      remaining: isPro ? cfg.proWeeklyQuota : cfg.freeWeeklyQuota,
      used: 0,
      resetAt: now + cfg.weeklyResetMs,
    };
  }
  if (isPro && now >= (u.fiveHour?.resetAt || 0)) {
    u.fiveHour = {
      remaining: cfg.pro5hQuota,
      used: 0,
      resetAt: now + cfg.fiveHourMs,
    };
  }
  all[userId] = u;
  saveAllUsersState(all);
  return u;
}

function computeCredits(inputTokens, outputTokens, multiplier, cfg, durationMs = 0) {
  const inT = Math.max(0, Number(inputTokens) || 0);
  const outT = Math.max(0, Number(outputTokens) || 0);
  const mult = Math.max(0.1, Number(multiplier) || 1);
  const inW = Number(cfg.inputWeight) || 1;
  const outW = Number(cfg.outputWeight) || 2;
  const tokenCredits = Math.ceil(((inT * inW) + (outT * outW)) * mult / 1000);
  const timeBonus = Math.floor(Math.max(0, Number(durationMs) || 0) / 4000);
  return Math.max(1, tokenCredits + timeBonus);
}

function resolveActualMultiplier(requestedModelId, actualModelId, cfg) {
  const list = cfg.models || [];
  if (actualModelId) {
    const exact = list.find((m) => m.id === actualModelId);
    if (exact) return { multiplier: exact.multiplier, matchedModel: exact.id };
    const base = String(actualModelId).replace(/:free$/i, "");
    const partial = list.find((m) => m.id.replace(/:free$/i, "") === base);
    if (partial) return { multiplier: partial.multiplier, matchedModel: partial.id };
  }
  const req = list.find((m) => m.id === requestedModelId);
  return { multiplier: req ? req.multiplier : 1, matchedModel: requestedModelId };
}

function canUseModel(model, isPro) {
  if (!model || !model.active || model.access === "DISABLED") return false;
  if (model.access === "FREE_PRO") return true;
  if (model.access === "FREE") return !isPro;
  if (model.access === "PRO") return isPro;
  return false;
}

// Per-user async mutex to prevent race conditions & double deduction
const userLocks = new Map();
function withUserLock(userId, fn) {
  const prev = userLocks.get(userId) || Promise.resolve();
  const next = prev.then(fn, fn);
  userLocks.set(userId, next.catch(() => {}));
  return next;
}

// Idempotency cache (in-memory, 10 min TTL)
const idempotencyCache = new Map();
function getIdempotent(key) {
  if (!key) return null;
  const item = idempotencyCache.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) { idempotencyCache.delete(key); return null; }
  return item;
}
function setIdempotent(key, value) {
  if (!key) return;
  idempotencyCache.set(key, { ...value, expiresAt: Date.now() + 10 * 60 * 1000 });
}

async function reserveCredits(userId, isPro, modelId, requestId) {
  const idemKey = requestId ? `${userId}:${requestId}` : "";
  const cached = getIdempotent(idemKey);
  if (cached) return { ok: true, idempotent: true, cached };

  return withUserLock(userId, async () => {
    const cfg = getConfig();
    const model = (cfg.models || []).find((m) => m.id === modelId);
    if (!model || !model.active || model.access === "DISABLED") {
      return { ok: false, status: 403, error: "Model tidak tersedia atau dinonaktifkan." };
    }
    if (!canUseModel(model, isPro)) {
      return { ok: false, status: 403, error: "Model ini hanya tersedia untuk akun AI Pro." };
    }
    const u = ensureUserState(userId, isPro, cfg);
    const reserveAmt = Math.max(1, Math.min(cfg.reserveCredits || 10, isPro ? Math.min(u.fiveHour.remaining, u.weekly.remaining) : u.weekly.remaining));
    if (u.weekly.remaining <= 0) {
      return { ok: false, status: 429, error: "Kuota kredit mingguan kamu sudah habis. Tunggu hingga jadwal reset." };
    }
    if (isPro && u.fiveHour.remaining <= 0) {
      return { ok: false, status: 429, error: "Kuota kredit 5 jam AI Pro kamu sudah habis. Tunggu hingga reset 5 jam." };
    }

    const all = getAllUsersState();
    u.weekly.remaining = Math.max(0, u.weekly.remaining - reserveAmt);
    u.weekly.used += reserveAmt;
    if (isPro) {
      u.fiveHour.remaining = Math.max(0, u.fiveHour.remaining - reserveAmt);
      u.fiveHour.used += reserveAmt;
    }
    const txId = "tx_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    u.transactions.unshift({
      id: txId,
      requestId: requestId || null,
      at: new Date().toISOString(),
      modelId,
      status: "reserved",
      reserved: reserveAmt,
      credits: reserveAmt,
      inputTokens: 0,
      outputTokens: 0,
      estimated: false,
    });
    if (u.transactions.length > 100) u.transactions.length = 100;
    all[userId] = u;
    saveAllUsersState(all);
    return { ok: true, txId, reserveAmt, model, cfg };
  });
}

async function settleCredits(userId, isPro, txId, { ok, requestedModelId, actualModelId, inputTokens, outputTokens, durationMs, estimated, requestId, responsePayload }) {
  return withUserLock(userId, async () => {
    const cfg = getConfig();
    const all = getAllUsersState();
    const u = ensureUserState(userId, isPro, cfg);
    const tx = u.transactions.find((t) => t.id === txId);
    if (!tx || tx.status !== "reserved") return u;

    const reserved = tx.reserved || 0;
    if (!ok) {
      // Full refund on provider failure
      u.weekly.remaining += reserved;
      u.weekly.used = Math.max(0, u.weekly.used - reserved);
      if (isPro) {
        u.fiveHour.remaining += reserved;
        u.fiveHour.used = Math.max(0, u.fiveHour.used - reserved);
      }
      tx.status = "refunded";
      tx.credits = 0;
    } else {
      const { multiplier, matchedModel } = resolveActualMultiplier(requestedModelId, actualModelId, cfg);
      const actualCredits = computeCredits(inputTokens, outputTokens, multiplier, cfg, durationMs);
      const diff = actualCredits - reserved;
      // Adjust weekly
      u.weekly.remaining = Math.max(0, u.weekly.remaining - diff);
      u.weekly.used = Math.max(0, u.weekly.used + diff);
      // Adjust 5h for PRO
      if (isPro) {
        u.fiveHour.remaining = Math.max(0, u.fiveHour.remaining - diff);
        u.fiveHour.used = Math.max(0, u.fiveHour.used + diff);
      }
      u.totalInputTokens = (u.totalInputTokens || 0) + (Number(inputTokens) || 0);
      u.totalOutputTokens = (u.totalOutputTokens || 0) + (Number(outputTokens) || 0);
      tx.status = "settled";
      tx.actualModelId = matchedModel;
      tx.multiplier = multiplier;
      tx.credits = actualCredits;
      tx.inputTokens = Number(inputTokens) || 0;
      tx.outputTokens = Number(outputTokens) || 0;
      tx.estimated = Boolean(estimated);
    }

    all[userId] = u;
    saveAllUsersState(all);
    if (ok && requestId && responsePayload) {
      setIdempotent(`${userId}:${requestId}`, { responsePayload });
    }
    return { userState: u, tx };
  });
}

function getUsageSummary(user) {
  const cfg = getConfig();
  const pro = isUserPro(user);
  const u = ensureUserState(user.id, pro, cfg);
  const models = (cfg.models || []).map((m) => ({
    id: m.id,
    name: m.name,
    provider: m.provider,
    multiplier: m.multiplier,
    access: m.access,
    active: m.active,
    logo: m.logo || "openrouter",
    tag: m.tag || "",
    allowed: canUseModel(m, pro),
  }));
  const payload = {
    ok: true,
    plan: pro ? "PRO" : "FREE",
    weekly: {
      quota: pro ? cfg.proWeeklyQuota : cfg.freeWeeklyQuota,
      remaining: u.weekly.remaining,
      used: u.weekly.used,
      resetAt: u.weekly.resetAt,
    },
    models,
  };
  if (pro) {
    payload.fiveHour = {
      quota: cfg.pro5hQuota,
      remaining: u.fiveHour.remaining,
      used: u.fiveHour.used,
      resetAt: u.fiveHour.resetAt,
    };
  }
  return payload;
}

module.exports = {
  getConfig,
  saveConfig,
  addAudit,
  getAuditLogs,
  getAllUsersState,
  saveAllUsersState,
  isUserPro,
  ensureUserState,
  computeCredits,
  resolveActualMultiplier,
  canUseModel,
  reserveCredits,
  settleCredits,
  getUsageSummary,
};
