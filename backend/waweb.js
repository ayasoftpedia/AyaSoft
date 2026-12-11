// WhatsApp Web Backend v2 — Per-user isolated store, Baileys hooks, Message Archive, Revoke handling, Star/Pin/Mute/Archive, Settings, and SSE realtime.
const fs = require("fs");
const path = require("path");

const MAX_CHATS = 250;
const MAX_MSGS_PER_CHAT = 250;
const MAX_ARCHIVE = 500;

const cache = new Map(); // uid -> store
const sseClients = new Map(); // uid -> Set<res>
let DATA_ROOT = path.join(__dirname, "data");

function storeFile(uid) {
  return path.join(DATA_ROOT, "users", String(uid), "waweb.json");
}

function defaultStore() {
  return {
    chats: {},
    messages: {},
    statuses: [],
    channels: {},
    archive: [],
    settings: { theme: "dark", wallpaper: "default", notifications: true, sound: true },
  };
}

function loadStore(uid) {
  if (!cache.has(uid)) {
    let data = defaultStore();
    try {
      const f = storeFile(uid);
      if (fs.existsSync(f)) {
        const parsed = JSON.parse(fs.readFileSync(f, "utf8"));
        if (parsed && typeof parsed === "object") {
          data = {
            chats: parsed.chats || {},
            messages: parsed.messages || {},
            statuses: Array.isArray(parsed.statuses) ? parsed.statuses : [],
            channels: parsed.channels || {},
            archive: Array.isArray(parsed.archive) ? parsed.archive : [],
            settings: { ...defaultStore().settings, ...(parsed.settings || {}) },
          };
        }
      }
    } catch {}
    cache.set(uid, data);
  }
  return cache.get(uid);
}

const saveTimers = new Map();
function scheduleSave(uid) {
  if (saveTimers.has(uid)) return;
  saveTimers.set(uid, setTimeout(() => {
    saveTimers.delete(uid);
    try {
      const f = storeFile(uid);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const tmp = f + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(loadStore(uid)));
      fs.renameSync(tmp, f);
    } catch {}
  }, 400));
}

function emitSSE(uid, event, payload) {
  const set = sseClients.get(uid);
  if (!set || !set.size) return;
  const line = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try { res.write(line); } catch {}
  }
}

