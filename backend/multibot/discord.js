// Klien Discord tanpa library: Gateway lewat WebSocket bawaan Node 22+, REST lewat fetch.
// Alamat bisa diganti lewat env DISCORD_API_BASE / DISCORD_GATEWAY_URL (dipakai untuk tes).
const API = (process.env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/$/, "");
const GATEWAY = process.env.DISCORD_GATEWAY_URL || "wss://gateway.discord.gg";
const UA = "DiscordBot (https://ayasoft.my.id, 1.0)";

const INTENT = { GUILD_MEMBERS: 1 << 1, GUILD_MESSAGES: 1 << 9, DIRECT_MESSAGES: 1 << 12, MESSAGE_CONTENT: 1 << 15 };
const FATAL = {
  4004: "Token Discord tidak valid.",
  4010: "Shard tidak valid.",
  4011: "Bot butuh sharding (terlalu banyak server).",
  4012: "Versi gateway tidak didukung.",
  4013: "Intent tidak valid.",
  4014: "Intent ditolak Discord. Aktifkan \"Message Content Intent\" (dan \"Server Members Intent\" bila memakai welcome) di Discord Developer Portal → Bot → Privileged Gateway Intents.",
};
// Izin yang dianggap admin: ADMINISTRATOR, MANAGE_GUILD, BAN_MEMBERS, KICK_MEMBERS.
const ADMIN_BITS = 0x8n | 0x20n | 0x4n | 0x2n;

const DISCORD_EPOCH = 1420070400000n;
const snowflakeTime = (id) => { try { return Number((BigInt(id) >> 22n) + DISCORD_EPOCH); } catch { return 0; } };

class DiscordClient {
  constructor(token, { memberIntent, onMessage, onJoin, onLeave, onInteraction, onState, log }) {
    this.token = token;
    this.memberIntent = !!memberIntent;
    this.onMessage = onMessage;
    this.onJoin = onJoin;
    this.onLeave = onLeave;
    this.onInteraction = onInteraction;
    this.onState = onState || (() => {});
    this.log = log || (() => {});
    this.running = false;
    this.ws = null;
    this.seq = null;
    this.sessionId = null;
    this.resumeUrl = null;
    this.hb = null;
    this.acked = true;
    this.me = null;
    this.retry = 0;
    this.guildCache = new Map();
    this.dmCache = new Map();
    this.maxLen = 1900;
    this.platform = "discord";
  }

