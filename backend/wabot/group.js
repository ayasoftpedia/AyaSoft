const config = require("./config");
const crypto = require("crypto");
const fb = require("./feedback");
const { downloadMediaMessage, generateWAMessageContent, generateWAMessageFromContent } = require("@whiskeysockets/baileys");
const { db, saveDB, getUser, getTier, getMaxXp } = require("./db");
const { captureQuotedPayload, sendStoredPayload, removeStoredFile } = require("./media_store");

const recentMsgCache = new Map();
const xpCooldown = new Map();

function cacheGroupMessage(jid, msg, text, senderNum, senderJid) {
  if (!msg?.key?.id || !text) return;
  recentMsgCache.set(`${jid}|${msg.key.id}`, { text, senderNum, senderJid, at: Date.now() });
  if (recentMsgCache.size > 500) {
    const first = recentMsgCache.keys().next().value;
    recentMsgCache.delete(first);
  }
}

const TOGGLE_KEYS = new Set([
  "antibadword", "antibadwordnokick", "antibot", "antidelete", "antidesah", "antigroupsw", "antikudeta",
  "antilink", "antilinkchannel", "antilinknokick", "antilinkuniversal",
  "antiluar", "antimentionsw", "antisticker", "antiviewonce",
  "antiwame", "antiwamenokick", "demotedetector", "left",
  "levelling", "mute", "promotedetector", "totalpesan", "welcome"
]);

function formatAfkDuration(ms) {
  const total = Math.max(1, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (d > 0) parts.push(`${d} ${d === 1 ? "Day" : "Days"}`);
  if (h > 0) parts.push(`${h} ${h === 1 ? "Hour" : "Hours"}`);
  if (m > 0) parts.push(`${m} ${m === 1 ? "Minute" : "Minutes"}`);
  if (s > 0 || parts.length === 0) parts.push(`${s} ${s === 1 ? "Second" : "Seconds"}`);
  return parts.join(" ");
}

function getGroupData(jid) {
  if (!db.groups[jid]) db.groups[jid] = {};
  const g = db.groups[jid];
  if (!g.settings) g.settings = {};
  if (!g.warns) g.warns = {};
  if (!g.maxWarn) g.maxWarn = 3;
  if (!g.whitelist) g.whitelist = [];
  if (!g.afk) g.afk = {};
  if (!g.storeList) g.storeList = {};
  if (!g.messageCounts) g.messageCounts = {};
  return g;
}

function getTargetJid(msg, args) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (ctx?.mentionedJid?.length) return ctx.mentionedJid[0];
  const vcard = ctx?.quotedMessage?.contactMessage?.vcard;
  if (vcard) {
    const m = vcard.match(/waid=(\d+)/i) || vcard.match(/TEL[^:]*:([+\d\s-]+)/i);
    if (m) {
      const num = m[1].replace(/[^0-9]/g, "");
      if (num.length >= 8) return `${num}@s.whatsapp.net`;
    }
  }
  if (ctx?.participant) return ctx.participant;
  const raw = (args[0] || "").replace(/[^0-9]/g, "");
  if (raw.length >= 8) return `${raw}@s.whatsapp.net`;
  return null;
}

function cleanJid(j) {
  return (j || "").replace(/:\d+@/, "@");
}

function jidNum(j) {
  return cleanJid(j).replace(/@.+$/, "");
}

function participantMatches(p, candidates) {
  const pIds = [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).map(cleanJid);
  const pNums = pIds.map(jidNum);
  for (const c of candidates) {
    if (!c) continue;
    const cc = cleanJid(c);
    const cn = jidNum(c);
    if (pIds.includes(cc) || (cn && pNums.includes(cn))) return true;
  }
  return false;
}

const groupMetaCache = new Map();
async function getCachedGroupMeta(sock, jid) {
  const hit = groupMetaCache.get(jid);
  if (hit && Date.now() - hit.at < 60000) return hit.meta;
  const meta = await sock.groupMetadata(jid);
  groupMetaCache.set(jid, { meta, at: Date.now() });
  if (groupMetaCache.size > 150) groupMetaCache.delete(groupMetaCache.keys().next().value);
  return meta;
}

async function getGroupRoles(sock, jid, senderJid) {
  const meta = await getCachedGroupMeta(sock, jid);
  const botCandidates = [sock.user?.id, sock.user?.lid].filter(Boolean);
  const senderCandidates = [senderJid].filter(Boolean);
  const senderP = meta.participants.find((p) => participantMatches(p, senderCandidates));
  const botP = meta.participants.find((p) => participantMatches(p, botCandidates));
  return {
    meta,
    isAdmin: !!(senderP && (senderP.admin === "admin" || senderP.admin === "superadmin")),
    isBotAdmin: !!(botP && (botP.admin === "admin" || botP.admin === "superadmin"))
  };
}