function phoneOf(jid) {
  return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

function extractMessageInfo(m) {
  const msg = m.message || {};
  // Deteksi View Once — tidak mengakses/menyimpan konten media sekali lihat
  if (msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.viewOnceMessageV2Extension) {
    return {
      type: "viewonce",
      text: "[Pesan Sekali Lihat — konten tidak diarsipkan demi privasi]",
      fileName: "",
      quoted: "",
      viewOnce: true,
    };
  }
  // Deteksi Revoke / Pesan Dihapus oleh pengirim
  if (msg.protocolMessage && (msg.protocolMessage.type === 0 || msg.protocolMessage.type === "REVOKE")) {
    return {
      type: "revoke",
      targetId: msg.protocolMessage.key?.id || "",
    };
  }

  const unwrapped = msg.ephemeralMessage?.message || msg;
  let type = "text";
  let text = "";
  let fileName = "";

  if (unwrapped.conversation) {
    text = unwrapped.conversation;
  } else if (unwrapped.extendedTextMessage) {
    text = unwrapped.extendedTextMessage.text || "";
  } else if (unwrapped.imageMessage) {
    type = "image";
    text = unwrapped.imageMessage.caption || "[Gambar]";
  } else if (unwrapped.videoMessage) {
    type = "video";
    text = unwrapped.videoMessage.caption || "[Video]";
  } else if (unwrapped.audioMessage) {
    type = "audio";
    text = unwrapped.audioMessage.ptt ? "[Pesan Suara]" : "[Audio]";
  } else if (unwrapped.documentMessage) {
    type = "document";
    fileName = unwrapped.documentMessage.fileName || "dokumen";
    text = unwrapped.documentMessage.caption || `[Dokumen: ${fileName}]`;
  } else if (unwrapped.stickerMessage) {
    type = "sticker";
    text = "[Stiker]";
  } else {
    return null;
  }

  const ctx = unwrapped.extendedTextMessage?.contextInfo
    || unwrapped.imageMessage?.contextInfo
    || unwrapped.videoMessage?.contextInfo
    || null;
  const quoted = ctx?.quotedMessage
    ? (ctx.quotedMessage.conversation || ctx.quotedMessage.extendedTextMessage?.text || "[Media]")
    : "";

  return { type, text: String(text || "").slice(0, 4000), fileName, quoted: String(quoted || "").slice(0, 200), viewOnce: false };
}

function recordMessage(uid, jid, msgObj, chatMeta = {}) {
  if (!jid || jid === "status@broadcast" || jid.endsWith("@broadcast")) return null;
  const store = loadStore(uid);
  if (!store.messages[jid]) store.messages[jid] = [];
  const list = store.messages[jid];
  if (msgObj.id && list.some((x) => x.id === msgObj.id)) return null;

  list.push(msgObj);
  if (list.length > MAX_MSGS_PER_CHAT) list.splice(0, list.length - MAX_MSGS_PER_CHAT);

  const isGroup = jid.endsWith("@g.us");
  const prev = store.chats[jid] || {
    jid,
    isGroup,
    phone: isGroup ? "" : phoneOf(jid),
    name: chatMeta.name || (isGroup ? jid.split("@")[0] : phoneOf(jid)),
    unread: 0,
    pinned: false,
    muted: false,
    archived: false,
    lastText: "",
    lastTs: 0,
    lastFromMe: false,
  };
  if (chatMeta.name && (!prev.name || prev.name === prev.phone || isGroup)) {
    prev.name = chatMeta.name;
  }
  prev.lastText = msgObj.text;
  prev.lastTs = msgObj.ts;
  prev.lastFromMe = !!msgObj.fromMe;
  if (!msgObj.fromMe) prev.unread = (prev.unread || 0) + 1;
  store.chats[jid] = prev;

  // Arsipkan pesan masuk (kecuali viewOnce yang hanya simpan metadata)
  if (!msgObj.fromMe) {
    store.archive.unshift({
      id: msgObj.id,
      jid,
      chatName: prev.name || prev.phone || jid,
      sender: msgObj.sender,
      pushName: msgObj.pushName || msgObj.sender,
      type: msgObj.type,
      text: msgObj.text,
      fileName: msgObj.fileName,
      viewOnce: !!msgObj.viewOnce,
      ts: msgObj.ts,
      deleted: false,
      deletedAt: 0,
    });
    if (store.archive.length > MAX_ARCHIVE) store.archive.length = MAX_ARCHIVE;
  }

  const keys = Object.keys(store.chats);
  if (keys.length > MAX_CHATS) {
    keys.sort((a, b) => (store.chats[a].lastTs || 0) - (store.chats[b].lastTs || 0));
    for (const oldKey of keys.slice(0, keys.length - MAX_CHATS)) {
      delete store.chats[oldKey];
      delete store.messages[oldKey];
    }
  }

  scheduleSave(uid);
  emitSSE(uid, "message", { jid, message: msgObj, chat: prev });
  return msgObj;
}

function handleRevoke(uid, jid, targetId) {
  if (!jid || !targetId) return;
  const store = loadStore(uid);
  const now = Date.now();
  let changed = false;
  const list = store.messages[jid] || [];
  const msg = list.find((x) => x.id === targetId);
  if (msg) {
    msg.deleted = true;
    msg.deletedAt = now;
    changed = true;
  }
  const arch = store.archive.find((x) => x.id === targetId);
  if (arch) {
    arch.deleted = true;
    arch.deletedAt = now;
    changed = true;
  }
  if (changed) {
    scheduleSave(uid);
    emitSSE(uid, "message_deleted", { jid, targetId, deletedAt: now });
  }
}

async function syncGroups(uid, sock) {
  if (!sock || typeof sock.groupFetchAllParticipating !== "function") return 0;
  try {
    const groups = await sock.groupFetchAllParticipating();
    const store = loadStore(uid);
    let added = 0;
    for (const [gid, meta] of Object.entries(groups || {})) {
      if (!gid.endsWith("@g.us")) continue;
      if (!store.chats[gid]) {
        store.chats[gid] = {
          jid: gid,
          isGroup: true,
          phone: "",
          name: meta.subject || gid.split("@")[0],
          unread: 0,
          pinned: false,
          muted: false,
          archived: false,
          lastText: `${(meta.participants || []).length} anggota`,
          lastTs: (meta.creation ? meta.creation * 1000 : Date.now() - 86400000),
          lastFromMe: false,
        };
        added++;
      } else if (meta.subject) {
        store.chats[gid].name = meta.subject;
      }
    }
    if (added > 0) scheduleSave(uid);
    return Object.keys(groups || {}).length;
  } catch {
    return 0;
  }
}

function onHistorySet(uid, { chats = [], messages = [] } = {}) {
  const store = loadStore(uid);
  let changed = false;
  for (const c of chats) {
    const jid = c?.id;
    if (!jid || jid === "status@broadcast" || jid.endsWith("@broadcast")) continue;
    const isGroup = jid.endsWith("@g.us");
    const ts = Number(c.conversationTimestamp?.low ?? c.conversationTimestamp ?? 0) * 1000;
    if (!store.chats[jid]) {
      store.chats[jid] = {
        jid,
        isGroup,
        phone: isGroup ? "" : phoneOf(jid),
        name: c.name || c.subject || (isGroup ? jid.split("@")[0] : phoneOf(jid)),
        unread: Number(c.unreadCount || 0),
        pinned: !!c.pinned,
        muted: !!c.muteEndTime,
        archived: !!c.archived,
        lastText: "",
        lastTs: ts || Date.now(),
        lastFromMe: false,
      };
      changed = true;
    } else if (c.name || c.subject) {
      store.chats[jid].name = c.name || c.subject;
      changed = true;
    }
  }
  for (const m of messages) {
    const jid = m?.key?.remoteJid;
    if (!jid) continue;
    const info = extractMessageInfo(m);
    if (!info || info.type === "revoke") continue;
    const tsSec = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? Math.floor(Date.now() / 1000));
    const ts = tsSec > 1e12 ? tsSec : tsSec * 1000;
    const fromMe = !!m.key?.fromMe;
    if (jid === "status@broadcast") {
      const senderJid = m.key?.participant || jid;
      const stObj = { id: m.key?.id || `st_${ts}`, sender: phoneOf(senderJid), pushName: m.pushName || phoneOf(senderJid) || "Kontak", fromMe, type: info.type, text: info.text, ts };
      if (!store.statuses.some((x) => x.id === stObj.id)) {
        store.statuses.unshift(stObj);
        if (store.statuses.length > 100) store.statuses.length = 100;
        changed = true;
      }
      continue;
    }
    if (jid.endsWith("@broadcast")) continue;
    const msgObj = {
      id: m.key?.id || `h_${ts}_${Math.random().toString(36).slice(2, 6)}`,
      fromMe,
      sender: phoneOf(m.key?.participant || jid),
      pushName: m.pushName || "",
      type: info.type,
      text: info.text,
      fileName: info.fileName || undefined,
      quoted: info.quoted || undefined,
      viewOnce: !!info.viewOnce,
      ts,
      status: fromMe ? "sent" : "received",
    };
    if (!store.messages[jid]) store.messages[jid] = [];
    if (!store.messages[jid].some((x) => x.id === msgObj.id)) {
      store.messages[jid].push(msgObj);
      if (store.messages[jid].length > MAX_MSGS_PER_CHAT) {
        store.messages[jid].splice(0, store.messages[jid].length - MAX_MSGS_PER_CHAT);
      }
      changed = true;
    }
    if (store.chats[jid] && ts >= (store.chats[jid].lastTs || 0)) {
      store.chats[jid].lastText = msgObj.text;
      store.chats[jid].lastTs = ts;
      store.chats[jid].lastFromMe = fromMe;
      changed = true;
    }
  }
  if (changed) {
    scheduleSave(uid);
    emitSSE(uid, "history_synced", { ok: true });
  }
}

