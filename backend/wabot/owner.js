const crypto = require("crypto");
const { loadUpdates, saveUpdates, formatReleaseMessage, resolveChannelJid } = require("./channel_updater");
const fb = require("./feedback");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const config = require("./config");
const { db, saveDB, getUser } = require("./db");
const { captureQuotedPayload, removeStoredFile } = require("./media_store");

function ensureOwnerStore() {
  if (!db.owner) db.owner = {};
  const o = db.owner;
  if (!o.toggles) o.toggles = {};
  if (!o.banned) o.banned = [];
  if (!o.extraOwners) o.extraOwners = [];
  if (!o.responses) o.responses = {};
  if (!o.redeem) o.redeem = {};
  if (!o.premiumGroups) o.premiumGroups = [];
  if (!o.sewaGroups) o.sewaGroups = {};
  if (!o.muteGroups) o.muteGroups = [];
  if (!o.selfGroups) o.selfGroups = [];
  return o;
}

const OWNER_TOGGLES = new Set([
  "anticallnoblock", "antideletepc", "autonexara", "autoread", "autotype",
  "blockpc", "buttonmode", "globalgamemode", "greeting", "grouponlypremium",
  "levellingpc", "mutebc", "onlygroup", "onlyindo", "onlyprem", "pconlyprem"
]);

function normalizePhone(raw) {
  let num = (raw || "").replace(/[^0-9]/g, "");
  if (num.startsWith("08")) num = "62" + num.slice(1);
  return num.length >= 8 ? num : null;
}

function getTargetNum(msg, args) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (ctx?.mentionedJid?.length) return normalizePhone(ctx.mentionedJid[0].replace(/@.+$/, ""));
  if (ctx?.participant) return normalizePhone(ctx.participant.replace(/@.+$/, ""));
  return normalizePhone(args.join(" "));
}

function getAmount(args, hasMentionOrReply) {
  const idx = hasMentionOrReply ? 0 : 1;
  const val = parseInt(args[idx] ?? args[0], 10);
  return Number.isFinite(val) ? val : null;
}