// Auto-protection & AFK listener dipanggil di setiap pesan grup
async function handleGroupPassive(sock, msg, text, senderJid, senderNum, isOwner) {
  const jid = msg.key.remoteJid;
  if (!jid.endsWith("@g.us")) return false;
  const g = getGroupData(jid);

  // 0. Total Pesan counter (hanya mencatat jika totalpesan ON di grup ini)
  if (g.settings.totalpesan && senderNum) {
    g.messageCounts[senderNum] = (g.messageCounts[senderNum] || 0) + 1;
    if (g.messageCounts[senderNum] % 3 === 0) saveDB(db);
  }

  // 1. AFK check: hapus status AFK jika user mengirim pesan lagi
  const cleanCmd = text.replace(/^[!#$.\/?]+/, "").toLowerCase();
  if (g.afk[senderNum] && !cleanCmd.startsWith("afk")) {
    const info = g.afk[senderNum];
    const dur = formatAfkDuration(Date.now() - info.since);
    delete g.afk[senderNum];
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `@${senderNum} telah kembali dari afk selama\n\n${dur}\n\nReason : ${info.reason || "-"}`,
      mentions: [senderJid]
    }, { quoted: msg });
  }

  // Cek jika pesan me-mention atau reply user yang sedang AFK
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const mentioned = [...(ctx?.mentionedJid || []), ...(ctx?.participant ? [ctx.participant] : [])];
  for (const mJid of new Set(mentioned)) {
    const mNum = mJid.replace(/@.+$/, "");
    if (g.afk[mNum] && mNum !== senderNum) {
      const info = g.afk[mNum];
      const dur = formatAfkDuration(Date.now() - info.since);
      await sock.sendMessage(jid, {
        text: `@${mNum} sedang afk selama\n\n${dur}\n\nReason : ${info.reason || "-"}`,
        mentions: [mJid]
      }, { quoted: msg });
    }
  }

  // 6. Auto-balas item store list (teks / foto / video / stiker / audio / dokumen)
  if (text && g.storeList[text.trim().toLowerCase()]) {
    await sendStoredPayload(sock, jid, g.storeList[text.trim().toLowerCase()], msg);
    return true;
  }

  if (msg.key.fromMe || isOwner) return false;
  if (g.whitelist.includes(senderNum)) return false;

  const s = g.settings;

  // 0a. Anti-Delete: tangkap pesan dihapus (REVOKE) & cache pesan terbaru
  const protoMsg = msg.message?.protocolMessage || msg.message?.ephemeralMessage?.message?.protocolMessage;
  if (s.antidelete && protoMsg && (protoMsg.type === 0 || protoMsg.type === "REVOKE") && protoMsg.key?.id) {
    const cached = recentMsgCache.get(`${jid}|${protoMsg.key.id}`);
    if (cached) {
      recentMsgCache.delete(`${jid}|${protoMsg.key.id}`);
      await sock.sendMessage(jid, {
        text: `*[ANTI-DELETE]*\nPesan dari @${cached.senderNum} yang dihapus:\n\n${cached.text}`,
        mentions: [cached.senderJid]
      }).catch(() => {});
      return true;
    }
  }
  if (s.antidelete && text) {
    cacheGroupMessage(jid, msg, text, senderNum, senderJid);
  }

  // 0b. Anti-Bot: deteksi pesan dari bot lain (stanza ID Baileys/WAWebJS) & keluarkan
  if (s.antibot && msg.key?.id) {
    const mid = msg.key.id;
    const isOtherBot = (mid.startsWith("BAE5") && mid.length === 16) || (mid.startsWith("3EB0") && mid.length >= 12);
    if (isOtherBot) {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false, isBotAdmin: false }));
      if (!isAdmin && isBotAdmin) {
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
        await sock.sendMessage(jid, {
          text: `*[ANTI-BOT]*\n@${senderNum} terdeteksi sebagai bot lain dan dikeluarkan.`,
          mentions: [senderJid]
        }).catch(() => {});
        return true;
      }
    }
  }

  // 0d. Anti-Badword (filter kata kasar per grup)
  if ((s.antibadword || s.antibadwordnokick) && text) {
    const badwords = Array.isArray(g.badwords) ? g.badwords : [];
    const lower = text.toLowerCase();
    const matched = badwords.find((w) => w && lower.includes(w));
    if (matched) {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false, isBotAdmin: false }));
      if (!isAdmin && isBotAdmin) {
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        if (s.antibadword) {
          await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
          await sock.sendMessage(jid, { text: `Pesan kata terlarang dari @${senderNum} dihapus dan user dikeluarkan.`, mentions: [senderJid] }).catch(() => {});
        } else {
          await sock.sendMessage(jid, { text: `Pesan kata terlarang dari @${senderNum} dihapus (antibadwordnokick aktif).`, mentions: [senderJid] }).catch(() => {});
        }
        return true;
      }
    }
  }

  // 0c. Levelling: naik XP otomatis dari chat (cooldown 15 detik/user)
  if (s.levelling && text) {
    const now = Date.now();
    const lastXp = xpCooldown.get(senderNum) || 0;
    if (now - lastXp >= 15000) {
      xpCooldown.set(senderNum, now);
      const u = getUser(senderNum, msg.pushName || senderNum);
      const gain = 10 + Math.floor(Math.random() * 16); // 10-25 XP
      u.xp = (u.xp || 0) + gain;
      let leveledUp = false;
      while (u.xp >= getMaxXp(u.level)) {
        u.xp -= getMaxXp(u.level);
        u.level = (u.level || 0) + 1;
        leveledUp = true;
      }
      saveDB(db);
      if (leveledUp) {
        await sock.sendMessage(jid, {
          text: `🎉 *LEVEL UP!*\n@${senderNum} naik ke *Level ${u.level}* (${getTier(u.level)})!`,
          mentions: [senderJid]
        }).catch(() => {});
      }
    }
  }

  // 2b. Anti-Group Status & Anti-Mention SW (Baileys v7.2.4 isGroupStatus + revoke with groupStatus: true)
  const rawM = msg.message?.ephemeralMessage?.message || msg.message || {};
  const isGroupSw = !!(msg.isGroupStatus || rawM.groupStatusMessageV2 || rawM.groupStatusMessage);
  const isMentionSw = !!(rawM.groupStatusMentionMessage || rawM.statusMentionMessage);
  const swRule = isGroupSw ? s.antigroupsw : (isMentionSw ? s.antimentionsw : false);
  if (swRule) {
    const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false, isBotAdmin: false }));
    if (!isAdmin && isBotAdmin) {
      const mode = typeof swRule === "string" ? swRule : "delete";
      await sock.sendMessage(jid, { delete: msg.key }, isGroupSw ? { groupStatus: true } : undefined).catch(() => {});
      const label = isGroupSw ? "antigroupsw" : "antimentionsw";
      if (mode === "kick") {
        await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
        await sock.sendMessage(jid, {
          text: `Status dari @${senderNum} dihapus dan user dikeluarkan (${label}: kick).`,
          mentions: [senderJid]
        });
      } else if (mode === "warn") {
        g.warns[senderNum] = (g.warns[senderNum] || 0) + 1;
        const maxW = g.maxWarn || 3;
        saveDB();
        if (g.warns[senderNum] >= maxW) {
          g.warns[senderNum] = 0;
          saveDB();
          await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
          await sock.sendMessage(jid, {
            text: `Status dari @${senderNum} dihapus. Batas warn (${maxW}) tercapai, user dikeluarkan.`,
            mentions: [senderJid]
          });
        } else {
          await sock.sendMessage(jid, {
            text: `Status dari @${senderNum} dihapus (${label}: warn ${g.warns[senderNum]}/${maxW}).`,
            mentions: [senderJid]
          });
        }
      } else {
        await sock.sendMessage(jid, {
          text: `Pesan status dari @${senderNum} dihapus (${label} aktif).`,
          mentions: [senderJid]
        });
      }
      return true;
    }
  }

  // 2c. Anti-Desah (audio / VN / sound sticker prank by SHA-256 hash)
  if (s.antidesah) {
    const mRaw = msg.message?.ephemeralMessage?.message || msg.message || {};
    const audioNode = mRaw.audioMessage || mRaw.audioStickerMessage?.message?.audioMessage;
    const stickerNode = mRaw.stickerMessage || mRaw.audioStickerMessage?.message?.stickerMessage;
    const sha = audioNode?.fileSha256 || stickerNode?.fileSha256;
    const hashStr = sha ? Buffer.from(sha).toString("base64") : "";
    const knownHashes = Array.isArray(db.desahHashes) ? db.desahHashes : [];
    if (hashStr && knownHashes.includes(hashStr)) {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false, isBotAdmin: false }));
      if (!isAdmin && isBotAdmin) {
        const mode = typeof s.antidesah === "string" ? s.antidesah : "delete";
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        if (mode === "kick") {
          await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
          await sock.sendMessage(jid, { text: `Audio prank dari @${senderNum} dihapus dan user dikeluarkan (antidesah: kick).`, mentions: [senderJid] });
        } else if (mode === "warn") {
          g.warns[senderNum] = (g.warns[senderNum] || 0) + 1;
          const maxW = g.maxWarn || 3;
          saveDB(db);
          if (g.warns[senderNum] >= maxW) {
            g.warns[senderNum] = 0;
            saveDB(db);
            await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
            await sock.sendMessage(jid, { text: `Audio prank dari @${senderNum} dihapus. Batas warn (${maxW}) tercapai, user dikeluarkan.`, mentions: [senderJid] });
          } else {
            await sock.sendMessage(jid, { text: `Audio prank dari @${senderNum} dihapus (antidesah: warn ${g.warns[senderNum]}/${maxW}).`, mentions: [senderJid] });
          }
        } else {
          await sock.sendMessage(jid, { text: `Audio prank dari @${senderNum} dihapus (antidesah aktif).`, mentions: [senderJid] });
        }
        return true;
      }
    }
  }

  // 2. Anti-Sticker (termasuk stiker bersuara audioStickerMessage)
  const asRaw = msg.message?.ephemeralMessage?.message || msg.message || {};
  if (s.antisticker && (asRaw.stickerMessage || asRaw.audioStickerMessage)) {
    await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
    return true;
  }

  // 3. Anti-ViewOnce (teruskan ulang ke grup)
  const vo =
    msg.message?.viewOnceMessage?.message ||
    msg.message?.viewOnceMessageV2?.message ||
    msg.message?.viewOnceMessageV2Extension?.message;
  if (s.antiviewonce && vo) {
    try {
      const fake = { key: msg.key, message: vo };
      const buf = await downloadMediaMessage(fake, "buffer", {});
      if (vo.imageMessage) await sock.sendMessage(jid, { image: buf, caption: "[Anti-ViewOnce]" }, { quoted: msg });
      else if (vo.videoMessage) await sock.sendMessage(jid, { video: buf, caption: "[Anti-ViewOnce]" }, { quoted: msg });
    } catch {}
  }

  // 4. Anti-Link / Anti-wa.me
  if (text) {
    const hasGcLink = /chat\.whatsapp\.com\/[A-Za-z0-9]+/i.test(text);
    const hasChannelLink = /whatsapp\.com\/channel\/[A-Za-z0-9]+/i.test(text);
    const hasWaMe = /wa\.me\/[0-9]+/i.test(text);
    const hasAnyUrl = /https?:\/\/[^\s]+/i.test(text);

    const triggerKick = (s.antilink && hasGcLink) || (s.antiwame && hasWaMe) || (s.antilinkchannel && hasChannelLink) || (s.antilinkuniversal && hasAnyUrl);
    const triggerDeleteOnly = (s.antilinknokick && hasGcLink) || (s.antiwamenokick && hasWaMe);

    if (triggerKick || triggerDeleteOnly) {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false, isBotAdmin: false }));
      if (!isAdmin && isBotAdmin) {
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        if (triggerKick) {
          await sock.sendMessage(jid, { text: `@${senderNum} dikeluarkan karena mengirim tautan terlarang.`, mentions: [senderJid] });
          await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
        } else {
          await sock.sendMessage(jid, { text: `Pesan @${senderNum} dihapus karena mengandung tautan terlarang.`, mentions: [senderJid] });
        }
        return true;
      }
    }
  }

  // 5. Mute grup (bot diam untuk member biasa; admin & owner tetap bisa)
  if (s.mute) {
    const { isAdmin } = await getGroupRoles(sock, jid, senderJid).catch(() => ({ isAdmin: false }));
    if (!isAdmin) return true;
  }
  return false;
}