function onContactsUpsert(uid, contacts = []) {
  const store = loadStore(uid);
  let changed = false;
  for (const c of contacts) {
    const jid = c?.id;
    if (!jid || jid === "status@broadcast" || jid.endsWith("@broadcast")) continue;
    const isGroup = jid.endsWith("@g.us");
    const name = c.name || c.notify || c.verifiedName || "";
    if (!store.chats[jid]) {
      store.chats[jid] = {
        jid,
        isGroup,
        phone: isGroup ? "" : phoneOf(jid),
        name: name || (isGroup ? jid.split("@")[0] : phoneOf(jid)),
        unread: 0,
        pinned: false,
        muted: false,
        archived: false,
        lastText: "",
        lastTs: Date.now() - 86400000,
        lastFromMe: false,
      };
      changed = true;
    } else if (name && (!store.chats[jid].name || store.chats[jid].name === store.chats[jid].phone)) {
      store.chats[jid].name = name;
      changed = true;
    }
  }
  if (changed) {
    scheduleSave(uid);
    emitSSE(uid, "history_synced", { ok: true });
  }
}

async function onMessagesUpsert(uid, sock, event) {
  const msgs = event?.messages || [];
  for (const m of msgs) {
    try {
      const jid = m.key?.remoteJid;
      if (!jid) continue;
      const info = extractMessageInfo(m);
      if (!info) continue;

      if (info.type === "revoke") {
        handleRevoke(uid, jid, info.targetId);
        continue;
      }

      const tsSec = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? Math.floor(Date.now() / 1000));
      const ts = tsSec > 1e12 ? tsSec : tsSec * 1000;
      const fromMe = !!m.key?.fromMe;
      const senderJid = m.key?.participant || jid;

      if (jid === "status@broadcast") {
        const store = loadStore(uid);
        const stObj = {
          id: m.key?.id || `st_${Date.now()}`,
          sender: phoneOf(senderJid),
          pushName: m.pushName || phoneOf(senderJid) || "Kontak",
          fromMe,
          type: info.type,
          text: info.text,
          ts,
        };
        if (!store.statuses.some((x) => x.id === stObj.id)) {
          store.statuses.unshift(stObj);
          if (store.statuses.length > 100) store.statuses.length = 100;
          scheduleSave(uid);
          emitSSE(uid, "status_update", stObj);
        }
        continue;
      }
      if (jid.endsWith("@newsletter")) {
        const store = loadStore(uid);
        if (!store.channels) store.channels = {};
        const isNumericName = (s) => !s || /^\d+$/.test(String(s).trim()) || String(s).trim() === jid.split("@")[0];
        let chName = !isNumericName(m.pushName) ? m.pushName : (!isNumericName(store.channels[jid]?.name) ? store.channels[jid].name : "");
        if (isNumericName(chName) && typeof sock?.newsletterMetadata === "function") {
          const meta = await sock.newsletterMetadata("jid", jid).catch(() => null);
          const resolved = meta?.name || meta?.thread_metadata?.name?.text || meta?.subject || meta?.thread_metadata?.subject || "";
          if (resolved && !isNumericName(resolved)) chName = resolved;
        }
        store.channels[jid] = {
          jid,
          name: chName || jid.split("@")[0],
          lastText: info.text,
          lastTs: ts,
        };
        if (!store.messages[jid]) store.messages[jid] = [];
        const chMsg = { id: m.key?.id || `ch_${ts}`, fromMe: false, sender: chName || jid, pushName: chName || "Saluran", type: info.type, text: info.text, ts, status: "received" };
        if (!store.messages[jid].some((x) => x.id === chMsg.id)) {
          store.messages[jid].push(chMsg);
          if (store.messages[jid].length > MAX_MSGS_PER_CHAT) store.messages[jid].splice(0, store.messages[jid].length - MAX_MSGS_PER_CHAT);
        }
        scheduleSave(uid);
        emitSSE(uid, "status_update", { channel: store.channels[jid] });
        continue;
      }
      if (jid.endsWith("@broadcast")) continue;

      const msgObj = {
        id: m.key?.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fromMe,
        sender: phoneOf(senderJid),
        pushName: m.pushName || "",
        type: info.type,
        text: info.text,
        fileName: info.fileName || undefined,
        quoted: info.quoted || undefined,
        viewOnce: !!info.viewOnce,
        ts,
        status: fromMe ? "sent" : "received",
      };

      let chatName = !fromMe && !jid.endsWith("@g.us") ? (m.pushName || "") : "";
      if (jid.endsWith("@g.us") && sock?.groupMetadata) {
        const store = loadStore(uid);
        if (!store.chats[jid]?.name || store.chats[jid].name === jid.split("@")[0]) {
          const meta = await sock.groupMetadata(jid).catch(() => null);
          if (meta?.subject) chatName = meta.subject;
        }
      }
      if (info.type === "sticker") {
        try {
          const { downloadMediaMessage } = require("@whiskeysockets/baileys");
          if (typeof downloadMediaMessage === "function") {
            const buf = await downloadMediaMessage(m, "buffer", {}).catch(() => null);
            if (buf && buf.length > 0 && buf.length <= 1024 * 1024) {
              const dataUrl = `data:image/webp;base64,${buf.toString("base64")}`;
              const store = loadStore(uid);
              if (!Array.isArray(store.stickers)) store.stickers = [];
              if (!store.stickers.some((s) => s.dataUrl === dataUrl)) {
                store.stickers.unshift({ id: `stk_${Date.now()}`, dataUrl });
                if (store.stickers.length > 30) store.stickers.length = 30;
                scheduleSave(uid);
              }
            }
          }
        } catch {}
      }
      recordMessage(uid, jid, msgObj, { name: chatName });
    } catch {}
  }
}

