// Klien Telegram Bot API tanpa library (long polling, memakai fetch bawaan Node).
// Alamat API bisa diganti lewat env TELEGRAM_API_BASE (dipakai untuk tes).
const API = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/$/, "");

class TelegramClient {
  constructor(token, { onMessage, onJoin, onLeave, onState, log }) {
    this.token = token;
    this.onMessage = onMessage;
    this.onJoin = onJoin;
    this.onLeave = onLeave;
    this.onState = onState || (() => {});
    this.log = log || (() => {});
    this.running = false;
    this.offset = 0;
    this.me = null;
    this.abort = null;
    this.adminCache = new Map();
    this.maxLen = 4000;
    this.platform = "telegram";
  }

  async call(method, body, signal) {
    const res = await fetch(`${API}/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
      signal,
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!data.ok) {
      const err = new Error(data.description || `HTTP ${res.status}`);
      err.code = data.error_code || res.status;
      err.retryAfter = data.parameters?.retry_after;
      throw err;
    }
    return data.result;
  }

  async start() {
    this.running = true;
    this.onState("connecting");
    try {
      this.me = await this.call("getMe");
    } catch (e) {
      this.running = false;
      throw new Error(e.code === 401 ? "Token Telegram tidak valid." : `Gagal menghubungi Telegram: ${e.message}`);
    }
    // Pastikan tidak ada webhook yang menghalangi long polling.
    try { await this.call("deleteWebhook", { drop_pending_updates: false }); } catch (_) {}
    this.onState("online", { username: this.me.username });
    this.loop();
  }

  async loop() {
    let wait = 1000;
    while (this.running) {
      this.abort = new AbortController();
      try {
        const updates = await this.call("getUpdates", { offset: this.offset, timeout: 25, allowed_updates: ["message"] }, this.abort.signal);
        wait = 1000;
        for (const u of updates) {
          this.offset = u.update_id + 1;
          try { await this.dispatch(u); } catch (e) { this.log(`Telegram: ${e.message}`, "err"); }
        }
      } catch (e) {
        if (!this.running) break;
        if (e.name === "AbortError") continue;
        if (e.code === 401) { this.running = false; this.onState("error", { error: "Token Telegram tidak valid atau dicabut." }); break; }
        if (e.code === 409) { this.running = false; this.onState("error", { error: "Token ini sedang dipakai bot lain (konflik getUpdates). Matikan instance lain." }); break; }
        this.log(`Telegram polling: ${e.message}`, "warn");
        await new Promise((r) => setTimeout(r, e.retryAfter ? e.retryAfter * 1000 : wait));
        wait = Math.min(wait * 2, 30000);
      }
    }
  }

  async dispatch(u) {
    const m = u.message;
    if (!m || !m.chat) return;
    const isGroup = m.chat.type === "group" || m.chat.type === "supergroup";
    const from = m.from || {};
    const chatName = m.chat.title || "";
    if (Array.isArray(m.new_chat_members) && m.new_chat_members.length) {
      for (const n of m.new_chat_members) {
        if (n.is_bot && n.id === this.me.id) continue;
        await this.onJoin?.({ platform: "telegram", chatId: String(m.chat.id), chatName, userId: String(n.id), username: n.username || "", isBot: !!n.is_bot, name: nameOf(n), client: this, say: (t) => this.send(String(m.chat.id), t) });
      }
      return;
    }
    if (m.left_chat_member && (!this.me || m.left_chat_member.id !== this.me.id)) {
      const n = m.left_chat_member;
      await this.onLeave?.({ platform: "telegram", chatId: String(m.chat.id), chatName, userId: String(n.id), name: nameOf(n), client: this, say: (t) => this.send(String(m.chat.id), t) });
      return;
    }
    const text = m.text || m.caption || "";
    const hasMedia = !!(m.photo || m.video || m.audio || m.voice || m.document || m.sticker || m.animation);
    if (!text && !hasMedia) return;
    const rep = m.reply_to_message;
    const extractMedia = (x) => {
      if (!x) return null;
      if (x.photo && x.photo.length) { const p = x.photo[x.photo.length - 1]; return { type: "photo", fileId: p.file_id, fileSize: p.file_size || 0, mime: "image/jpeg" }; }
      if (x.sticker) return { type: "sticker", fileId: x.sticker.file_id, fileSize: x.sticker.file_size || 0, mime: x.sticker.is_animated ? "application/x-tgsticker" : "image/webp" };
      if (x.video) return { type: "video", fileId: x.video.file_id, fileSize: x.video.file_size || 0, mime: x.video.mime_type || "video/mp4", fileName: x.video.file_name };
      if (x.audio) return { type: "audio", fileId: x.audio.file_id, fileSize: x.audio.file_size || 0, mime: x.audio.mime_type || "audio/mpeg", fileName: x.audio.file_name };
      if (x.voice) return { type: "voice", fileId: x.voice.file_id, fileSize: x.voice.file_size || 0, mime: x.voice.mime_type || "audio/ogg" };
      if (x.document) return { type: "document", fileId: x.document.file_id, fileSize: x.document.file_size || 0, mime: x.document.mime_type || "application/octet-stream", fileName: x.document.file_name };
      if (x.animation) return { type: "animation", fileId: x.animation.file_id, fileSize: x.animation.file_size || 0, mime: x.animation.mime_type || "video/mp4" };
      return null;
    };
    const mentions = [];
    for (const ent of (m.entities || m.caption_entities || [])) {
      if (ent.type === "text_mention" && ent.user) mentions.push({ userId: String(ent.user.id), name: nameOf(ent.user) });
      else if (ent.type === "mention" && text) mentions.push({ userId: text.slice(ent.offset + 1, ent.offset + ent.length), name: text.slice(ent.offset, ent.offset + ent.length) });
    }
    const msg = {
      platform: "telegram",
      client: this,
      chatId: String(m.chat.id),
      chatName,
      isGroup,
      messageId: String(m.message_id),
      senderId: String(from.id),
      senderUsername: from.username || "",
      senderName: nameOf(from),
      isBot: !!from.is_bot,
      isForwarded: !!(m.forward_origin || m.forward_from || m.forward_from_chat || m.forward_sender_name),
      text,
      media: extractMedia(m),
      replyTo: rep && rep.from ? { userId: String(rep.from.id), username: rep.from.username || "", name: nameOf(rep.from), messageId: String(rep.message_id), isBot: !!rep.from.is_bot, text: rep.text || rep.caption || "", media: extractMedia(rep) } : null,
      mentions,
    };
    msg.reply = (t) => this.send(msg.chatId, t, { replyTo: msg.messageId });
    msg.say = (t) => this.send(msg.chatId, t);
    msg.remove = () => this.deleteMessage(msg.chatId, msg.messageId);
    await this.onMessage(msg);
  }

  async send(chatId, text, opts = {}) {
    return this.call("sendMessage", { chat_id: chatId, text, ...(opts.parseMode ? { parse_mode: opts.parseMode } : {}), ...(opts.replyMarkup ? { reply_markup: opts.replyMarkup } : {}), ...(opts.replyTo ? { reply_to_message_id: Number(opts.replyTo), allow_sending_without_reply: true } : {}) });
  }
  async sendBuffer(chatId, endpoint, fieldName, buffer, filename, extra = {}) {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    form.append(fieldName, new Blob([buffer]), filename);
    for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null) form.append(k, String(v));
    const res = await fetch(`${API}/bot${this.token}/${endpoint}`, { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new Error(data.description || `HTTP ${res.status}`);
    return data.result;
  }
  async sendPhoto(chatId, photo, caption = "", opts = {}) {
    if (Buffer.isBuffer(photo)) return this.sendBuffer(chatId, "sendPhoto", "photo", photo, "image.png", { caption, ...(opts.replyTo ? { reply_to_message_id: opts.replyTo } : {}) });
    return this.call("sendPhoto", { chat_id: chatId, photo, caption, ...(opts.replyTo ? { reply_to_message_id: Number(opts.replyTo) } : {}) });
  }
  async sendDocument(chatId, doc, filename = "file.bin", caption = "") {
    if (Buffer.isBuffer(doc)) return this.sendBuffer(chatId, "sendDocument", "document", doc, filename, caption ? { caption } : {});
    return this.call("sendDocument", { chat_id: chatId, document: doc, ...(caption ? { caption } : {}) });
  }
  async sendSticker(chatId, st) {
    if (Buffer.isBuffer(st)) return this.sendBuffer(chatId, "sendSticker", "sticker", st, "sticker.webp");
    return this.call("sendSticker", { chat_id: chatId, sticker: st });
  }
  async sendPoll(chatId, question, options, allowsMultiple = false) {
    return this.call("sendPoll", { chat_id: chatId, question: String(question).slice(0, 300), options: options.map((o) => ({ text: String(o).slice(0, 100) })), allows_multiple_answers: !!allowsMultiple, is_anonymous: true });
  }
  async downloadFile(fileId) {
    const f = await this.call("getFile", { file_id: fileId });
    if (!f?.file_path) throw new Error("File tidak ditemukan di server Telegram.");
    const res = await fetch(`${API}/file/bot${this.token}/${f.file_path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    return { buffer: Buffer.from(ab), filePath: f.file_path, url: `${API}/file/bot${this.token}/${f.file_path}` };
  }
  async deleteMessage(chatId, messageId) { return this.call("deleteMessage", { chat_id: chatId, message_id: Number(messageId) }); }
  async kick(chatId, userId) {
    // Ban lalu unban = keluarkan tanpa memblokir permanen.
    await this.call("banChatMember", { chat_id: chatId, user_id: Number(userId) });
    await this.call("unbanChatMember", { chat_id: chatId, user_id: Number(userId), only_if_banned: true });
  }
  async ban(chatId, userId, untilDate) { return this.call("banChatMember", { chat_id: chatId, user_id: Number(userId), ...(untilDate ? { until_date: untilDate } : {}) }); }
  async unban(chatId, userId) { return this.call("unbanChatMember", { chat_id: chatId, user_id: Number(userId), only_if_banned: true }); }
  async mute(chatId, userId, seconds) {
    const until = seconds > 0 ? Math.floor(Date.now() / 1000) + seconds : 0;
    return this.call("restrictChatMember", { chat_id: chatId, user_id: Number(userId), permissions: { can_send_messages: false }, ...(until ? { until_date: until } : {}) });
  }
  async unmute(chatId, userId) {
    return this.call("restrictChatMember", {
      chat_id: chatId, user_id: Number(userId),
      permissions: { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_other_messages: true, can_add_web_page_previews: true },
    });
  }
  async promote(chatId, userId) {
    return this.call("promoteChatMember", { chat_id: chatId, user_id: Number(userId), can_manage_chat: true, can_delete_messages: true, can_restrict_members: true, can_invite_users: true, can_pin_messages: true });
  }
  async demote(chatId, userId) {
    return this.call("promoteChatMember", { chat_id: chatId, user_id: Number(userId), can_manage_chat: false, can_delete_messages: false, can_restrict_members: false, can_invite_users: false, can_pin_messages: false });
  }
  async pin(chatId, messageId) { return this.call("pinChatMessage", { chat_id: chatId, message_id: Number(messageId) }); }
  async unpin(chatId, messageId) { return this.call("unpinChatMessage", messageId ? { chat_id: chatId, message_id: Number(messageId) } : { chat_id: chatId }); }
  async lockChat(chatId, locked) {
    return this.call("setChatPermissions", {
      chat_id: chatId,
      permissions: locked ? { can_send_messages: false } : { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_other_messages: true, can_add_web_page_previews: true },
    });
  }
  async setChatTitle(chatId, title) { return this.call("setChatTitle", { chat_id: chatId, title: String(title).slice(0, 128) }); }
  async setChatDescription(chatId, description) { return this.call("setChatDescription", { chat_id: chatId, description: String(description).slice(0, 255) }); }
  async getChat(chatId) { return this.call("getChat", { chat_id: chatId }); }
  async getAdmins(chatId) { return this.call("getChatAdministrators", { chat_id: chatId }); }
  async getMemberCount(chatId) { return this.call("getChatMemberCount", { chat_id: chatId }); }
  async createInviteLink(chatId) { const r = await this.call("createChatInviteLink", { chat_id: chatId }); return r.invite_link; }
  async leaveChat(chatId) { return this.call("leaveChat", { chat_id: chatId }); }
  async react(chatId, messageId, emoji) { return this.call("setMessageReaction", { chat_id: chatId, message_id: Number(messageId), reaction: [{ type: "emoji", emoji }] }); }
  async setMyCommands(cmds) { return this.call("setMyCommands", { commands: cmds.slice(0, 100) }); }
  async getUserAvatarUrl(userId) {
    const r = await this.call("getUserProfilePhotos", { user_id: Number(userId), limit: 1 });
    const sizes = r?.photos?.[0];
    if (!sizes || !sizes.length) return null;
    const f = await this.call("getFile", { file_id: sizes[sizes.length - 1].file_id });
    return f?.file_path ? `${API}/file/bot${this.token}/${f.file_path}` : null;
  }
  async dm(userId, text) { return this.send(userId, text); }

  // Admin grup (dicache 60 detik supaya tidak memanggil API di setiap pesan).
  async isAdmin(msg) {
    if (!msg.isGroup) return false;
    const k = `${msg.chatId}:${msg.senderId}`;
    const c = this.adminCache.get(k);
    if (c && Date.now() - c.at < 60000) return c.v;
    let v = false;
    try {
      const r = await this.call("getChatMember", { chat_id: msg.chatId, user_id: Number(msg.senderId) });
      v = r.status === "creator" || r.status === "administrator";
    } catch (_) {}
    this.adminCache.set(k, { at: Date.now(), v });
    return v;
  }

  stop() {
    this.running = false;
    try { this.abort?.abort(); } catch (_) {}
    this.onState("offline");
  }
}

function nameOf(u) {
  return [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id || "");
}

module.exports = { TelegramClient };