const kickTracker = new Map();

// Event group-participants.update (welcome, left, antiluar, antikudeta, promote/demote detector)
async function handleGroupParticipantsUpdate(sock, update) {
  const { id: jid, participants, action, author } = update;
  const g = getGroupData(jid);
  const s = g.settings;

  // Anti-Kudeta: batalkan demote/promote/kick tidak sah + tendang pelaku (kecuali creator, owner bot, whitelist)
  if (s.antikudeta && author && (action === "demote" || action === "promote" || action === "remove")) {
    try {
      const botNum = (sock.user?.id || "").split(":")[0].split("@")[0];
      const actorNum = author.split(":")[0].split("@")[0];
      const ownerSet = new Set([
        ...(config.ownerNumbers || []),
        ...(db.owner?.extraOwners || [])
      ].map((n) => String(n).replace(/[^0-9]/g, "")));
      const meta = await sock.groupMetadata(jid).catch(() => null);
      const creatorNum = (meta?.owner || "").split(":")[0].split("@")[0];
      const isActorSafe = !actorNum || actorNum === botNum || actorNum === creatorNum || ownerSet.has(actorNum) || (Array.isArray(g.whitelist) && g.whitelist.includes(actorNum));

      if (!isActorSafe) {
        if (action === "demote") {
          await sock.groupParticipantsUpdate(jid, participants, "promote").catch(() => {});
          await sock.groupParticipantsUpdate(jid, [author], "remove").catch(() => {});
          const vTags = participants.map((p) => `@${p.split("@")[0]}`).join(", ");
          await sock.sendMessage(jid, {
            text: `*[ANTI-KUDETA]*\n@${actorNum} menurunkan admin ${vTags}. Perubahan dibatalkan dan pelaku dikeluarkan.`,
            mentions: [author, ...participants]
          }).catch(() => {});
          return;
        }
        if (action === "promote") {
          await sock.groupParticipantsUpdate(jid, participants, "demote").catch(() => {});
          await sock.groupParticipantsUpdate(jid, [author], "remove").catch(() => {});
          const vTags = participants.map((p) => `@${p.split("@")[0]}`).join(", ");
          await sock.sendMessage(jid, {
            text: `*[ANTI-KUDETA]*\n@${actorNum} mengangkat admin ${vTags} tanpa izin. Perubahan dibatalkan dan pelaku dikeluarkan.`,
            mentions: [author, ...participants]
          }).catch(() => {});
          return;
        }
        if (action === "remove") {
          const kKey = `${jid}|${actorNum}`;
          const now = Date.now();
          const hist = (kickTracker.get(kKey) || []).filter((t) => now - t < 15000);
          hist.push(now);
          kickTracker.set(kKey, hist);
          const victimIsProtected = participants.some((p) => {
            const pNum = p.split("@")[0];
            return ownerSet.has(pNum) || pNum === creatorNum;
          });
          if (hist.length >= 2 || victimIsProtected) {
            kickTracker.delete(kKey);
            await sock.groupParticipantsUpdate(jid, [author], "remove").catch(() => {});
            await sock.sendMessage(jid, {
              text: `*[ANTI-KUDETA]*\n@${actorNum} mengeluarkan admin/owner atau melakukan kick massal. Pelaku dikeluarkan.`,
              mentions: [author]
            }).catch(() => {});
            return;
          }
        }
      }
    } catch (e) {
      console.error("[ANTIKUDETA]", e.message);
    }
  }

  for (const pJid of participants) {
    const num = pJid.replace(/@.+$/, "");
    if (action === "add") {
      const allowedCodes = Array.isArray(g.allowedCountryCodes) && g.allowedCountryCodes.length ? g.allowedCountryCodes : ["62", "60", "65"];
      if (s.antiluar && !allowedCodes.some((c) => num.startsWith(c))) {
        await sock.sendMessage(jid, { text: `@${num} dikeluarkan (Anti-Luar aktif, hanya kode: ${allowedCodes.join(", ")}).`, mentions: [pJid] }).catch(() => {});
        await sock.groupParticipantsUpdate(jid, [pJid], "remove").catch(() => {});
        continue;
      }
      if (s.welcome) {
        let groupName = "grup ini";
        try {
          const meta = await sock.groupMetadata(jid);
          if (meta && meta.subject) groupName = meta.subject;
        } catch {}
        const tpl = g.welcomeText || `Selamat datang @{user} di ${groupName}.`;
        const msgText = tpl
          .replace(/\{user\}/gi, num)
          .replace(/\{group\}/gi, groupName);
        await sock.sendMessage(jid, { text: msgText, mentions: [pJid] }).catch(() => {});
      }
    } else if (action === "remove") {
      if (g.messageCounts && num in g.messageCounts) {
        delete g.messageCounts[num];
        saveDB(db);
      }
      if (s.left) {
        await sock.sendMessage(jid, { text: `@${num} telah keluar dari grup.`, mentions: [pJid] }).catch(() => {});
      }
    } else if (action === "promote" && s.promotedetector) {
      await sock.sendMessage(jid, { text: `@${num} sekarang menjadi admin grup.`, mentions: [pJid] }).catch(() => {});
    } else if (action === "demote" && s.demotedetector) {
      await sock.sendMessage(jid, { text: `Status admin @${num} telah dicabut.`, mentions: [pJid] }).catch(() => {});
    }
  }
}