function normTargetJid(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.includes("@")) return s;
  let num = s.replace(/\D/g, "");
  if (num.startsWith("0")) num = "62" + num.slice(1);
  return num.length >= 8 ? `${num}@s.whatsapp.net` : "";
}

function mount(app, { auth, botFor, DATA_DIR }) {
  if (DATA_DIR) DATA_ROOT = DATA_DIR;

  app.get("/api/waweb/status", auth.requireAuth, (req, res) => {
    const bot = botFor(req.userId);
    const user = bot?.sock?.user || null;
    const store = loadStore(req.userId);
    res.json({
      ok: true,
      connected: bot?.state === "online" && !!bot?.sock,
      state: bot?.state || "offline",
      phone: user ? phoneOf(user.id) : (bot?.phone || ""),
      name: user?.name || "Akun WhatsApp",
      counts: {
        chats: Object.keys(store.chats).length,
        archive: store.archive.length,
        statuses: store.statuses.length,
      },
    });
  });

  app.get("/api/waweb/chats", auth.requireAuth, async (req, res) => {
    const bot = botFor(req.userId);
    if (req.query.sync === "1" && bot?.state === "online" && bot?.sock) {
      await syncGroups(req.userId, bot.sock);
    }
    const store = loadStore(req.userId);
    const filter = String(req.query.filter || "all").toLowerCase();
    const q = String(req.query.q || "").trim().toLowerCase();
    let list = Object.values(store.chats);
    if (filter === "archived") list = list.filter((c) => !!c.archived);
    else {
      list = list.filter((c) => !c.archived);
      if (filter === "unread") list = list.filter((c) => (c.unread || 0) > 0);
      else if (filter === "groups") list = list.filter((c) => c.isGroup);
    }
    if (q) {
      list = list.filter((c) =>
        String(c.name || "").toLowerCase().includes(q)
        || String(c.phone || "").includes(q)
        || String(c.lastText || "").toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || ((b.lastTs || 0) - (a.lastTs || 0)));
    res.json({ ok: true, chats: list });
  });

  app.post("/api/waweb/chat-action", auth.requireAuth, (req, res) => {
    const { jid, action } = req.body || {};
    const store = loadStore(req.userId);
    const c = store.chats[String(jid || "")];
    if (!c) return res.status(404).json({ error: "Percakapan tidak ditemukan." });
    if (action === "pin") c.pinned = !c.pinned;
    else if (action === "mute") c.muted = !c.muted;
    else if (action === "archive") c.archived = !c.archived;
    else if (action === "unread") c.unread = c.unread > 0 ? 0 : 1;
    scheduleSave(req.userId);
    res.json({ ok: true, chat: c });
  });

  app.get("/api/waweb/messages", auth.requireAuth, (req, res) => {
    const jid = String(req.query.jid || "").trim();
    if (!jid) return res.status(400).json({ error: "Parameter jid wajib diisi." });
    const limit = Math.max(10, Math.min(100, Number(req.query.limit) || 50));
    const before = Number(req.query.before) || 0;
    const store = loadStore(req.userId);
    let msgs = store.messages[jid] || [];
    if (before) msgs = msgs.filter((m) => m.ts < before);
    const sliced = msgs.slice(-limit);
    res.json({ ok: true, chat: store.chats[jid] || null, messages: sliced, hasMore: msgs.length > sliced.length });
  });

  app.post("/api/waweb/star", auth.requireAuth, (req, res) => {
    const { jid, msgId } = req.body || {};
    const store = loadStore(req.userId);
    const msg = (store.messages[String(jid || "")] || []).find((m) => m.id === msgId);
    if (!msg) return res.status(404).json({ error: "Pesan tidak ditemukan." });
    msg.starred = !msg.starred;
    scheduleSave(req.userId);
    res.json({ ok: true, starred: msg.starred });
  });

  app.get("/api/waweb/starred", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    const out = [];
    for (const [jid, list] of Object.entries(store.messages)) {
      const chatName = store.chats[jid]?.name || jid.split("@")[0];
      for (const m of list) {
        if (m.starred) out.push({ ...m, jid, chatName });
      }
    }
    out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    res.json({ ok: true, messages: out });
  });

  app.get("/api/waweb/archive", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    const q = String(req.query.q || "").trim().toLowerCase();
    const deletedOnly = req.query.deleted === "1";
    const type = String(req.query.type || "").toLowerCase();
    let list = store.archive || [];
    if (deletedOnly) list = list.filter((x) => !!x.deleted);
    if (type) list = list.filter((x) => x.type === type);
    if (q) {
      list = list.filter((x) =>
        String(x.text || "").toLowerCase().includes(q)
        || String(x.chatName || "").toLowerCase().includes(q)
        || String(x.pushName || "").toLowerCase().includes(q)
      );
    }
    res.json({ ok: true, items: list.slice(0, 150) });
  });

  app.delete("/api/waweb/archive/:id", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    store.archive = (store.archive || []).filter((x) => x.id !== req.params.id);
    scheduleSave(req.userId);
    res.json({ ok: true });
  });

  app.get("/api/waweb/settings", auth.requireAuth, (req, res) => {
    res.json({ ok: true, settings: loadStore(req.userId).settings });
  });

  app.put("/api/waweb/settings", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    const b = req.body || {};
    if (b.theme === "dark" || b.theme === "light") store.settings.theme = b.theme;
    if (typeof b.wallpaper === "string") store.settings.wallpaper = b.wallpaper.slice(0, 40);
    if (typeof b.notifications === "boolean") store.settings.notifications = b.notifications;
    if (typeof b.sound === "boolean") store.settings.sound = b.sound;
    scheduleSave(req.userId);
    res.json({ ok: true, settings: store.settings });
  });

  app.post("/api/waweb/read", auth.requireAuth, (req, res) => {
    const jid = String(req.body?.jid || "").trim();
    if (!jid) return res.status(400).json({ error: "jid wajib diisi." });
    const store = loadStore(req.userId);
    if (store.chats[jid]) {
      store.chats[jid].unread = 0;
      scheduleSave(req.userId);
      emitSSE(req.userId, "chat_update", { jid, chat: store.chats[jid] });
    }
    res.json({ ok: true });
  });

  app.delete("/api/waweb/chats", auth.requireAuth, (req, res) => {
    const jid = String(req.body?.jid || req.query.jid || "").trim();
    if (!jid) return res.status(400).json({ error: "jid wajib diisi." });
    const store = loadStore(req.userId);
    delete store.chats[jid];
    delete store.messages[jid];
    scheduleSave(req.userId);
    res.json({ ok: true });
  });

  app.post("/api/waweb/send", auth.requireAuth, async (req, res) => {
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) {
      return res.status(400).json({ error: "WhatsApp belum terhubung. Hubungkan bot di Dashboard terlebih dahulu." });
    }
    const jid = normTargetJid(req.body?.jid || req.body?.target);
    const text = String(req.body?.text || "").trim();
    if (!jid || !text) return res.status(400).json({ error: "Tujuan dan isi pesan wajib diisi." });
    if (text.length > 4000) return res.status(400).json({ error: "Pesan terlalu panjang (maks 4000 karakter)." });

    try {
      const sent = await bot.sock.sendMessage(jid, { text });
      const msgObj = {
        id: sent?.key?.id || `out_${Date.now()}`,
        fromMe: true,
        sender: phoneOf(bot.sock.user?.id),
        pushName: bot.sock.user?.name || "Saya",
        type: "text",
        text,
        ts: Date.now(),
        status: "sent",
      };
      recordMessage(req.userId, jid, msgObj, { name: req.body?.name || "" });
      res.json({ ok: true, jid, message: msgObj });
    } catch (err) {
      res.status(500).json({ error: "Gagal mengirim pesan: " + (err?.message || "unknown") });
    }
  });

  app.post("/api/waweb/send-media", auth.requireAuth, async (req, res) => {
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) {
      return res.status(400).json({ error: "WhatsApp belum terhubung." });
    }
    const jid = normTargetJid(req.body?.jid || req.body?.target);
    const dataUrl = String(req.body?.dataUrl || "");
    const caption = String(req.body?.caption || "").trim().slice(0, 1000);
    const fileName = String(req.body?.fileName || "file").slice(0, 120);
    if (!jid || !dataUrl.startsWith("data:")) {
      return res.status(400).json({ error: "Tujuan dan file media wajib diisi." });
    }
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: "Format file tidak valid." });
    const mime = match[1];
    const buf = Buffer.from(match[2], "base64");
    if (buf.length > 15 * 1024 * 1024) return res.status(400).json({ error: "Ukuran file maksimal 15 MB." });

    try {
      let payload;
      let type = "document";
      if (mime.startsWith("image/")) { type = "image"; payload = { image: buf, caption }; }
      else if (mime.startsWith("video/")) { type = "video"; payload = { video: buf, caption }; }
      else if (mime.startsWith("audio/")) { type = "audio"; payload = { audio: buf, mimetype: mime, ptt: !!req.body?.ptt }; }
      else { payload = { document: buf, mimetype: mime, fileName, caption }; }
      const sent = await bot.sock.sendMessage(jid, payload);
      const msgObj = {
        id: sent?.key?.id || `med_${Date.now()}`,
        fromMe: true,
        sender: phoneOf(bot.sock.user?.id),
        pushName: bot.sock.user?.name || "Saya",
        type,
        text: caption || `[${type.toUpperCase()}: ${fileName}]`,
        fileName,
        ts: Date.now(),
        status: "sent",
      };
      recordMessage(req.userId, jid, msgObj);
      res.json({ ok: true, jid, message: msgObj });
    } catch (err) {
      res.status(500).json({ error: "Gagal mengirim media: " + (err?.message || "unknown") });
    }
  });

  const avatarCache = new Map();
  app.get("/api/waweb/avatar", auth.requireAuth, async (req, res) => {
    const jid = String(req.query.jid || "").trim();
    if (!jid) return res.json({ ok: true, url: "" });
    const cacheKey = `${req.userId}:${jid}`;
    const hit = avatarCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return res.json({ ok: true, url: hit.url });
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock || typeof bot.sock.profilePictureUrl !== "function") {
      return res.json({ ok: true, url: "" });
    }
    try {
      const url = await bot.sock.profilePictureUrl(jid, "image").catch(() => "");
      avatarCache.set(cacheKey, { url: url || "", at: Date.now() });
      res.json({ ok: true, url: url || "" });
    } catch {
      res.json({ ok: true, url: "" });
    }
  });

  app.get("/api/waweb/channels", auth.requireAuth, async (req, res) => {
    const store = loadStore(req.userId);
    const bot = botFor(req.userId);
    const sock = bot && bot.state === "online" ? bot.sock : null;
    const list = Object.values(store.channels || {}).sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
    let dirty = false;
    for (const ch of list) {
      const idPart = String(ch.jid || "").split("@")[0];
      const needsName = !ch.name || /^\d+$/.test(String(ch.name).trim()) || ch.name === idPart;
      if (needsName && sock && typeof sock.newsletterMetadata === "function") {
        try {
          const meta = await sock.newsletterMetadata("jid", ch.jid).catch(() => null);
          const resolved = meta?.name || meta?.thread_metadata?.name?.text || meta?.subject || meta?.thread_metadata?.subject || "";
          if (resolved && !/^\d+$/.test(String(resolved).trim())) {
            ch.name = resolved;
            store.channels[ch.jid].name = resolved;
            dirty = true;
          }
        } catch {}
      }
      if ((!ch.name || /^\d+$/.test(String(ch.name).trim())) && store.chats[ch.jid]?.name && !/^\d+$/.test(store.chats[ch.jid].name)) {
        ch.name = store.chats[ch.jid].name;
        store.channels[ch.jid].name = ch.name;
        dirty = true;
      }
    }
    if (dirty) scheduleSave(req.userId);
    res.json({ ok: true, channels: list });
  });

  app.get("/api/waweb/stickers", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    res.json({ ok: true, stickers: store.stickers || [] });
  });

  app.post("/api/waweb/send-sticker", auth.requireAuth, async (req, res) => {
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) {
      return res.status(400).json({ error: "WhatsApp belum terhubung." });
    }
    const jid = normTargetJid(req.body?.jid || req.body?.target);
    const dataUrl = String(req.body?.dataUrl || "");
    if (!jid || !dataUrl.startsWith("data:")) return res.status(400).json({ error: "Tujuan dan stiker wajib diisi." });
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: "Format stiker tidak valid." });
    const buf = Buffer.from(match[2], "base64");
    if (buf.length > 2 * 1024 * 1024) return res.status(400).json({ error: "Ukuran stiker maksimal 2 MB." });
    try {
      const sent = await bot.sock.sendMessage(jid, { sticker: buf });
      const store = loadStore(req.userId);
      if (!Array.isArray(store.stickers)) store.stickers = [];
      if (!store.stickers.some((s) => s.dataUrl === dataUrl)) {
        store.stickers.unshift({ id: `stk_${Date.now()}`, dataUrl });
        if (store.stickers.length > 30) store.stickers.length = 30;
      }
      const msgObj = { id: sent?.key?.id || `stk_${Date.now()}`, fromMe: true, sender: phoneOf(bot.sock.user?.id), pushName: bot.sock.user?.name || "Saya", type: "sticker", text: "[Stiker]", ts: Date.now(), status: "sent" };
      recordMessage(req.userId, jid, msgObj);
      res.json({ ok: true, message: msgObj });
    } catch (err) {
      res.status(500).json({ error: "Gagal mengirim stiker: " + (err?.message || "unknown") });
    }
  });

  app.get("/api/waweb/statuses", auth.requireAuth, (req, res) => {
    const store = loadStore(req.userId);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    res.json({ ok: true, statuses: (store.statuses || []).filter((s) => (s.ts || 0) >= cutoff) });
  });

  app.post("/api/waweb/status-post", auth.requireAuth, async (req, res) => {
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) {
      return res.status(400).json({ error: "WhatsApp belum terhubung." });
    }
    const text = String(req.body?.text || "").trim();
    const dataUrl = String(req.body?.dataUrl || "");
    if (!text && !dataUrl.startsWith("data:")) {
      return res.status(400).json({ error: "Teks atau foto/video status wajib diisi." });
    }
    try {
      let payload = { text };
      let type = "text";
      if (dataUrl.startsWith("data:")) {
        const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) return res.status(400).json({ error: "Format media tidak valid." });
        const mime = match[1];
        const buf = Buffer.from(match[2], "base64");
        if (buf.length > 15 * 1024 * 1024) return res.status(400).json({ error: "Ukuran media maksimal 15 MB." });
        if (mime.startsWith("video/")) { type = "video"; payload = { video: buf, caption: text }; }
        else { type = "image"; payload = { image: buf, caption: text }; }
      }
      const sent = await bot.sock.sendMessage("status@broadcast", payload);
      const store = loadStore(req.userId);
      const stObj = {
        id: sent?.key?.id || `st_${Date.now()}`,
        sender: phoneOf(bot.sock.user?.id),
        pushName: bot.sock.user?.name || "Status Saya",
        fromMe: true,
        type,
        text: text || `[${type.toUpperCase()}]`,
        ts: Date.now(),
      };
      store.statuses.unshift(stObj);
      scheduleSave(req.userId);
      emitSSE(req.userId, "status_update", stObj);
      res.json({ ok: true, status: stObj });
    } catch (err) {
      res.status(500).json({ error: "Gagal memposting status: " + (err?.message || "unknown") });
    }
  });

  // Group management endpoints
  app.get("/api/waweb/group/:jid/invite", auth.requireAuth, async (req, res) => {
    const jid = String(req.params.jid || "").trim();
    if (!jid.endsWith("@g.us")) return res.status(400).json({ error: "Bukan JID grup" });
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) return res.status(409).json({ error: "WhatsApp belum terhubung" });
    try {
      const code = await bot.sock.groupInviteCode(jid);
      res.json({ ok: true, url: "https://chat.whatsapp.com/" + code });
    } catch (err) {
      res.status(403).json({ error: "Gagal ambil link undangan (pastikan kamu admin grup)" });
    }
  });

  app.post("/api/waweb/group/:jid/subject", auth.requireAuth, async (req, res) => {
    const jid = String(req.params.jid || "").trim();
    const subject = String(req.body?.subject || "").trim();
    if (!jid.endsWith("@g.us") || !subject) return res.status(400).json({ error: "Nama grup wajib diisi" });
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) return res.status(409).json({ error: "WhatsApp belum terhubung" });
    try {
      await bot.sock.groupUpdateSubject(jid, subject);
      const store = loadStore(req.userId);
      if (store.chats[jid]) { store.chats[jid].name = subject; scheduleSave(req.userId); }
      res.json({ ok: true, subject });
    } catch {
      res.status(403).json({ error: "Gagal ubah nama grup (butuh izin admin)" });
    }
  });

  app.post("/api/waweb/group/:jid/participants", auth.requireAuth, async (req, res) => {
    const jid = String(req.params.jid || "").trim();
    const action = req.body?.action === "remove" ? "remove" : "add";
    const digits = String(req.body?.phone || "").replace(/[^\d]/g, "");
    if (!jid.endsWith("@g.us") || digits.length < 8) return res.status(400).json({ error: "Nomor telepon tidak valid" });
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) return res.status(409).json({ error: "WhatsApp belum terhubung" });
    try {
      await bot.sock.groupParticipantsUpdate(jid, [digits + "@s.whatsapp.net"], action);
      res.json({ ok: true });
    } catch {
      res.status(403).json({ error: `Gagal ${action === "add" ? "menambah" : "mengeluarkan"} anggota (butuh izin admin)` });
    }
  });

  app.post("/api/waweb/group/:jid/leave", auth.requireAuth, async (req, res) => {
    const jid = String(req.params.jid || "").trim();
    if (!jid.endsWith("@g.us")) return res.status(400).json({ error: "Bukan JID grup" });
    const bot = botFor(req.userId);
    if (!bot || bot.state !== "online" || !bot.sock) return res.status(409).json({ error: "WhatsApp belum terhubung" });
    try {
      await bot.sock.groupLeave(jid);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Gagal keluar dari grup" });
    }
  });

  app.get("/api/waweb/events", auth.requireAuth, (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const uid = req.userId;
    if (!sseClients.has(uid)) sseClients.set(uid, new Set());
    sseClients.get(uid).add(res);

    const hb = setInterval(() => { try { res.write(": ping\n\n"); } catch {} }, 25000);
    req.on("close", () => {
      clearInterval(hb);
      const set = sseClients.get(uid);
      if (set) { set.delete(res); if (!set.size) sseClients.delete(uid); }
    });
  });
}

module.exports = { mount, onMessagesUpsert, onHistorySet, onContactsUpsert, syncGroups };