async function handleOwnerCommands(sock, msg, command, args, ctxInfo) {
  const { jid, isOwner, senderNum } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });

  if (!isOwner) {
    await reply(fb.ownerOnly);
    return true;
  }

  const o = ensureOwnerStore();

  // 1. Toggle global on/off
  if (OWNER_TOGGLES.has(command)) {
    const opt = (args[0] || "").toLowerCase();
    if (opt !== "on" && opt !== "off") {
      await reply(`Status *${command}*: *${o.toggles[command] ? "on" : "off"}*\nGunakan: ${command} on atau ${command} off`);
      return true;
    }
    o.toggles[command] = opt === "on";
    if (command === "autoread") config.autoRead = opt === "on";
    saveDB(db);
    await reply(fb.toggleSuccess(command, opt === "on"));
    return true;
  }

  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const hasRef = !!(ctx?.mentionedJid?.length || ctx?.participant);

  switch (command) {
    case "setopenaikey": {
      const k = (args[0] || "").trim();
      if (!k) return reply("Gunakan: .setopenaikey <ayasoft-... / gsk_... / AIza... / sk-...>");
      if (k === "ayasoft" || k.startsWith("ayasoft-")) {
        const valid = Array.isArray(o.customKeys) && o.customKeys.includes(k);
        if (!valid) return reply("Custom key tidak ditemukan. Buat dulu dengan .genkey.");
      }
      o.openaiKey = k;
      saveDB(db);
      return reply(fb.success);
    }

    case "setrbgkey": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const k = (args[0] || "").trim();
      if (!k) return reply("Gunakan: .setrbgkey <api_key_removebg>");
      o.removeBgKey = k;
      saveDB(db);
      return reply(fb.success);
    }

    case "setmasterkey": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const k = (args[0] || "").trim();
      if (!k) return reply("Gunakan: .setmasterkey <gsk_... / AIza... / sk-...>");
      o.masterAiKey = k;
      saveDB(db);
      return reply(fb.success);
    }

    case "genkey": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      if (!Array.isArray(o.customKeys)) o.customKeys = [];
      const raw = (args[0] || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      const newKey = raw
        ? (raw === "ayasoft" || raw.startsWith("ayasoft-") ? raw : `ayasoft-${raw}`)
        : `ayasoft-${crypto.randomBytes(4).toString("hex")}`;
      if (!o.customKeys.includes(newKey)) {
        o.customKeys.push(newKey);
        saveDB(db);
      }
      return reply(`Key custom dibuat:\n${newKey}\n\nAktifkan dengan: .setopenaikey ${newKey}`);
    }

    case "delkey": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const k = (args[0] || "").trim();
      if (!k) return reply("Gunakan: .delkey <ayasoft-...>");
      o.customKeys = (o.customKeys || []).filter((x) => x !== k);
      if (o.openaiKey === k) o.openaiKey = "";
      saveDB(db);
      return reply(fb.success);
    }

    case "listkey": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const keys = o.customKeys || [];
      if (!keys.length) return reply("Belum ada custom key. Buat dengan .genkey");
      return reply(`*Daftar Custom Key Ayasoft (${keys.length})*\n\n` + keys.map((k, i) => `${i + 1}. ${k}`).join("\n"));
    }

    case "setch": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const target = args[0];
      if (!target) {
        const cur = loadUpdates().channelJid;
        return reply(cur ? `Channel saat ini: ${cur}\nGunakan: .setch <link_channel / id@newsletter>` : "Gunakan: `.setch <link_channel / id@newsletter>`");
      }
      try {
        const chJid = await resolveChannelJid(sock, target);
        if (!chJid) return reply(fb.invalidLink);
        const data = loadUpdates();
        data.channelJid = chJid;
        saveUpdates(data);
        await reply(fb.success);
      } catch (err) {
        console.error("[SETCH]", err.message);
        await reply(fb.error);
      }
      return true;
    }

    case "autoupch": {
      const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
      if (!isDev) return reply(fb.ownerOnly);
      const opt = (args[0] || "").toLowerCase();
      const data = loadUpdates();
      if (opt === "on") {
        data.autoPost = true;
        saveUpdates(data);
        return reply(fb.success);
      }
      if (opt === "off") {
        data.autoPost = false;
        saveUpdates(data);
        return reply(fb.success);
      }
      return reply(`Status *autoupch*: *${data.autoPost ? "on" : "off"}*\nGunakan: .autoupch on atau .autoupch off`);
    }

    case "upsw": {
      const ctx = msg.message?.extendedTextMessage?.contextInfo || msg.message?.imageMessage?.contextInfo || msg.message?.videoMessage?.contextInfo;
      const qMsg = ctx?.quotedMessage?.ephemeralMessage?.message || ctx?.quotedMessage || null;
      const selfMsg = msg.message?.ephemeralMessage?.message || msg.message || {};
      const mediaMsg = (qMsg?.imageMessage || qMsg?.videoMessage || qMsg?.audioMessage)
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: qMsg }
        : ((selfMsg?.imageMessage || selfMsg?.videoMessage || selfMsg?.audioMessage) ? { key: msg.key, message: selfMsg } : null);
      const quotedText = (qMsg?.conversation || qMsg?.extendedTextMessage?.text || "").trim();
      const text = args.join(" ").trim() || quotedText;

      if (!mediaMsg && !text) {
        return reply("Gunakan: .upsw <teks>, atau kirim/reply *foto / video / audio* dengan .upsw [caption].");
      }

      try {
        const recipients = new Set();
        const extra = ensureOwnerStore().extraOwners || [];
        for (const num of [...(config.ownerNumbers || []), ...extra]) {
          const clean = String(num).replace(/[^0-9]/g, "");
          if (clean) recipients.add(`${clean}@s.whatsapp.net`);
        }
        if (senderJid) recipients.add(senderJid);
        for (const uid of Object.keys(db.users || {})) {
          const clean = String(uid).replace(/[^0-9]/g, "");
          if (clean) recipients.add(`${clean}@s.whatsapp.net`);
        }
        const statusJidList = [...recipients];

        if (mediaMsg) {
          const buf = await downloadMediaMessage(mediaMsg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
          const m = mediaMsg.message;
          const caption = text || m.imageMessage?.caption || m.videoMessage?.caption || "";
          if (m.imageMessage) {
            await sock.sendMessage("status@broadcast", { image: buf, caption }, { statusJidList });
          } else if (m.videoMessage) {
            await sock.sendMessage("status@broadcast", { video: buf, caption }, { statusJidList });
          } else if (m.audioMessage) {
            await sock.sendMessage("status@broadcast", { audio: buf, mimetype: m.audioMessage.mimetype || "audio/mp4" }, { statusJidList });
          }
        } else {
          await sock.sendMessage("status@broadcast", { text }, { backgroundColor: "#1a1a2e", font: 1, statusJidList });
        }
        return reply(fb.success);
      } catch (err) {
        console.error("[UPSW]", err.message);
        return reply(fb.error);
      }
    }

    case "upch": {
      const data = loadUpdates();
      const firstArg = (args[0] || "").trim();
      const hasInlineCh = /whatsapp\.com\/channel\/[A-Za-z0-9_-]+/i.test(firstArg) || firstArg.endsWith("@newsletter");
      const rawTargetCh = hasInlineCh ? firstArg : data.channelJid;
      const text = (hasInlineCh ? args.slice(1) : args).join(" ").trim();

      if (!rawTargetCh) {
        return reply("Channel belum diatur. Gunakan .upch <link_channel> <teks> atau atur default via .setch <link_channel>.");
      }
      const unwrap = (m) => {
        let cur = m;
        for (let i = 0; i < 4 && cur; i++) {
          if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message;
          else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message;
          else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message;
          else if (cur.documentWithCaptionMessage?.message) cur = cur.documentWithCaptionMessage.message;
          else break;
        }
        return cur || {};
      };
      const rawMsg = unwrap(msg.message);
      const ctx = rawMsg.extendedTextMessage?.contextInfo || rawMsg.imageMessage?.contextInfo || rawMsg.videoMessage?.contextInfo || rawMsg.documentMessage?.contextInfo;
      const qMsg = unwrap(ctx?.quotedMessage);
      const isMedia = (m) => !!(m.imageMessage || m.videoMessage || m.audioMessage || m.stickerMessage || m.documentMessage);
      const target = isMedia(qMsg)
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: qMsg }
        : (isMedia(rawMsg) ? { key: msg.key, message: rawMsg } : null);

      if (!target && !text) {
        return reply("Gunakan: .upch <link_channel> <teks>, .upch <teks>, atau reply *foto/video/audio/VN/stiker/dokumen* dengan .upch [link_channel] [caption].");
      }
      try {
        let chJid = rawTargetCh;
        if (!chJid.endsWith("@newsletter")) {
          const resolved = await resolveChannelJid(sock, chJid);
          if (!resolved) return reply(fb.invalidLink);
          chJid = resolved;
          if (!hasInlineCh) {
            data.channelJid = resolved;
            saveUpdates(data);
          }
        }
        if (target) {
          const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
          const m = target.message;
          if (m.imageMessage) {
            await sock.sendMessage(chJid, { image: buf, caption: text || m.imageMessage.caption || "" });
          } else if (m.videoMessage) {
            await sock.sendMessage(chJid, { video: buf, caption: text || m.videoMessage.caption || "" });
          } else if (m.audioMessage) {
            await sock.sendMessage(chJid, {
              audio: buf,
              mimetype: m.audioMessage.mimetype || "audio/mpeg",
              ptt: !!m.audioMessage.ptt
            });
          } else if (m.stickerMessage) {
            await sock.sendMessage(chJid, { sticker: buf });
          } else if (m.documentMessage) {
            await sock.sendMessage(chJid, {
              document: buf,
              mimetype: m.documentMessage.mimetype || "application/octet-stream",
              fileName: m.documentMessage.fileName || "file",
              caption: text || m.documentMessage.caption || ""
            });
          }
        } else if (text.toLowerCase() === "latest") {
          const isDev = senderNum === (config.ownerNumbers?.[0] || "6283182359943");
          if (!isDev) return reply(fb.ownerOnly);
          const latest = data.releases?.[0];
          if (!latest) return reply("Belum ada data rilis di updates.json.");
          await sock.sendMessage(chJid, { text: formatReleaseMessage(latest) });
          if (!hasInlineCh) {
            data.lastPostedVersion = latest.version;
            saveUpdates(data);
          }
        } else {
          await sock.sendMessage(chJid, { text });
        }
        await reply(fb.success);
      } catch (err) {
        console.error("[UPCH]", err.message);
        await reply(fb.error);
      }
      return true;
    }

    // --- ECONOMY & STATS ---
    case "addbalance":
    case "delbalance":
    case "addlevel":
    case "dellevel":
    case "addlimit":
    case "dellimit":
    case "addxp":
    case "delxp": {
      const num = getTargetNum(msg, args);
      const amt = getAmount(args, hasRef);
      if (!num || !amt || amt <= 0) {
        return reply(`Gunakan: ${command} @user <jumlah> atau ${command} 628xxx <jumlah>`);
      }
      const u = getUser(num, num);
      const isAdd = command.startsWith("add");
      const field = command.slice(3); // balance | level | limit | xp
      if (field === "limit" && u.limit === "Unlimited") {
        return reply(`Limit @${num} saat ini Unlimited.`, { mentions: [`${num}@s.whatsapp.net`] });
      }
      const cur = Number(u[field]) || 0;
      u[field] = isAdd ? cur + amt : Math.max(0, cur - amt);
      saveDB(db);
      return reply(`${field.toUpperCase()} @${num} sekarang: *${u[field]}*.`, { mentions: [`${num}@s.whatsapp.net`] });
    }

    case "resetbalance":
    case "resetlevel":
    case "resetlimit":
    case "resetxp":
    case "resetpremium": {
      const field = command.slice(5);
      for (const u of Object.values(db.users || {})) {
        if (field === "balance") u.balance = 50;
        else if (field === "level") u.level = 0;
        else if (field === "xp") u.xp = 0;
        else if (field === "limit" && u.status === "Free") u.limit = 25;
        else if (field === "premium" && u.status === "Premium") {
          u.status = "Free";
          u.limit = 25;
        }
      }
      saveDB(db);
      return reply(`Data *${field}* seluruh user telah direset.`);
    }

    // --- BAN & BLOCK ---
    case "ban":
    case "unban": {
      const num = getTargetNum(msg, args);
      if (!num) return reply(`Tag atau masukkan nomor. Contoh: ${command} 628xxx`);
      if (command === "ban") {
        if (!o.banned.includes(num)) o.banned.push(num);
        saveDB(db);
        return reply(`@${num} diblokir dari penggunaan bot.`, { mentions: [`${num}@s.whatsapp.net`] });
      }
      o.banned = o.banned.filter((x) => x !== num);
      saveDB(db);
      return reply(`@${num} dihapus dari daftar ban.`, { mentions: [`${num}@s.whatsapp.net`] });
    }

    case "block":
    case "unblock": {
      const num = getTargetNum(msg, args);
      if (!num) return reply(`Tag atau masukkan nomor. Contoh: ${command} 628xxx`);
      await sock.updateBlockStatus(`${num}@s.whatsapp.net`, command);
      return reply(`Status WhatsApp @${num}: *${command}*.`, { mentions: [`${num}@s.whatsapp.net`] });
    }

    // --- AUTO-RESPONSE ---
    case "addrespon": {
      const raw = args.join(" ").trim();
      const quotedPayload = await captureQuotedPayload(msg, jid);

      let key = "";
      let entry = null;
      if (quotedPayload && raw && !raw.includes("|")) {
        key = raw;
        entry = quotedPayload;
      } else {
        const [kRaw, ...rest] = raw.split("|");
        key = (kRaw || "").trim();
        const val = rest.join("|").trim();
        if (key && val) entry = { type: "text", content: val };
      }

      if (!key || !entry) {
        return reply("Reply pesan/foto/video/stiker/audio lalu ketik addres <kata_kunci>, atau gunakan addres kata|balasan.");
      }
      const kLow = key.toLowerCase();
      if (o.responses[kLow]) removeStoredFile(o.responses[kLow]);
      o.responses[kLow] = entry;
      saveDB(db);
      return reply(`Auto-respon global *${key}* (${entry.type}) disimpan.`);
    }

    case "delrespon": {
      const key = args.join(" ").trim().toLowerCase();
      if (!key || !o.responses[key]) return reply("Kata kunci respon tidak ditemukan.");
      removeStoredFile(o.responses[key]);
      delete o.responses[key];
      saveDB(db);
      return reply(`Auto-respon *${key}* dihapus.`);
    }

    case "listrespon": {
      const keys = Object.keys(o.responses);
      if (!keys.length) return reply("Belum ada auto-respon tersimpan.");
      return reply(`*Daftar Auto-Respon (${keys.length})*\n\n${keys.map((k, i) => `${i + 1}. ${k}`).join("\n")}`);
    }

    case "resetresponse": {
      o.responses = {};
      saveDB(db);
      return reply("Semua auto-respon telah dihapus.");
    }

    // --- REDEEM CODES ---
    case "createredeem": {
      const code = (args[0] || "").toUpperCase();
      const reward = parseInt(args[1], 10) || 100;
      const maxUse = parseInt(args[2], 10) || 1;
      if (!code) return reply("Gunakan: createredeem <KODE> [balance] [maks_klaim]");
      o.redeem[code] = { reward, maxUse, usedBy: [] };
      saveDB(db);
      return reply(`Kode redeem *${code}* dibuat (Reward: ${reward} Balance, Maks: ${maxUse}x).`);
    }

    case "deleteredeem": {
      const code = (args[0] || "").toUpperCase();
      if (!code || !o.redeem[code]) return reply("Kode redeem tidak ditemukan.");
      delete o.redeem[code];
      saveDB(db);
      return reply(`Kode redeem *${code}* dihapus.`);
    }

    case "inforedeem": {
      const code = (args[0] || "").toUpperCase();
      const r = o.redeem[code];
      if (!r) return reply("Kode redeem tidak ditemukan.");
      return reply(`*Redeem ${code}*\n• Reward: ${r.reward} Balance\n• Dipakai: ${r.usedBy.length}/${r.maxUse}`);
    }

    case "listredeem": {
      const entries = Object.entries(o.redeem);
      if (!entries.length) return reply("Belum ada kode redeem aktif.");
      const lines = entries.map(([c, r], i) => `${i + 1}. ${c} (${r.reward} Bal · ${r.usedBy.length}/${r.maxUse})`).join("\n");
      return reply(`*Daftar Redeem*\n\n${lines}`);
    }

    // --- OWNER MANAGEMENT (addowner, delowner, listowner) ---
    case "addowner": {
      const num = getTargetNum(msg, args);
      if (!num) return reply("Tag, reply, atau masukkan nomor. Contoh: .addowner 6281234567890");
      if (config.ownerNumbers.includes(num) || o.extraOwners.includes(num)) {
        return reply(`@${num} sudah terdaftar sebagai owner.`, { mentions: [`${num}@s.whatsapp.net`] });
      }
      o.extraOwners.push(num);
      const u = getUser(num, num);
      u.status = "Owner";
      u.limit = "Unlimited";
      saveDB(db);
      return reply(`@${num} Success. ditambahkan sebagai owner bot.`, { mentions: [`${num}@s.whatsapp.net`] });
    }

    case "delowner": {
      const num = getTargetNum(msg, args);
      if (!num) return reply("Tag, reply, atau masukkan nomor. Contoh: .delowner 6281234567890");
      if (config.ownerNumbers.includes(num)) {
        return reply("Nomor owner utama di config.js tidak bisa dihapus lewat command.");
      }
      if (!o.extraOwners.includes(num)) {
        return reply(`@${num} tidak ada di daftar owner tambahan.`, { mentions: [`${num}@s.whatsapp.net`] });
      }
      o.extraOwners = o.extraOwners.filter((x) => x !== num);
      if (db.users[num] && db.users[num].status === "Owner") {
        db.users[num].status = "Free";
        db.users[num].limit = 25;
      }
      saveDB(db);
      return reply(`@${num} dihapus dari daftar owner bot.`, { mentions: [`${num}@s.whatsapp.net`] });
    }

    case "listowner": {
      const all = [...new Set([...(config.ownerNumbers || []), ...(o.extraOwners || [])])];
      const mentions = all.map((n) => `${n}@s.whatsapp.net`);
      const lines = all.map((n, i) => `${i + 1}. @${n}${config.ownerNumbers.includes(n) ? " (Utama)" : ""}`).join("\n");
      return reply(`*Daftar Owner Bot (${all.length})*\n\n${lines}`, { mentions });
    }

    // --- SEWA GRUP (addsewa, delsewa, ceksewa, listsewa, cleangroupsewa) ---
    case "addsewa": {
      let gid = jid.endsWith("@g.us") ? jid : null;
      let durRaw = args[0] || "";
      if (args[0]?.endsWith("@g.us")) {
        gid = args[0];
        durRaw = args[1] || "";
      }
      if (!gid) return reply("Gunakan di dalam grup (.addsewa 30d) atau sertakan ID grup (.addsewa 120363xxx@g.us 30d).");
      const m = durRaw.toLowerCase().match(/^(\d+)(d|h|m|w)?$/);
      if (!m) return reply("Format durasi tidak valid. Contoh: 30d (30 hari), 7d, 2w (2 minggu), 1m (1 bulan), atau 12h (12 jam).");
      const val = parseInt(m[1], 10);
      const unit = m[2] || "d";
      const mult = unit === "h" ? 3600000 : unit === "w" ? 7 * 86400000 : unit === "m" ? 30 * 86400000 : 86400000;
      const now = Date.now();
      const baseTime = o.sewaGroups[gid]?.expiresAt > now ? o.sewaGroups[gid].expiresAt : now;
      const expiresAt = baseTime + val * mult;
      o.sewaGroups[gid] = { expiresAt, addedAt: now };
      saveDB(db);
      const expStr = new Date(expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
      return reply(`Sewa grup ${gid} aktif sampai *${expStr} WIB*.`);
    }

    case "delsewa": {
      const gid = args[0]?.endsWith("@g.us") ? args[0] : (jid.endsWith("@g.us") ? jid : null);
      if (!gid || !o.sewaGroups[gid]) return reply("Grup ini tidak terdaftar di daftar sewa.");
      delete o.sewaGroups[gid];
      saveDB(db);
      return reply(`Status sewa grup ${gid} telah dihapus.`);
    }

    case "ceksewa":
    case "cekgroupsewa": {
      const gid = args[0]?.endsWith("@g.us") ? args[0] : (jid.endsWith("@g.us") ? jid : null);
      if (!gid || !o.sewaGroups[gid]) return reply("Grup ini belum terdaftar sewa.");
      const rem = o.sewaGroups[gid].expiresAt - Date.now();
      if (rem <= 0) return reply("Masa sewa grup ini sudah habis.");
      const days = Math.floor(rem / 86400000);
      const hours = Math.floor((rem % 86400000) / 3600000);
      const expStr = new Date(o.sewaGroups[gid].expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
      return reply(`*Status Sewa Grup*\n• Sisa waktu : *${days} hari ${hours} jam*\n• Berakhir   : ${expStr} WIB`);
    }

    case "listsewa": {
      const entries = Object.entries(o.sewaGroups || {});
      if (!entries.length) return reply("Belum ada grup yang terdaftar sewa.");
      const now = Date.now();
      const lines = entries.map(([g, info], i) => {
        const rem = info.expiresAt - now;
        const st = rem > 0 ? `${Math.ceil(rem / 86400000)} hari lagi` : "Expired";
        return `${i + 1}. ${g} — ${st}`;
      }).join("\n");
      return reply(`*Daftar Grup Sewa (${entries.length})*\n\n${lines}`);
    }

    case "cleangroupsewa": {
      const now = Date.now();
      let removed = 0;
      for (const [g, info] of Object.entries(o.sewaGroups || {})) {
        if (info.expiresAt <= now) {
          delete o.sewaGroups[g];
          removed++;
        }
      }
      saveDB(db);
      return reply(`Pembersihan selesai: *${removed}* grup sewa kedaluwarsa dihapus.`);
    }

    // --- PREMIUM GROUP & GROUP CONTROL ---
    case "addpremiumgroup":
    case "premiumgroup": {
      const gid = args[0]?.endsWith("@g.us") ? args[0] : (jid.endsWith("@g.us") ? jid : null);
      if (!gid) return reply("Gunakan di dalam grup atau sertakan ID grup.");
      if (!o.premiumGroups.includes(gid)) o.premiumGroups.push(gid);
      saveDB(db);
      return reply(`Grup ${gid} ditambahkan ke daftar premium.`);
    }

    case "delpremiumgroup": {
      const gid = args[0]?.endsWith("@g.us") ? args[0] : (jid.endsWith("@g.us") ? jid : null);
      if (!gid) return reply("Gunakan di dalam grup atau sertakan ID grup.");
      o.premiumGroups = o.premiumGroups.filter((x) => x !== gid);
      saveDB(db);
      return reply(`Grup ${gid} dihapus dari daftar premium.`);
    }

    case "listpremiumgroup": {
      if (!o.premiumGroups.length) return reply("Belum ada grup premium.");
      return reply(`*Grup Premium (${o.premiumGroups.length})*\n\n${o.premiumGroups.map((g, i) => `${i + 1}. ${g}`).join("\n")}`);
    }

    case "join": {
      const link = args[0] || "";
      const m = link.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i);
      if (!m) return reply("Masukkan link undangan grup WhatsApp yang valid.");
      const res = await sock.groupAcceptInvite(m[1]);
      return reply(`Success. bergabung ke grup (${res}).`);
    }

    case "leavegcbyid": {
      const gid = args[0];
      if (!gid?.endsWith("@g.us")) return reply("Masukkan ID grup yang valid (...@g.us).");
      await sock.groupLeave(gid);
      return reply(`Bot keluar dari grup ${gid}.`);
    }

    case "leaveall": {
      const groups = Object.keys(await sock.groupFetchAllParticipating());
      for (const gid of groups) await sock.groupLeave(gid).catch(() => {});
      return reply(`Bot keluar dari ${groups.length} grup.`);
    }

    case "chatgroup": {
      const gid = args[0];
      const text = args.slice(1).join(" ").trim();
      if (!gid?.endsWith("@g.us") || !text) return reply("Gunakan: chatgroup <id_grup> <pesan>");
      await sock.sendMessage(gid, { text });
      return reply(`Pesan terkirim ke ${gid}.`);
    }

    case "refreshgroupbyid": {
      const gid = args[0];
      if (!gid?.endsWith("@g.us")) return reply("Masukkan ID grup yang valid.");
      const meta = await sock.groupMetadata(gid);
      return reply(`Metadata grup *${meta.subject}* (${meta.participants.length} anggota) diperbarui.`);
    }

    case "selfbyid":
    case "publicbyid":
    case "mutebyid": {
      const gid = args[0];
      if (!gid?.endsWith("@g.us")) return reply(`Gunakan: ${command} <id_grup>`);
      if (command === "selfbyid" && !o.selfGroups.includes(gid)) o.selfGroups.push(gid);
      if (command === "publicbyid") o.selfGroups = o.selfGroups.filter((x) => x !== gid);
      if (command === "mutebyid") {
        if (o.muteGroups.includes(gid)) o.muteGroups = o.muteGroups.filter((x) => x !== gid);
        else o.muteGroups.push(gid);
      }
      saveDB(db);
      return reply(`Pengaturan ${command} untuk ${gid} diperbarui.`);
    }

    // --- BROADCAST ---
    case "bcgroup":
    case "bchidetag":
    case "bcgchidetag": {
      const text = args.join(" ").trim();
      if (!text) return reply(`Masukkan pesan broadcast. Contoh: ${command} Halo semua`);
      const groups = await sock.groupFetchAllParticipating();
      const gids = Object.keys(groups);
      const hide = command.includes("hidetag");
      let ok = 0;
      for (const gid of gids) {
        try {
          const mentions = hide ? groups[gid].participants.map((p) => p.id) : undefined;
          await sock.sendMessage(gid, { text, mentions });
          ok++;
        } catch {}
      }
      return reply(`Broadcast selesai: terkirim ke *${ok}/${gids.length}* grup.`);
    }

    case "broadcast":
    case "bcpc": {
      const text = args.join(" ").trim();
      if (!text) return reply("Masukkan pesan broadcast. Contoh: bcpc Halo");
      const users = Object.keys(db.users || {});
      let ok = 0;
      for (const num of users) {
        try {
          await sock.sendMessage(`${num}@s.whatsapp.net`, { text });
          ok++;
        } catch {}
      }
      return reply(`Broadcast PC selesai: terkirim ke *${ok}/${users.length}* user terdaftar.`);
    }

    // --- BOT PROFILE & UTILS ---
    case "setname": {
      const name = args.join(" ").trim();
      if (!name) return reply("Masukkan nama profil baru bot.");
      await sock.updateProfileName(name);
      return reply(`Nama profil bot diubah ke *${name}*.`);
    }

    case "setbio": {
      const bio = args.join(" ").trim();
      if (!bio) return reply("Masukkan bio baru bot.");
      await sock.updateProfileStatus(bio);
      return reply("Bio bot Success. diperbarui.");
    }

    case "setpp":
    case "setpppanjang": {
      const target = ctx?.quotedMessage?.imageMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage }
        : (msg.message?.imageMessage ? msg : null);
      if (!target) return reply("Kirim atau reply foto untuk dijadikan foto profil bot.");
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      const botJid = (sock.user?.id || "").replace(/:\d+@/, "@");
      await sock.updateProfilePicture(botJid, buf);
      return reply("Foto profil bot Success. diperbarui.");
    }

    case "react":
    case "unreact": {
      if (!ctx?.stanzaId) return reply("Reply pesan yang ingin diberi/dihapus reaksi.");
      const emoji = command === "unreact" ? "" : (args[0] || "👍");
      await sock.sendMessage(jid, {
        react: { text: emoji, key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant } }
      });
      return true;
    }

    case "rawmessage": {
      const target = ctx?.quotedMessage || msg.message;
      const dump = JSON.stringify(target, null, 2).slice(0, 3500);
      return reply("```json\n" + dump + "\n```");
    }

    case "listcommand": {
      return reply(`Total command terdaftar: *${ctxInfo.totalCommands || 0}*`);
    }

    case "mycontacts": {
      const count = Object.keys(db.users || {}).length;
      return reply(`Total kontak/user tercatat di database: *${count}*`);
    }

    default: {
      await reply(`Perintah owner ${command} terdaftar (siap dikonfigurasi lanjut jika dibutuhkan).`);
      return true;
    }
  }
}