function unwrapMsg(m) {
  let cur = m;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message;
    else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message;
    else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message;
    else if (cur.viewOnceMessageV2Extension?.message) cur = cur.viewOnceMessageV2Extension.message;
    else if (cur.documentWithCaptionMessage?.message) cur = cur.documentWithCaptionMessage.message;
    else break;
  }
  return cur;
}

async function sendGroupStatus(sock, jid, payload) {
  const inner = await generateWAMessageContent(payload, { upload: sock.waUploadToServer });
  if (typeof inner.conversation === "string") {
    inner.extendedTextMessage = { text: inner.conversation };
    delete inner.conversation;
  }
  for (const k of Object.keys(inner)) {
    if (inner[k] && typeof inner[k] === "object") {
      inner[k].contextInfo = { ...(inner[k].contextInfo || {}), isGroupStatus: true };
      break;
    }
  }
  const messageSecret = crypto.randomBytes(32);
  const waMsg = generateWAMessageFromContent(
    jid,
    {
      messageContextInfo: { messageSecret },
      groupStatusMessageV2: {
        message: {
          ...inner,
          messageContextInfo: { messageSecret }
        }
      }
    },
    { userJid: sock.user?.id }
  );
  const encMediaType = inner.imageMessage ? "image" : inner.videoMessage ? "video" : undefined;
  await sock.relayMessage(jid, waMsg.message, {
    messageId: waMsg.key.id,
    groupStatus: true,
    ...(encMediaType ? { encMediaType } : {}),
    additionalNodes: [{ tag: "meta", attrs: { is_group_status: "true" } }]
  });
}