  async rest(method, path, body, attempt = 0) {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bot ${this.token}`, "Content-Type": "application/json", "User-Agent": UA },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 2) {
      const j = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, Math.min(10000, Math.ceil((j.retry_after || 1) * 1000))));
      return this.rest(method, path, body, attempt + 1);
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const e = new Error(data?.message || `HTTP ${res.status}`);
      e.code = res.status;
      throw e;
    }
    return data;
  }

  async start() {
    if (typeof WebSocket === "undefined") throw new Error("Discord butuh Node.js 22 atau lebih baru (WebSocket bawaan). Ganti image Node di panel ke 22.");
    this.running = true;
    this.onState("connecting");
    try {
      this.me = await this.rest("GET", "/users/@me");
    } catch (e) {
      this.running = false;
      throw new Error(e.code === 401 ? "Token Discord tidak valid." : `Gagal menghubungi Discord: ${e.message}`);
    }
    this.connect();
  }

  connect() {
    if (!this.running) return;
    const base = (this.resumeUrl && this.sessionId ? this.resumeUrl : GATEWAY).replace(/\/$/, "");
    let ws;
    try { ws = new WebSocket(`${base}/?v=10&encoding=json`); } catch (e) { return this.reconnect(); }
    this.ws = ws;
    ws.onmessage = (ev) => { try { this.onPacket(JSON.parse(String(ev.data))); } catch (e) { this.log(`Discord: ${e.message}`, "err"); } };
    ws.onerror = () => {};
    ws.onclose = (ev) => {
      ws.__closed = true;
      if (this.ws !== ws) return; // koneksi lama yang sudah diganti
      clearInterval(this.hb); this.hb = null;
      if (!this.running) return;
      if (FATAL[ev.code]) {
        this.running = false;
        return this.onState("error", { error: FATAL[ev.code] });
      }
      this.reconnect();
    };
  }

  reconnect() {
    if (!this.running) return;
    this.onState("connecting");
    this.retry += 1;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(this.retry, 5));
    setTimeout(() => this.connect(), wait);
  }

  // Tutup koneksi untuk reconnect. Bila server tidak membalas close frame (koneksi mati), paksa reconnect setelah 3 detik.
  forceClose() {
    const ws = this.ws;
    if (!ws) return;
    try { ws.close(4000); } catch (_) {}
    setTimeout(() => {
      if (this.ws === ws && !ws.__closed && this.running) {
        ws.__closed = true; ws.onclose = null; ws.onmessage = null;
        clearInterval(this.hb); this.hb = null;
        this.reconnect();
      }
    }, 3000).unref?.();
  }

  sendWs(obj) { try { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); } catch (_) {} }

  onPacket(p) {
    if (p.s != null) this.seq = p.s;
    switch (p.op) {
      case 10: { // HELLO
        const every = p.d.heartbeat_interval;
        this.acked = true;
        clearInterval(this.hb);
        setTimeout(() => this.beat(), Math.floor(every * Math.random()));
        this.hb = setInterval(() => this.beat(), every);
        if (this.sessionId) this.sendWs({ op: 6, d: { token: this.token, session_id: this.sessionId, seq: this.seq } });
        else this.sendWs({ op: 2, d: { token: this.token, intents: this.intents(), properties: { os: "linux", browser: "ayasoft", device: "ayasoft" } } });
        break;
      }
      case 11: this.acked = true; break;
      case 1: this.beat(true); break;
      case 7: this.forceClose(); break; // server minta reconnect
      case 9: // INVALID SESSION
        if (!p.d) { this.sessionId = null; this.resumeUrl = null; this.seq = null; }
        this.forceClose();
        break;
      case 0: this.dispatch(p.t, p.d); break;
    }
  }

  beat(force) {
    if (!this.acked && !force) { this.forceClose(); return; } // koneksi zombie
    this.acked = false;
    this.sendWs({ op: 1, d: this.seq });
  }

  intents() {
    return INTENT.GUILD_MESSAGES | INTENT.DIRECT_MESSAGES | INTENT.MESSAGE_CONTENT | (this.memberIntent ? INTENT.GUILD_MEMBERS : 0);
  }

  async syncSlashCommands() {
    if (!this.me?.id) return;
    let cmds = [];
    try {
      const def = require("../defaults.json");
      cmds = (def.commands || []).filter((c) => (!c.platforms || c.platforms.includes("discord")) && c.active !== false);
    } catch { return; }
    const byCat = new Map();
    const seen = new Set();
    for (const c of cmds) {
      const name = String(c.name || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const cat = String(c.cat || "general").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 28) || "general";
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push({
        type: 1,
        name,
        description: String(c.desc || c.name || "Perintah bot").slice(0, 100) || "Perintah bot",
        options: [{ name: "args", description: "Argumen (opsional)", type: 3, required: false }],
      });
    }
    const payload = [];
    for (const [cat, list] of byCat.entries()) {
      for (let i = 0; i < list.length; i += 25) {
        const chunk = list.slice(i, i + 25);
        const groupName = i === 0 ? cat : `${cat}${Math.floor(i / 25) + 1}`;
        payload.push({
          name: groupName.slice(0, 32),
          description: `Daftar perintah kategori ${cat}`,
          options: chunk,
        });
        if (payload.length >= 100) break;
      }
      if (payload.length >= 100) break;
    }
    if (!payload.length) return;
    await this.rest("PUT", `/applications/${this.me.id}/commands`, payload);
    this.log(`Discord: ${seen.size} command tersinkron dalam ${payload.length} grup slash (/).`);
  }

  async dispatch(t, d) {
    if (t === "READY") {
      this.sessionId = d.session_id;
      this.resumeUrl = d.resume_gateway_url;
      this.me = d.user || this.me;
      this.retry = 0;
      this.onState("online", { username: this.me?.username });
      this.syncSlashCommands().catch((e) => this.log(`Discord slash sync: ${e.message}`, "warn"));
    } else if (t === "RESUMED") {
      this.retry = 0;
      this.onState("online", { username: this.me?.username });
      this.syncSlashCommands().catch((e) => this.log(`Discord slash sync: ${e.message}`, "warn"));
    } else if (t === "MESSAGE_CREATE") {
      await this.handleMessage(d).catch((e) => this.log(`Discord: ${e.message}`, "err"));
    } else if (t === "GUILD_MEMBER_ADD") {
      await this.handleJoin(d).catch((e) => this.log(`Discord welcome: ${e.message}`, "warn"));
    } else if (t === "GUILD_MEMBER_REMOVE") {
      await this.handleLeave(d).catch(() => {});
    } else if (t === "INTERACTION_CREATE") {
      if (d.type === 2 && d.data?.name) {
        await this.rest("POST", `/interactions/${d.id}/${d.token}/callback`, { type: 5 }).catch(() => {});
        const firstOpt = (d.data.options || [])[0];
        let cmdName = d.data.name;
        let optArgs = "";
        if (firstOpt && firstOpt.type === 1) {
          cmdName = firstOpt.name;
          optArgs = (firstOpt.options || []).find((o) => o.name === "args")?.value || "";
        } else {
          optArgs = (d.data.options || []).find((o) => o.name === "args")?.value || "";
        }
        const fakeMsg = {
          id: d.id,
          channel_id: d.channel_id,
          guild_id: d.guild_id,
          author: d.member?.user || d.user,
          member: d.member,
          content: `.${cmdName}${optArgs ? " " + optArgs : ""}`,
          attachments: [],
        };
        await this.handleMessage(fakeMsg).catch((e) => this.log(`Discord slash: ${e.message}`, "err"));
        await this.rest("DELETE", `/webhooks/${this.me.id}/${d.token}/messages/@original`).catch(() => {});
      } else {
        await this.onInteraction?.({ platform: "discord", client: this, interaction: d }).catch((e) => this.log(`Discord interaction: ${e.message}`, "warn"));
      }
    }
  }

  async handleMessage(d) {
    const isWebhook = !!d.webhook_id;
    if (!d.author || (d.author.bot && !isWebhook && d.author.id === this.me?.id)) return;
    if (d.author.id === this.me?.id) return;
    const content = d.content || "";
    const attachments = Array.isArray(d.attachments) ? d.attachments : [];
    if (!content && !attachments.length) return;
    const isGroup = !!d.guild_id;
    const ref = d.referenced_message;
    const firstAtt = attachments[0] || null;
    const msg = {
      platform: "discord",
      client: this,
      chatId: isGroup ? d.guild_id : d.channel_id,
      channelId: d.channel_id,
      guildId: d.guild_id || null,
      chatName: "",
      isGroup,
      messageId: d.id,
      senderId: d.author.id,
      senderUsername: d.author.username || "",
      senderName: d.member?.nick || d.author.global_name || d.author.username,
      authorAvatar: d.author.avatar || "",
      authorCreatedAt: snowflakeTime(d.author.id),
      isBot: !!d.author.bot,
      isWebhook,
      text: content,
      attachments,
      media: firstAtt ? { type: String(firstAtt.content_type || "").startsWith("image/") ? "photo" : "document", url: firstAtt.url, fileName: firstAtt.filename, mime: firstAtt.content_type, fileSize: firstAtt.size || 0 } : null,
      embeds: d.embeds || [],
      memberRoles: d.member?.roles || [],
      replyTo: ref && ref.author ? {
        userId: ref.author.id,
        name: ref.author.global_name || ref.author.username,
        messageId: ref.id,
        isBot: !!ref.author.bot,
        text: ref.content || "",
        attachments: ref.attachments || [],
        media: ref.attachments?.[0] ? { type: String(ref.attachments[0].content_type || "").startsWith("image/") ? "photo" : "document", url: ref.attachments[0].url, fileName: ref.attachments[0].filename, mime: ref.attachments[0].content_type, fileSize: ref.attachments[0].size || 0 } : null,
      } : null,
      mentions: (d.mentions || []).filter((u) => u.id !== this.me?.id).map((u) => ({ userId: u.id, name: u.global_name || u.username })),
    };
    msg.reply = (text) => this.send(d.channel_id, text, { replyTo: d.id });
    msg.say = (text) => this.send(d.channel_id, text);
    msg.remove = () => this.deleteMessage(d.channel_id, d.id);
    await this.onMessage(msg);
  }

  async handleJoin(d) {
    if (!d.user || (this.me && d.user.id === this.me.id)) return;
    const g = await this.guildInfo(d.guild_id);
    await this.onJoin?.({
      platform: "discord", chatId: d.guild_id, chatName: g.name, userId: d.user.id,
      isBot: !!d.user.bot, createdAt: snowflakeTime(d.user.id),
      name: d.nick || d.user.global_name || d.user.username, client: this,
      say: (text) => g.systemChannel ? this.send(g.systemChannel, text) : Promise.resolve(),
    });
  }

  async handleLeave(d) {
    if (!d.user || (this.me && d.user.id === this.me.id)) return;
    const g = await this.guildInfo(d.guild_id).catch(() => ({ name: "server", systemChannel: null }));
    await this.onLeave?.({
      platform: "discord", chatId: d.guild_id, chatName: g.name, userId: d.user.id,
      name: d.user.global_name || d.user.username, client: this,
      say: (text) => g.systemChannel ? this.send(g.systemChannel, text) : Promise.resolve(),
    });
  }

  async guildInfo(guildId) {
    const c = this.guildCache.get(guildId);
    if (c && Date.now() - c.at < 300000) return c;
    const [g, roles] = await Promise.all([this.rest("GET", `/guilds/${guildId}`), this.rest("GET", `/guilds/${guildId}/roles`)]);
    const info = { at: Date.now(), name: g.name, ownerId: g.owner_id, systemChannel: g.system_channel_id, roles: new Map(roles.map((r) => [r.id, BigInt(r.permissions)])), everyone: guildId };
    this.guildCache.set(guildId, info);
    return info;
  }

  async isAdmin(msg) {
    if (!msg.isGroup) return false;
    try {
      const g = await this.guildInfo(msg.chatId);
      if (g.ownerId === msg.senderId) return true;
      let perms = g.roles.get(g.everyone) || 0n;
      for (const r of msg.memberRoles || []) perms |= g.roles.get(r) || 0n;
      return (perms & ADMIN_BITS) !== 0n;
    } catch (_) { return false; }
  }

  async send(channelId, text, opts = {}) {
    const useEmbed = !opts.embeds && !opts.raw && typeof text === "string" && text.trim().length > 0;
    const embeds = opts.embeds || (useEmbed ? [{
      description: text.slice(0, 4096),
      color: 0x2563eb,
      footer: { text: "AyaSoft Bot • ayasoft.my.id" },
      timestamp: new Date().toISOString(),
    }] : undefined);
    return this.rest("POST", `/channels/${channelId}/messages`, {
      content: useEmbed ? "" : text,
      allowed_mentions: opts.allowMentions ? { parse: ["users", "roles", "everyone"] } : { parse: [] },
      ...(embeds ? { embeds } : {}),
      ...(opts.components ? { components: opts.components } : {}),
      ...(opts.replyTo ? { message_reference: { message_id: opts.replyTo, fail_if_not_exists: false } } : {}),
    });
  }
  async sendEmbed(channelId, embed, opts = {}) {
    return this.send(channelId, opts.content || "", { ...opts, embeds: [embed] });
  }
  async sendFile(channelId, buffer, filename, content = "") {
    const form = new FormData();
    form.append("payload_json", JSON.stringify({ content: content || undefined, allowed_mentions: { parse: [] } }));
    form.append("files[0]", new Blob([buffer]), filename);
    const res = await fetch(`${API}/channels/${channelId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${this.token}`, "User-Agent": UA },
      body: form,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
    return data;
  }
  async editMessage(channelId, messageId, payload) { return this.rest("PATCH", `/channels/${channelId}/messages/${messageId}`, payload); }
  async addReaction(channelId, messageId, emoji) { return this.rest("PUT", `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`); }
  async removeReaction(channelId, messageId, emoji) { return this.rest("DELETE", `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`); }
  async deleteMessage(channelId, messageId) { return this.rest("DELETE", `/channels/${channelId}/messages/${messageId}`); }
  async bulkDelete(channelId, count) {
    const n = Math.max(1, Math.min(100, count));
    const msgs = await this.rest("GET", `/channels/${channelId}/messages?limit=${n}`);
    if (!Array.isArray(msgs) || !msgs.length) return 0;
    const cutoff = Date.now() - 14 * 86400 * 1000;
    const fresh = msgs.filter((m) => snowflakeTime(m.id) > cutoff).map((m) => m.id);
    if (fresh.length >= 2) {
      await this.rest("POST", `/channels/${channelId}/messages/bulk-delete`, { messages: fresh });
    } else if (fresh.length === 1) {
      await this.deleteMessage(channelId, fresh[0]);
    }
    return msgs.length;
  }
  async getChannelMessages(channelId, limit = 50) { return this.rest("GET", `/channels/${channelId}/messages?limit=${Math.min(100, limit)}`); }
  async crosspost(channelId, messageId) { return this.rest("POST", `/channels/${channelId}/messages/${messageId}/crosspost`); }
  async kick(guildId, userId) { return this.rest("DELETE", `/guilds/${guildId}/members/${userId}`); }
  async ban(guildId, userId) { return this.rest("PUT", `/guilds/${guildId}/bans/${userId}`, { delete_message_seconds: 0 }); }
  async softban(guildId, userId) {
    await this.rest("PUT", `/guilds/${guildId}/bans/${userId}`, { delete_message_seconds: 604800 });
    return this.rest("DELETE", `/guilds/${guildId}/bans/${userId}`);
  }
  async unban(guildId, userId) { return this.rest("DELETE", `/guilds/${guildId}/bans/${userId}`); }
  async timeout(guildId, userId, seconds) {
    const until = seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null;
    return this.rest("PATCH", `/guilds/${guildId}/members/${userId}`, { communication_disabled_until: until });
  }
  async setNick(guildId, userId, nick) { return this.rest("PATCH", `/guilds/${guildId}/members/${userId}`, { nick: nick || null }); }
  async addRole(guildId, userId, roleId) { return this.rest("PUT", `/guilds/${guildId}/members/${userId}/roles/${roleId}`); }
  async removeRole(guildId, userId, roleId) { return this.rest("DELETE", `/guilds/${guildId}/members/${userId}/roles/${roleId}`); }
  async getGuild(guildId) { return this.rest("GET", `/guilds/${guildId}?with_counts=true`); }
  async getChannels(guildId) { return this.rest("GET", `/guilds/${guildId}/channels`); }
  async getRoles(guildId) { return this.rest("GET", `/guilds/${guildId}/roles`); }
  async getBans(guildId) { return this.rest("GET", `/guilds/${guildId}/bans`); }
  async getInvites(guildId) { return this.rest("GET", `/guilds/${guildId}/invites`); }
  async getAuditLogs(guildId, limit = 10) { return this.rest("GET", `/guilds/${guildId}/audit-logs?limit=${limit}`); }
  async getUser(userId) { return this.rest("GET", `/users/${userId}`); }
  async getMember(guildId, userId) { return this.rest("GET", `/guilds/${guildId}/members/${userId}`); }
  async createRole(guildId, { name, color }) { return this.rest("POST", `/guilds/${guildId}/roles`, { name, ...(color !== undefined ? { color } : {}) }); }
  async editRole(guildId, roleId, patch) { return this.rest("PATCH", `/guilds/${guildId}/roles/${roleId}`, patch); }
  async deleteRole(guildId, roleId) { return this.rest("DELETE", `/guilds/${guildId}/roles/${roleId}`); }
  async setChannelSlowmode(channelId, seconds) { return this.rest("PATCH", `/channels/${channelId}`, { rate_limit_per_user: Math.max(0, Math.min(21600, seconds)) }); }
  async setChannelOverwrite(channelId, targetId, allowBits, denyBits, type = 0) {
    return this.rest("PUT", `/channels/${channelId}/permissions/${targetId}`, { allow: String(allowBits), deny: String(denyBits), type });
  }
  async createChannel(guildId, payload) { return this.rest("POST", `/guilds/${guildId}/channels`, payload); }
  async editChannel(channelId, payload) { return this.rest("PATCH", `/channels/${channelId}`, payload); }
  async deleteChannel(channelId) { return this.rest("DELETE", `/channels/${channelId}`); }
  async answerInteraction(id, token, data) { return this.rest("POST", `/interactions/${id}/${token}/callback`, { type: 4, data }); }
  async leaveGuild(guildId) { return this.rest("DELETE", `/users/@me/guilds/${guildId}`); }
  setPresence(status = "online", text = "AyaSoft Bot") {
    this.sendWs({ op: 3, d: { since: null, activities: text ? [{ name: text, type: 0 }] : [], status, afk: false } });
  }
  async dm(userId, text) {
    let ch = this.dmCache.get(userId);
    if (!ch) { ch = (await this.rest("POST", "/users/@me/channels", { recipient_id: userId })).id; this.dmCache.set(userId, ch); }
    return this.send(ch, text);
  }

  stop() {
    this.running = false;
    clearInterval(this.hb); this.hb = null;
    try { this.ws?.close(1000); } catch (_) {}
    this.onState("offline");
  }
}

module.exports = { DiscordClient };