const OWNER_COMMANDS = new Set([
  ...OWNER_TOGGLES,
  "addbalance", "addlevel", "addowner", "delowner", "listowner", "addsewa", "ceksewa", "delsewa", "listsewa", "addlimit", "addpremiumgroup", "addrespon", "addxp",
  "ban", "bccancel", "bcconfirm", "bcgchidetag", "bcgroup", "bchidetag", "bcpc",
  "bcstat", "block", "broadcast", "buttontojson", "callloop", "callplay",
  "callqueue", "callskip", "callstop", "cekgroupcron", "cekgroupsewa", "chatgroup",
  "claimwibusoftredeem", "cleangroupcron", "cleangroupsewa", "clearchat",
  "copythumbnail", "createbutton", "createfullbutton", "createlist", "createredeem",
  "createtemplate", "createthumbnail", "delbalance", "deleteredeem", "dellevel",
  "dellimit", "delpremiumgroup", "delrespon", "delxp", "golink", "grabcontact",
  "inforedeem", "inviteme", "join", "leaveall", "leavegcbyid", "leavenosewa",
  "listcommand", "listgroupnosewa", "listpremiumgroup", "listredeem", "listrespon",
  "mutebyid", "mycontacts", "premiumgroup", "promoteme", "publicbyid", "queue",
  "rawmessage", "react", "reactchannel", "refreshgroupbyid", "resetanonymous",
  "resetbalance", "resetlevel", "resetlimit", "resetpremium", "resetresponse",
  "resetxp", "searchmessage", "selfbyid", "setbio", "setcommand",
  "setdefaultweltype", "setname", "setopenaikey", "setpp", "setpppanjang",
  "setwrsuit", "setwrttt", "spr", "sprx", "testbutton", "topeng", "topengx",
  "autoupch", "delkey", "genkey", "listkey", "setch", "setmasterkey", "setrbgkey", "unban", "unblock", "unreact", "unreactchannel", "upch", "upres", "upsw"
]);

module.exports = { OWNER_COMMANDS, ensureOwnerStore, handleOwnerCommands };