async function handleGroupCommands(sock, msg, command, args, ctxInfo) {
  const { jid, senderJid, senderNum, isOwner } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });

  if (!jid.endsWith("@g.us")) {
    await reply(fb.groupOnly);
    return true;
  }

  const g = getGroupData(jid);

  // 1. Toggle proteksi & fitur grup (on/off)
  if (command === "antiluar") {
    const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
    if (!isAdmin && !isOwner) return reply(fb.adminOnly);
    const sub = (args[0] || "").toLowerCase();
    if (sub === "on" || sub === "enable") {
      g.settings.antiluar = true;
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "off" || sub === "disable") {
      g.settings.antiluar = false;
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "set") {
      const codes = args.slice(1).map((c) => c.replace(/[^0-9]/g, "")).filter(Boolean);
      if (!codes.length) return reply("Contoh: .antiluar set 62 atau .antiluar set 62 60 1");
      g.allowedCountryCodes = [...new Set(codes)];
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "reset") {
      g.allowedCountryCodes = ["62", "60", "65"];
      saveDB(db);
      return reply(fb.success);
    }
    const curCodes = Array.isArray(g.allowedCountryCodes) && g.allowedCountryCodes.length ? g.allowedCountryCodes : ["62", "60", "65"];
    return reply(
      `Status *antiluar*: *${g.settings.antiluar ? "ON" : "OFF"}*\n` +
      `Kode negara diizinkan: *${curCodes.join(", ")}*\n\n` +
      `• .antiluar on / .antiluar off\n` +
      `• .antiluar set 62 60 1\n` +
      `• .antiluar reset`
    );
  }

  if (command === "antidesah") {
    const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
    if (!isAdmin && !isOwner) return reply(fb.adminOnly);
    const sub = (args[0] || "").toLowerCase();
    if (sub === "add") {
      const rawMsg = unwrapMsg(msg.message);
      const ctx = rawMsg?.extendedTextMessage?.contextInfo;
      const qMsg = unwrapMsg(ctx?.quotedMessage);
      const node = qMsg?.audioMessage || qMsg?.audioStickerMessage?.message?.audioMessage || qMsg?.stickerMessage;
      if (!node?.fileSha256) return reply("Reply audio / VN / stiker bersuara prank dengan .antidesah add.");
      const hashStr = Buffer.from(node.fileSha256).toString("base64");
      if (!Array.isArray(db.desahHashes)) db.desahHashes = [];
      if (!db.desahHashes.includes(hashStr)) {
        db.desahHashes.push(hashStr);
        saveDB(db);
      }
      return reply(fb.success);
    }
    if (["delete", "warn", "kick"].includes(sub)) {
      g.settings.antidesah = sub;
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "on" || sub === "enable") {
      g.settings.antidesah = "delete";
      saveDB(db);
      return reply(fb.success);
    }
    if (sub === "off" || sub === "disable") {
      g.settings.antidesah = false;
      saveDB(db);
      return reply(fb.success);
    }
    const cur = g.settings.antidesah;
    const stTxt = cur ? (typeof cur === "string" ? `ON (${cur})` : "ON") : "OFF";
    return reply(`Status *antidesah*: *${stTxt}*\nGunakan: .antidesah delete, .antidesah warn, .antidesah kick, .antidesah off, atau reply audio prank dengan .antidesah add.`);
  }

  if (TOGGLE_KEYS.has(command)) {
    const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
    if (!isAdmin && !isOwner) {
      await reply(fb.adminOnly);
      return true;
    }
    const opt = (args[0] || "").toLowerCase();
    const isSwToggle = command === "antigroupsw" || command === "antimentionsw";
    if (isSwToggle && ["delete", "warn", "kick"].includes(opt)) {
      g.settings[command] = opt;
      saveDB(db);
      await reply(fb.success);
      return true;
    }
    if (opt !== "on" && opt !== "off") {
      const cur = g.settings[command];
      const statusTxt = cur ? (typeof cur === "string" ? `on (${cur})` : "on") : "off";
      const hint = isSwToggle
        ? `Gunakan: ${command} delete, ${command} warn, ${command} kick, atau ${command} off`
        : `Gunakan: ${command} on atau ${command} off`;
      await reply(`Status *${command}* saat ini: *${statusTxt}*\n${hint}`);
      return true;
    }
    g.settings[command] = opt === "on" ? (isSwToggle ? "delete" : true) : false;
    saveDB(db);
    await reply(fb.toggleSuccess(command, opt === "on"));
    return true;
  }

  switch (command) {
    // --- INFO & SETTINGS ---
    // --- STORE LIST (addlist, list, dellist) ---
    case "addlist": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const raw = args.join(" ").trim();
      const quotedPayload = await captureQuotedPayload(msg, jid);

      let key = "";
      let entry = null;
      if (quotedPayload && raw && !raw.includes("|")) {
        key = raw;
        entry = { title: key, ...quotedPayload };
      } else {
        const [keyRaw, ...rest] = raw.split("|");
        key = (keyRaw || "").trim();
        const content = rest.join("|").trim();
        if (key && content) entry = { title: key, type: "text", content };
      }

      if (!key || !entry) {
        return reply("Reply pesan/foto/video/stiker/audio lalu ketik addlist <kata_kunci>, atau gunakan addlist nama|isi.");
      }
      const kLow = key.toLowerCase();
      if (g.storeList[kLow]) removeStoredFile(g.storeList[kLow]);
      g.storeList[kLow] = entry;
      saveDB(db);
      return reply(`Success. Item *${key}* (${entry.type}) disimpan ke list grup.`);
    }

    case "list": {
      const items = Object.values(g.storeList || {});
      if (!items.length) return reply("Daftar list grup masih kosong. Tambah dengan addlist nama|isi.");
      const lines = items.map((it, i) => `${i + 1}. ${it.title}`).join("\n");
      return reply(`*Daftar List Grup*\n\n${lines}\n\n_Ketik nama item untuk melihat isinya._`);
    }

    case "dellist": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const key = args.join(" ").trim().toLowerCase();
      if (!key || !g.storeList[key]) return reply("Item list tidak ditemukan.");
      const title = g.storeList[key].title;
      removeStoredFile(g.storeList[key]);
      delete g.storeList[key];
      saveDB(db);
      return reply(`Success. Item *${title}* dihapus dari list grup.`);
    }

    // --- TOTAL PESAN (listtotalpesan, resettotalpesan) ---
    case "listtotalpesan": {
      if (!g.settings.totalpesan) {
        return reply("Fitur *totalpesan* belum aktif di grup ini. Aktifkan dulu dengan .totalpesan on.");
      }
      try {
        const meta = await getCachedGroupMeta(sock, jid);
        const counts = g.messageCounts || {};
        const activeNums = new Set();
        const rows = [];
        for (const p of meta.participants || []) {
          const pJid = p.id;
          const pNum = (p.phoneNumber || p.id || "").split(":")[0].split("@")[0];
          const lidNum = (p.id || "").split(":")[0].split("@")[0];
          activeNums.add(pNum);
          activeNums.add(lidNum);
          const c = Number(counts[pNum] || counts[lidNum] || 0);
          rows.push({ jid: pJid, num: pNum || lidNum, count: c });
        }
        // Clean up counts for members who already left
        let cleaned = false;
        for (const k of Object.keys(counts)) {
          if (!activeNums.has(k)) {
            delete counts[k];
            cleaned = true;
          }
        }
        if (cleaned) saveDB(db);

        rows.sort((a, b) => b.count - a.count);
        const total = rows.reduce((acc, r) => acc + r.count, 0);
        const lines = rows.map((r) => `- @${r.num}: ${r.count}`).join("\n");
        const mentions = rows.map((r) => r.jid);
        await sock.sendMessage(jid, {
          text: `*List Total Pesan*\n\n${lines}\n\nTotal: ${total}`,
          mentions
        }, { quoted: msg });
      } catch (err) {
        console.error("[LISTTOTALPESAN]", err.message);
        await reply(fb.error);
      }
      return true;
    }

    case "upswgc":
    case "upswgcv2": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const rawMsg = unwrapMsg(msg.message);
      const ctx = rawMsg?.extendedTextMessage?.contextInfo || rawMsg?.imageMessage?.contextInfo || rawMsg?.videoMessage?.contextInfo;
      const qMsg = unwrapMsg(ctx?.quotedMessage);
      const target = (qMsg?.imageMessage || qMsg?.videoMessage)
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: qMsg }
        : ((rawMsg?.imageMessage || rawMsg?.videoMessage) ? { key: msg.key, message: rawMsg } : null);
      const quotedText = (qMsg?.conversation || qMsg?.extendedTextMessage?.text || "").trim();
      const text = args.join(" ").trim() || quotedText;
      if (!target && !text) {
        return reply("Kirim atau reply *teks / foto / video* dengan .upswgc [teks/caption].");
      }
      try {
        if (target) {
          const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
          const caption = text || target.message?.imageMessage?.caption || target.message?.videoMessage?.caption || "";
          const payload = target.message.videoMessage ? { video: buf, caption } : { image: buf, caption };
          await sendGroupStatus(sock, jid, payload);
        } else {
          await sendGroupStatus(sock, jid, { text });
        }
        await reply(fb.success);
      } catch (err) {
        console.error("[UPSWGCV2]", err.message);
        await reply(fb.error);
      }
      return true;
    }

    case "cekidgroup": {
      await reply(`ID Grup: ${jid}`);
      return true;
    }

    case "descgc": {
      const meta = await getCachedGroupMeta(sock, jid);
      await reply(meta.desc ? `*Deskripsi Grup*\n\n${meta.desc}` : "Grup ini belum memiliki deskripsi.");
      return true;
    }

    case "settema": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const rawMsg = unwrapMsg(msg.message);
      const ctx = rawMsg?.extendedTextMessage?.contextInfo || rawMsg?.imageMessage?.contextInfo;
      const qMsg = unwrapMsg(ctx?.quotedMessage);
      const photoTarget = qMsg?.imageMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: qMsg }
        : (rawMsg?.imageMessage ? { key: msg.key, message: rawMsg } : null);
      const rawArg = args.join(" ").trim().toLowerCase();

      if (!photoTarget && !rawArg) {
        return reply(
          "Gunakan:\n" +
          "• Kirim/reply *foto* dengan `.settema` (ganti wallpaper grup)\n" +
          "• `.settema <warna / hex>` (mis. `.settema pink`, `.settema #1d6ef5`)\n" +
          "• `.settema preset <nama>` (mis. `.settema preset royal-blue`)\n" +
          "• `.settema <warna> bubble <skema>` (mis. `.settema hitam bubble emerald`)\n" +
          "• `.settema reset` (kembali ke bawaan)"
        );
      }

      const COLOR_MAP = {
        hitam: "#000000", black: "#000000",
        putih: "#ffffff", white: "#ffffff",
        pink: "#ff69b4", merah: "#e53935", red: "#e53935",
        biru: "#1e88e5", blue: "#1e88e5",
        hijau: "#43a047", green: "#43a047", emerald: "#10b981",
        ungu: "#8e24aa", purple: "#8e24aa",
        kuning: "#fdd835", yellow: "#fdd835",
        oranye: "#fb8c00", orange: "#fb8c00",
        abu: "#757575", gray: "#757575", grey: "#757575",
        coklat: "#6d4c41", brown: "#6d4c41",
        cyan: "#00acc1", navy: "#1a237e"
      };
      const toHex = (w) => (/^#[0-9a-f]{6}$/i.test(w) ? w : COLOR_MAP[w] || null);

      try {
        if (photoTarget) {
          const buf = await downloadMediaMessage(photoTarget, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
          const bubbleMatch = rawArg.match(/(?:preset|bubble)\s+([a-z0-9_-]+)/i);
          const bubble = bubbleMatch ? bubbleMatch[1] : (rawArg && !toHex(rawArg) ? rawArg : "");
          await sock.sendMessage(jid, {
            chatTheme: {
              image: buf,
              ...(bubble ? { bubble } : {})
            }
          });
        } else if (rawArg === "reset") {
          await sock.sendMessage(jid, { chatTheme: { reset: true } });
        } else if (rawArg.startsWith("preset ")) {
          const preset = rawArg.replace(/^preset\s+/, "").trim();
          await sock.sendMessage(jid, { chatTheme: { bubble: preset } });
        } else if (rawArg.includes(" bubble ")) {
          const [colorPart, bubblePart] = rawArg.split(/\s+bubble\s+/i);
          const hex = toHex((colorPart || "").trim());
          const bubble = (bubblePart || "").trim();
          await sock.sendMessage(jid, {
            chatTheme: {
              ...(hex ? { color: hex } : {}),
              ...(bubble ? { bubble } : {})
            }
          });
        } else {
          const hex = toHex(rawArg);
          await sock.sendMessage(jid, {
            chatTheme: hex ? { color: hex } : { bubble: rawArg }
          });
        }
        await reply(fb.success);
      } catch (err) {
        console.error("[SETTEMA]", err.message);
        await reply(fb.error);
      }
      return true;
    }

    case "addbadword": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const words = args.map((w) => w.toLowerCase().trim()).filter(Boolean);
      if (!words.length) return reply("Contoh: .addbadword kata1 kata2");
      if (!Array.isArray(g.badwords)) g.badwords = [];
      for (const w of words) if (!g.badwords.includes(w)) g.badwords.push(w);
      saveDB(db);
      return reply(fb.success);
    }

    case "delbadword": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const w = (args[0] || "").toLowerCase().trim();
      if (!w) return reply("Contoh: .delbadword kata1");
      g.badwords = (g.badwords || []).filter((x) => x !== w);
      saveDB(db);
      return reply(fb.success);
    }

    case "listbadword": {
      const list = g.badwords || [];
      if (!list.length) return reply("Belum ada kata terlarang di grup ini.");
      return reply(`*Daftar Kata Terlarang (${list.length})*\n\n` + list.map((w, i) => `${i + 1}. ${w}`).join("\n"));
    }

    case "resetbadword": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      g.badwords = [];
      saveDB(db);
      return reply(fb.success);
    }

    case "ultahku": {
      const tgl = args.join(" ").trim();
      if (!tgl) return reply("Contoh: .ultahku 17 Agustus");
      if (!g.birthdays) g.birthdays = {};
      g.birthdays[senderNum] = { name: msg.pushName || senderNum, date: tgl };
      saveDB(db);
      return reply(fb.success);
    }

    case "delultahku": {
      if (g.birthdays) delete g.birthdays[senderNum];
      saveDB(db);
      return reply(fb.success);
    }

    case "listultah": {
      const entries = Object.entries(g.birthdays || {});
      if (!entries.length) return reply("Belum ada data ulang tahun di grup ini.");
      return reply(`*Daftar Ulang Tahun Grup*\n\n` + entries.map(([, v], i) => `${i + 1}. *${v.name}* — ${v.date}`).join("\n"));
    }

    case "kickme": {
      const { isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      await sock.groupParticipantsUpdate(jid, [senderJid], "remove").catch(() => {});
      return true;
    }

    case "linkgc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const code = await sock.groupInviteCode(jid);
      return reply(`https://chat.whatsapp.com/${code}`);
    }

    case "revokelink": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      await sock.groupRevokeInvite(jid);
      return reply(fb.success);
    }

    case "setnamegc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const name = args.join(" ").trim();
      if (!name) return reply("Contoh: .setnamegc Nama Grup Baru");
      await sock.groupUpdateSubject(jid, name);
      return reply(fb.success);
    }

    case "setdescgc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const desc = args.join(" ").trim();
      if (!desc) return reply("Contoh: .setdescgc Deskripsi grup baru");
      await sock.groupUpdateDescription(jid, desc);
      return reply(fb.success);
    }

    case "setppgc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const rawMsg = unwrapMsg(msg.message);
      const ctx = rawMsg?.extendedTextMessage?.contextInfo || rawMsg?.imageMessage?.contextInfo;
      const qMsg = unwrapMsg(ctx?.quotedMessage);
      const target = qMsg?.imageMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: qMsg }
        : (rawMsg?.imageMessage ? { key: msg.key, message: rawMsg } : null);
      if (!target) return reply("Kirim atau reply *foto* dengan .setppgc.");
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      await sock.updateProfilePicture(jid, buf);
      return reply(fb.success);
    }

    case "groupinfo": {
      const meta = await getCachedGroupMeta(sock, jid);
      const admins = meta.participants.filter((p) => p.admin).length;
      await reply(
        `*Info Grup*\n` +
        `• Nama    : ${meta.subject}\n` +
        `• ID      : ${meta.id}\n` +
        `• Anggota : ${meta.participants.length} (${admins} admin)\n` +
        `• Kunci   : ${meta.announce ? "Hanya admin" : "Semua anggota"}\n` +
        `• Anti-Luar: ${g.settings.antiluar ? "ON" : "OFF"} (${(Array.isArray(g.allowedCountryCodes) && g.allowedCountryCodes.length ? g.allowedCountryCodes : ["62", "60", "65"]).join(", ")})\n` +
        `• Deskripsi: ${meta.desc ? meta.desc.slice(0, 120) : "-"}`
      );
      return true;
    }

    case "groupadmin": {
      const meta = await getCachedGroupMeta(sock, jid);
      const admins = meta.participants.filter((p) => p.admin).map((p) => p.id);
      const list = admins.map((id, i) => `${i + 1}. @${id.split("@")[0]}`).join("\n");
      await reply(`*Daftar Admin Grup (${admins.length})*\n\n${list}`, { mentions: admins });
      return true;
    }

    case "refreshgroup": {
      await sock.groupMetadata(jid);
      await reply(fb.success);
      return true;
    }

    case "listonline": {
      const meta = await getCachedGroupMeta(sock, jid);
      const active = (g.todayMembers || []).map((n) => `${n}@s.whatsapp.net`);
      if (!active.length) {
        await reply(`Belum ada anggota tercatat aktif hari ini (total anggota: ${meta.participants.length}).`);
      } else {
        const list = active.map((id, i) => `${i + 1}. @${id.split("@")[0]}`).join("\n");
        await reply(`*Anggota Aktif Hari Ini (${active.length})*\n\n${list}`, { mentions: active });
      }
      return true;
    }

    case "linkgc": {
      const { isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const code = await sock.groupInviteCode(jid);
      await reply(`https://chat.whatsapp.com/${code}`);
      return true;
    }

    case "revokelink": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const code = await sock.groupRevokeInvite(jid);
      await reply(`Link grup direset.\nLink baru: https://chat.whatsapp.com/${code}`);
      return true;
    }

    case "groupsetting": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const mode = (args[0] || "").toLowerCase();
      if (mode !== "open" && mode !== "close") {
        return reply("Gunakan: groupsetting open atau groupsetting close.");
      }
      await sock.groupSettingUpdate(jid, mode === "close" ? "announcement" : "not_announcement");
      await reply(fb.success);
      return true;
    }

    case "setnamegc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const name = args.join(" ").trim();
      if (!name) return reply("Masukkan nama grup baru. Contoh: setnamegc Grup Diskusi");
      await sock.groupUpdateSubject(jid, name);
      await reply(fb.success);
      return true;
    }

    case "setdescgc": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const desc = args.join(" ").trim();
      if (!desc) return reply("Masukkan deskripsi grup baru.");
      await sock.groupUpdateDescription(jid, desc);
      await reply(fb.success);
      return true;
    }

    case "setppgc":
    case "setppgcpanjang": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const target = ctx?.quotedMessage?.imageMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage }
        : (msg.message?.imageMessage ? msg : null);
      if (!target) return reply("Kirim atau reply foto untuk dijadikan foto profil grup.");
      const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      await sock.updateProfilePicture(jid, buf);
      await reply(fb.success);
      return true;
    }

    // --- MEMBER MANAGEMENT ---
    case "add": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Masukkan nomor target. Contoh: add 6281234567890");
      await sock.groupParticipantsUpdate(jid, [target], "add");
      await reply(`Permintaan menambahkan @${target.split("@")[0]} telah diproses.`, { mentions: [target] });
      return true;
    }

    case "kick": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota yang ingin dikeluarkan.");
      await sock.groupParticipantsUpdate(jid, [target], "remove");
      await reply(`@${target.split("@")[0]} telah dikeluarkan dari grup.`, { mentions: [target] });
      return true;
    }

    case "kickme": {
      const { isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      await sock.groupParticipantsUpdate(jid, [senderJid], "remove");
      return true;
    }

    case "promote": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota yang ingin dijadikan admin.");
      await sock.groupParticipantsUpdate(jid, [target], "promote");
      await reply(`@${target.split("@")[0]} sekarang menjadi admin grup.`, { mentions: [target] });
      return true;
    }

    case "demote": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply admin yang ingin diturunkan.");
      await sock.groupParticipantsUpdate(jid, [target], "demote");
      await reply(`Status admin @${target.split("@")[0]} telah dicabut.`, { mentions: [target] });
      return true;
    }

    case "leavegc": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply("Perintah ini hanya untuk admin grup atau owner.");
      await reply("Bot akan keluar dari grup ini.");
      await sock.groupLeave(jid);
      return true;
    }

    case "reqjoin": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const list = await sock.groupRequestParticipantsList(jid).catch(() => []);
      if (!list.length) return reply("Tidak ada permintaan bergabung yang tertunda.");
      if ((args[0] || "").toLowerCase() === "approve") {
        const jids = list.map((x) => x.jid);
        await sock.groupRequestParticipantsUpdate(jid, jids, "approve");
        return reply(`${jids.length} permintaan bergabung disetujui.`);
      }
      const lines = list.map((x, i) => `${i + 1}. @${x.jid.split("@")[0]}`).join("\n");
      await reply(`*Permintaan Bergabung (${list.length})*\n\n${lines}\n\nKetik reqjoin approve untuk menyetujui semua.`, {
        mentions: list.map((x) => x.jid)
      });
      return true;
    }

    // --- TAGGING & MESSAGES ---
    case "hidetag": {
      const { isAdmin, meta } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const members = meta.participants.map((p) => p.id);
      const txt = args.join(" ").trim() || "\u200B";
      await sock.sendMessage(jid, { text: txt, mentions: members });
      return true;
    }

    case "totag": {
      const { isAdmin, meta } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const q = ctx?.quotedMessage;
      const txt = q?.conversation || q?.extendedTextMessage?.text || args.join(" ").trim();
      if (!txt) return reply("Reply pesan teks yang ingin di-hidetag.");
      await sock.sendMessage(jid, { text: txt, mentions: meta.participants.map((p) => p.id) });
      return true;
    }

    case "tagall": {
      const { isAdmin, meta } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const members = meta.participants.map((p) => p.id);
      const header = args.join(" ").trim();
      const lines = members.map((id, i) => `${i + 1}. @${id.split("@")[0]}`).join("\n");
      await sock.sendMessage(jid, { text: `${header ? `*${header}*\n\n` : ""}${lines}`, mentions: members }, { quoted: msg });
      return true;
    }

    case "delete": {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      if (!ctx?.stanzaId) return reply("Reply pesan yang ingin dihapus.");
      const key = {
        remoteJid: jid,
        fromMe: ctx.participant === (sock.user?.id || "").replace(/:\d+@/, "@"),
        id: ctx.stanzaId,
        participant: ctx.participant
      };
      await sock.sendMessage(jid, { delete: key });
      return true;
    }

    case "pinmsg":
    case "unpinmsg": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      if (!isBotAdmin) return reply(fb.botAdminRequired);
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      if (!ctx?.stanzaId) return reply("Reply pesan yang ingin di-pin/unpin.");
      await sock.sendMessage(jid, {
        pin: {
          type: command === "pinmsg" ? 1 : 2,
          time: 86400 * 7,
          key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }
        }
      });
      await reply(fb.success);
      return true;
    }

    // --- SETWELCOME ---
    case "setwelcome": {
      if (!isGroup) { await reply("Perintah ini hanya bisa digunakan di grup."); return true; }
      const text = args.join(" ").trim();
      if (!text) {
        await reply(
          `Pesan welcome saat ini:\n${g.welcomeText || "(default) Selamat datang @{user} di {group}."}\n\n` +
          `Pakai: ${p}setwelcome <teks>\nVariabel: {user} dan {group}\nReset: ${p}setwelcome reset`
        );
        return true;
      }
      if (text.toLowerCase() === "reset") {
        delete g.welcomeText;
        saveGroupData(jid, g);
        await reply("Pesan welcome dikembalikan ke bawaan.");
        return true;
      }
      g.welcomeText = text.slice(0, 500);
      saveGroupData(jid, g);
      await reply("Pesan welcome berhasil diperbarui." + (g.settings?.welcome ? "" : `\nWelcome masih mati, aktifkan dengan ${p}welcome enable`));
      return true;
    }

    // --- AFK ---
    case "afk": {
      const reason = args.join(" ").trim() || "-";
      const displayName = msg.pushName || senderNum;
      g.afk[senderNum] = { name: displayName, reason, since: Date.now() };
      saveDB(db);
      await reply(`${displayName} Afk\n\nReason : ${reason}`);
      return true;
    }

    // --- ABSEN ---
    case "mulaiabsen": {
      const title = args.join(" ").trim() || "Absen Harian";
      g.absen = { title, list: [senderNum], createdAt: new Date().toISOString() };
      saveDB(db);
      await reply(`*${title}* dimulai.\nKetik absen untuk mencatat kehadiran.`);
      return true;
    }

    case "absen": {
      if (!g.absen) return reply("Belum ada sesi absen aktif. Mulai dengan mulaiabsen [judul].");
      if (g.absen.list.includes(senderNum)) return reply("Kamu sudah tercatat absen.");
      g.absen.list.push(senderNum);
      saveDB(db);
      await reply(`Kehadiran @${senderNum} tercatat (${g.absen.list.length} orang).`, { mentions: [senderJid] });
      return true;
    }

    case "cekabsen": {
      if (!g.absen) return reply("Belum ada sesi absen aktif.");
      const mentions = g.absen.list.map((n) => `${n}@s.whatsapp.net`);
      const lines = g.absen.list.map((n, i) => `${i + 1}. @${n}`).join("\n");
      await reply(`*${g.absen.title}* (${g.absen.list.length} hadir)\n\n${lines}`, { mentions });
      return true;
    }

    case "belumabsen": {
      if (!g.absen) return reply("Belum ada sesi absen aktif.");
      const meta = await getCachedGroupMeta(sock, jid);
      const missing = meta.participants.map((p) => p.id.split("@")[0]).filter((n) => !g.absen.list.includes(n));
      if (!missing.length) return reply("Semua anggota grup sudah absen.");
      const mentions = missing.map((n) => `${n}@s.whatsapp.net`);
      const lines = missing.map((n, i) => `${i + 1}. @${n}`).join("\n");
      await reply(`*Belum Absen (${missing.length})*\n\n${lines}`, { mentions });
      return true;
    }

    case "deleteabsen": {
      if (!g.absen) return reply("Tidak ada sesi absen aktif.");
      delete g.absen;
      saveDB(db);
      await reply("Sesi absen telah dihapus.");
      return true;
    }

    // --- VOTE ---
    case "vote": {
      const sub = (args[0] || "").toLowerCase();
      if (sub === "mulai") {
        const topic = args.slice(1).join(" ").trim();
        if (!topic) return reply("Gunakan: vote mulai <topik>");
        g.vote = { topic, yes: [], no: [] };
        saveDB(db);
        return reply(`*Voting Dimulai*\nTopik: ${topic}\n\nKetik vote ya atau vote tidak.`);
      }
      if (!g.vote) return reply("Belum ada voting aktif. Mulai dengan vote mulai <topik>.");
      if (sub === "ya" || sub === "tidak") {
        g.vote.yes = g.vote.yes.filter((n) => n !== senderNum);
        g.vote.no = g.vote.no.filter((n) => n !== senderNum);
        if (sub === "ya") g.vote.yes.push(senderNum);
        else g.vote.no.push(senderNum);
        saveDB(db);
        return reply(`Suara kamu (*${sub}*) tercatat.\nYa: ${g.vote.yes.length} | Tidak: ${g.vote.no.length}`);
      }
      if (sub === "hapus") {
        delete g.vote;
        saveDB(db);
        return reply("Sesi voting telah dihapus.");
      }
      return reply(`*Voting: ${g.vote.topic}*\n• Ya: ${g.vote.yes.length}\n• Tidak: ${g.vote.no.length}`);
    }

    // --- WARN SYSTEM ---
    case "warn": {
      const { isAdmin, isBotAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota yang ingin diberi peringatan.");
      const tNum = target.split("@")[0];
      g.warns[tNum] = (g.warns[tNum] || 0) + 1;
      saveDB(db);
      if (g.warns[tNum] >= g.maxWarn && isBotAdmin) {
        delete g.warns[tNum];
        saveDB(db);
        await reply(`@${tNum} mencapai batas warn (${g.maxWarn}/${g.maxWarn}) dan dikeluarkan.`, { mentions: [target] });
        await sock.groupParticipantsUpdate(jid, [target], "remove").catch(() => {});
      } else {
        await reply(`Peringatan untuk @${tNum}: *${g.warns[tNum]}/${g.maxWarn}*.`, { mentions: [target] });
      }
      return true;
    }

    case "cekwarn": {
      const target = getTargetJid(msg, args) || senderJid;
      const tNum = target.split("@")[0];
      await reply(`Warn @${tNum}: *${g.warns[tNum] || 0}/${g.maxWarn}*.`, { mentions: [target] });
      return true;
    }

    case "delwarn": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota.");
      const tNum = target.split("@")[0];
      g.warns[tNum] = Math.max(0, (g.warns[tNum] || 0) - 1);
      if (g.warns[tNum] === 0) delete g.warns[tNum];
      saveDB(db);
      await reply(`Warn @${tNum} dikurangi menjadi *${g.warns[tNum] || 0}/${g.maxWarn}*.`, { mentions: [target] });
      return true;
    }

    case "listwarn": {
      const entries = Object.entries(g.warns || {});
      if (!entries.length) return reply("Belum ada anggota yang memiliki warn.");
      const mentions = entries.map(([n]) => `${n}@s.whatsapp.net`);
      const lines = entries.map(([n, c], i) => `${i + 1}. @${n} — ${c}/${g.maxWarn}`).join("\n");
      await reply(`*Daftar Warn Grup*\n\n${lines}`, { mentions });
      return true;
    }

    case "resetwarn": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      g.warns = {};
      saveDB(db);
      await reply(fb.success);
      return true;
    }

    case "setwarn": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const n = parseInt(args[0], 10);
      if (!n || n < 1 || n > 20) return reply("Masukkan angka batas warn antara 1–20. Contoh: setwarn 3");
      g.maxWarn = n;
      saveDB(db);
      await reply(fb.success);
      return true;
    }

    // --- WHITELIST ---
    case "addwhitelist": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota yang ingin dimasukkan whitelist.");
      const tNum = target.split("@")[0];
      if (!g.whitelist.includes(tNum)) g.whitelist.push(tNum);
      saveDB(db);
      await reply(`Success. @${tNum} ditambahkan ke whitelist grup.`, { mentions: [target] });
      return true;
    }

    case "delwhitelist": {
      const { isAdmin } = await getGroupRoles(sock, jid, senderJid);
      if (!isAdmin && !isOwner) return reply(fb.adminOnly);
      const target = getTargetJid(msg, args);
      if (!target) return reply("Tag atau reply anggota yang ingin dihapus dari whitelist.");
      const tNum = target.split("@")[0];
      g.whitelist = g.whitelist.filter((n) => n !== tNum);
      saveDB(db);
      await reply(`Success. @${tNum} dihapus dari whitelist grup.`, { mentions: [target] });
      return true;
    }

    case "listwhitelist": {
      if (!g.whitelist.length) return reply("Daftar whitelist grup masih kosong.");
      const mentions = g.whitelist.map((n) => `${n}@s.whatsapp.net`);
      const lines = g.whitelist.map((n, i) => `${i + 1}. @${n}`).join("\n");
      await reply(`*Daftar Whitelist Grup*\n\n${lines}`, { mentions });
      return true;
    }

    default:
      return false;
  }
}

