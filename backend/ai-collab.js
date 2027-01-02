const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DATA_DIR } = require("./config");

const CHATS_FILE = path.join(DATA_DIR, "ai-chats.json");
const MEMORY_FILE = path.join(DATA_DIR, "ai-project-memory.json");
const APPROVALS_FILE = path.join(DATA_DIR, "ai-approvals.json");
const CLEANUP_LOG_FILE = path.join(DATA_DIR, "ai-cleanup-log.json");

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const APPROVAL_TTL_MS = 15 * 60 * 1000;

const TOOL_REGISTRY = {
  read_project_file: { permission: "READ_ONLY", description: "Membaca isi file project" },
  list_project_files: { permission: "READ_ONLY", description: "Melihat daftar file project" },
  update_project_config: { permission: "SENSITIVE_ACTION", description: "Mengubah konfigurasi penting project", risk: "Dapat memengaruhi perilaku aplikasi." },
  delete_temp_file: { permission: "SENSITIVE_ACTION", description: "Menghapus file sementara", risk: "File yang dihapus tidak dapat dikembalikan." },
  deploy_action: { permission: "SENSITIVE_ACTION", description: "Melakukan deployment ke server produksi", risk: "Mengubah layanan yang sedang berjalan." },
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

function hashArgs(args) {
  return crypto.createHash("sha256").update(JSON.stringify(args || {})).digest("hex");
}

// ===== PERSISTENT CHAT HISTORY (P & Q) =====
function getAllChats() {
  return readJson(CHATS_FILE, {});
}

function saveAllChats(data) {
  writeJson(CHATS_FILE, data);
}

function listUserChats(userId, query = "") {
  const all = getAllChats();
  const q = String(query || "").trim().toLowerCase();
  const list = Object.values(all).filter((c) => c && c.userId === userId);
  const filtered = q
    ? list.filter((c) => (c.title || "").toLowerCase().includes(q) || (c.preview || "").toLowerCase().includes(q))
    : list;
  filtered.sort((a, b) => (b.last_activity_at || 0) - (a.last_activity_at || 0));
  return filtered.map((c) => ({
    id: c.id,
    title: c.title || "Percakapan Baru",
    preview: c.preview || "",
    modelId: c.modelId || "",
    last_activity_at: c.last_activity_at,
    created_at: c.created_at,
    messageCount: Array.isArray(c.messages) ? c.messages.length : 0,
  }));
}

function getUserChat(userId, chatId, touch = true) {
  const all = getAllChats();
  const c = all[chatId];
  if (!c || c.userId !== userId) return null;
  if (touch) {
    c.last_activity_at = Date.now();
    all[chatId] = c;
    saveAllChats(all);
  }
  return c;
}

function saveChatTurn(userId, chatId, { userMessage, assistantMessage, modelId, creditsUsed, inputTokens, outputTokens, requestId }) {
  const all = getAllChats();
  const now = Date.now();
  let c = chatId ? all[chatId] : null;
  if (c && c.userId !== userId) return null;
  if (!c) {
    const id = chatId || ("chat_" + now + "_" + Math.random().toString(36).slice(2, 7));
    const autoTitle = String(userMessage || "Percakapan Baru").replace(/\s+/g, " ").trim().slice(0, 48) || "Percakapan Baru";
    c = {
      id,
      userId,
      title: autoTitle,
      preview: "",
      modelId: modelId || "",
      created_at: now,
      last_activity_at: now,
      activeTask: false,
      messages: [],
    };
  }
  // Idempotency check on requestId
  if (requestId && c.messages.some((m) => m.requestId === requestId)) {
    c.last_activity_at = now;
    all[c.id] = c;
    saveAllChats(all);
    return c;
  }
  if (userMessage) {
    c.messages.push({ role: "user", content: userMessage, timestamp: now, requestId: requestId || null });
  }
  if (assistantMessage) {
    c.messages.push({
      role: "assistant",
      content: assistantMessage,
      timestamp: Date.now(),
      modelId: modelId || "",
      creditsUsed: creditsUsed || 0,
      inputTokens: inputTokens || 0,
      outputTokens: outputTokens || 0,
      requestId: requestId ? requestId + "_ai" : null,
    });
    c.preview = String(assistantMessage).replace(/\s+/g, " ").trim().slice(0, 90);
  }
  c.modelId = modelId || c.modelId;
  c.last_activity_at = Date.now();
  all[c.id] = c;
  saveAllChats(all);
  return c;
}

function renameUserChat(userId, chatId, title) {
  const all = getAllChats();
  const c = all[chatId];
  if (!c || c.userId !== userId) return null;
  c.title = String(title || "Percakapan Baru").trim().slice(0, 80) || "Percakapan Baru";
  c.last_activity_at = Date.now();
  all[chatId] = c;
  saveAllChats(all);
  return c;
}

function deleteUserChat(userId, chatId) {
  const all = getAllChats();
  const c = all[chatId];
  if (!c || c.userId !== userId) return false;
  delete all[chatId];
  saveAllChats(all);
  return true;
}

function clearUserChats(userId) {
  const all = getAllChats();
  let removed = 0;
  for (const id of Object.keys(all)) {
    if (all[id] && all[id].userId === userId) {
      delete all[id];
      removed++;
    }
  }
  saveAllChats(all);
  return removed;
}

// ===== PROJECT MEMORY (per userId, isolated) =====
function getProjectMemory(userId) {
  const all = readJson(MEMORY_FILE, {});
  return all[userId] || { projectName: "", goal: "", techStack: "", notes: "", updatedAt: null };
}

function saveProjectMemory(userId, patch) {
  const all = readJson(MEMORY_FILE, {});
  const cur = all[userId] || {};
  all[userId] = {
    projectName: String(patch.projectName ?? cur.projectName ?? "").slice(0, 120),
    goal: String(patch.goal ?? cur.goal ?? "").slice(0, 500),
    techStack: String(patch.techStack ?? cur.techStack ?? "").slice(0, 300),
    notes: String(patch.notes ?? cur.notes ?? "").slice(0, 1000),
    updatedAt: Date.now(),
  };
  writeJson(MEMORY_FILE, all);
  return all[userId];
}

// ===== STRICT TOOL APPROVAL GATE (O) =====
function getAllApprovals() {
  return readJson(APPROVALS_FILE, {});
}

function saveAllApprovals(data) {
  writeJson(APPROVALS_FILE, data);
}

function createApprovalRequest(userId, chatId, toolName, args, summary = "") {
  const tool = TOOL_REGISTRY[toolName];
  if (!tool) return { ok: false, error: "Tool tidak terdaftar." };
  const now = Date.now();
  const id = "apr_" + now + "_" + Math.random().toString(36).slice(2, 8);
  const all = getAllApprovals();
  const record = {
    id,
    userId,
    chatId: chatId || null,
    toolName,
    permission: tool.permission,
    description: summary || tool.description,
    risk: tool.risk || "Tindakan ini memerlukan persetujuan Anda.",
    args: args || {},
    argsHash: hashArgs(args),
    status: "PENDING",
    executionStatus: "PENDING",
    executionResult: null,
    createdAt: now,
    expiresAt: now + APPROVAL_TTL_MS,
  };
  all[id] = record;
  saveAllApprovals(all);
  return { ok: true, approval: record };
}

function rejectApprovalRequest(userId, approvalId) {
  const all = getAllApprovals();
  const rec = all[approvalId];
  if (!rec) return { ok: false, status: 404, error: "Approval tidak ditemukan." };
  if (rec.userId !== userId) return { ok: false, status: 403, error: "Akses ditolak." };
  if (rec.status !== "PENDING") return { ok: false, status: 409, error: "Approval sudah diproses (" + rec.status + ")." };
  rec.status = "REJECTED";
  rec.executionStatus = "CANCELLED";
  rec.rejectedAt = Date.now();
  all[approvalId] = rec;
  saveAllApprovals(all);
  return { ok: true, approval: rec };
}

function executeApprovedAction(userId, approvalId, expectedArgs = null, executorFn = null) {
  const all = getAllApprovals();
  const rec = all[approvalId];
  if (!rec) return { ok: false, status: 404, error: "Approval tidak ditemukan." };
  if (rec.userId !== userId) return { ok: false, status: 403, error: "Approval milik pengguna lain." };
  if (rec.status !== "PENDING") return { ok: false, status: 409, error: "Approval sudah digunakan atau dibatalkan (" + rec.status + ")." };
  if (Date.now() > rec.expiresAt) {
    rec.status = "EXPIRED";
    rec.executionStatus = "CANCELLED";
    all[approvalId] = rec;
    saveAllApprovals(all);
    return { ok: false, status: 410, error: "Approval sudah kedaluwarsa." };
  }
  if (expectedArgs !== null && hashArgs(expectedArgs) !== rec.argsHash) {
    return { ok: false, status: 400, error: "Argumen tindakan telah dimodifikasi setelah persetujuan dibuat." };
  }

  rec.status = "APPROVED";
  rec.executionStatus = "EXECUTING";
  rec.approvedAt = Date.now();
  all[approvalId] = rec;
  saveAllApprovals(all);

  try {
    const result = typeof executorFn === "function"
      ? executorFn(rec.toolName, rec.args)
      : { executed: true, toolName: rec.toolName, message: "Tindakan disetujui dan dijalankan." };
    rec.executionStatus = "COMPLETED";
    rec.executionResult = result;
    all[approvalId] = rec;
    saveAllApprovals(all);
    return { ok: true, approval: rec, result };
  } catch (err) {
    rec.executionStatus = "FAILED";
    rec.executionResult = { error: err.message || "Eksekusi gagal" };
    all[approvalId] = rec;
    saveAllApprovals(all);
    return { ok: false, status: 500, error: rec.executionResult.error };
  }
}

// ===== 30-DAY AUTO CLEANUP WORKER (P & Q) =====
// ONLY deletes inactive chat history (>30 days). NEVER touches project files or source code.
function runCleanupWorker(now = Date.now()) {
  const all = getAllChats();
  const approvals = getAllApprovals();
  const protectedChatIds = new Set(
    Object.values(approvals)
      .filter((a) => a && (a.status === "PENDING" || a.executionStatus === "EXECUTING") && a.chatId)
      .map((a) => a.chatId)
  );

  let deleted = 0;
  let skippedActive = 0;
  for (const id of Object.keys(all)) {
    const c = all[id];
    if (!c) continue;
    const idleMs = now - (c.last_activity_at || c.created_at || now);
    if (idleMs >= THIRTY_DAYS_MS) {
      if (c.activeTask || protectedChatIds.has(id)) {
        skippedActive++;
        continue;
      }
      delete all[id];
      deleted++;
    }
  }
  if (deleted > 0) saveAllChats(all);
  const log = readJson(CLEANUP_LOG_FILE, []);
  log.unshift({ at: new Date(now).toISOString(), deleted, skippedActive });
  if (log.length > 100) log.length = 100;
  writeJson(CLEANUP_LOG_FILE, log);
  return { deleted, skippedActive };
}

module.exports = {
  TOOL_REGISTRY,
  THIRTY_DAYS_MS,
  listUserChats,
  getUserChat,
  saveChatTurn,
  renameUserChat,
  deleteUserChat,
  clearUserChats,
  getProjectMemory,
  saveProjectMemory,
  createApprovalRequest,
  rejectApprovalRequest,
  executeApprovedAction,
  runCleanupWorker,
};