const GROUP_COMMANDS = new Set([
  ...TOGGLE_KEYS,
  "absen", "add", "addlist", "addwhitelist", "dellist", "list", "afk", "belumabsen", "cekabsen", "cekidgroup",
  "cekwarn", "delete", "deleteabsen", "delwarn", "delwhitelist", "demote",
  "descgc", "groupadmin", "groupinfo", "groupsetting", "hidetag", "kick",
  "kickme", "leavegc", "linkgc", "listonline", "listtotalpesan", "listwarn", "listwhitelist", "resettotalpesan",
  "mulaiabsen", "pinmsg", "promote", "refreshgroup", "reqjoin", "resetwarn",
  "revokelink", "setdescgc", "setnamegc", "setppgc", "setppgcpanjang",
  "addbadword", "antibadword", "antibadwordnokick", "delbadword", "delultahku", "kickme", "linkgc", "listbadword", "listultah", "resetbadword", "revokelink", "setdescgc", "setnamegc", "setppgc", "ultahku", "settema", "setwarn", "tagall", "totag", "unpinmsg", "upswgc", "upswgcv2", "vote", "warn"
]);

module.exports = {
  GROUP_COMMANDS,
  handleGroupPassive,
  handleGroupParticipantsUpdate,
  handleGroupCommands
};
