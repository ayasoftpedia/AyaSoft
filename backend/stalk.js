"use strict";

const ACTIONS = new Set(["tiktokstalk", "telestalk", "dcstalk", "mlstalk", "ffstalk", "igstalk", "twitterstalk", "qc"]);

const HDR = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
  "Accept-Language": "id-ID,id;q=0.9,en;q=0.8",
};

const fmtNum = (n) => (Number(n) || 0).toLocaleString("id-ID");

function metaTag(html, prop) {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i"))
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i"));
  return m ? m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'") : "";
}

async function sendCard(sock, jid, m, text, imageUrl) {
  if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
    try {
      const r = await fetch(imageUrl, { headers: HDR, signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 500) return sock.sendMessage(jid, { image: buf, caption: text }, { quoted: m });
      }
    } catch {}
  }
  return sock.sendMessage(jid, { text }, { quoted: m });
}

async function run({ sock, jid, m, name, args, prefix, say }) {
  const p = prefix || ".";
  const q = args.join(" ").trim();

  if (name === "tiktokstalk") {
    const user = q.replace(/^@/, "").split(/\s+/)[0];
    if (!user) return say(`Format: *${p}ttstalk <username>*`);
    try {
      const r = await fetch(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(user)}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.json());
      const u = r?.data?.user, st = r?.data?.stats;
      if (!u) return say(`Akun TikTok *@${user}* tidak ditemukan.`);
      const text = [
        "╭──「 *TIKTOK STALK* 」",
        `│ • Nama      : ${u.nickname || "-"}`,
        `│ • Username  : @${u.uniqueId || user}`,
        `│ • Verified  : ${u.verified ? "Ya" : "Tidak"}`,
        `│ • Private   : ${u.privateAccount ? "Ya" : "Tidak"}`,
        `│ • Followers : ${fmtNum(st?.followerCount)}`,
        `│ • Following : ${fmtNum(st?.followingCount)}`,
        `│ • Likes     : ${fmtNum(st?.heartCount || st?.heart)}`,
        `│ • Video     : ${fmtNum(st?.videoCount)}`,
        `│ • Bio       : ${(u.signature || "-").replace(/\n/g, " ").slice(0, 200)}`,
        `│ • Link      : https://tiktok.com/@${u.uniqueId || user}`,
        "╰───────────────────────",
      ].join("\n");
      return sendCard(sock, jid, m, text, u.avatarLarger || u.avatarMedium || u.avatarThumb);
    } catch {
      return say("Gagal mengambil data TikTok. Coba lagi sebentar.");
    }
  }

  if (name === "telestalk") {
    const user = q.replace(/^@/, "").replace(/^https?:\/\/t\.me\//i, "").split(/[/?\s]/)[0];
    if (!user) return say(`Format: *${p}tgstalk <username>*`);
    try {
      const html = await fetch(`https://t.me/${encodeURIComponent(user)}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.text());
      const title = metaTag(html, "og:title");
      const desc = metaTag(html, "og:description");
      const img = metaTag(html, "og:image");
      const extraM = html.match(/<div class="tgme_page_extra">([^<]+)<\/div>/i);
      const extra = extraM ? extraM[1].trim() : "-";
      if (!title || /^Telegram: Contact @/i.test(title)) return say(`Akun/Channel Telegram *@${user}* tidak ditemukan.`);
      const text = [
        "╭──「 *TELEGRAM STALK* 」",
        `│ • Nama      : ${title}`,
        `│ • Username  : @${user}`,
        `│ • Info      : ${extra}`,
        `│ • Bio       : ${(desc || "-").slice(0, 250)}`,
        `│ • Link      : https://t.me/${user}`,
        "╰───────────────────────",
      ].join("\n");
      return sendCard(sock, jid, m, text, img);
    } catch {
      return say("Gagal mengambil data Telegram. Coba lagi sebentar.");
    }
  }

  if (name === "dcstalk") {
    const id = q.replace(/[^\d]/g, "");
    if (!id || id.length < 15) return say(`Format: *${p}dcstalk <User ID Discord>*\nContoh: ${p}dcstalk 1580882493618262089`);
    try {
      const d = await fetch(`https://discordlookup.mesalytic.moe/v1/user/${id}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.json());
      if (!d || d.message || !d.id) return say(`User Discord ID *${id}* tidak ditemukan.`);
      const badges = Array.isArray(d.badges) && d.badges.length ? d.badges.join(", ") : "-";
      const created = d.created_at ? new Date(d.created_at).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" }) : "-";
      const text = [
        "╭──「 *DISCORD STALK* 」",
        `│ • ID        : ${d.id}`,
        `│ • Username  : ${d.username || "-"}`,
        `│ • Global    : ${d.global_name || "-"}`,
        `│ • Tag       : ${d.tag || "-"}`,
        `│ • Badges    : ${badges}`,
        `│ • Dibuat    : ${created}`,
        "╰───────────────────────",
      ].join("\n");
      return sendCard(sock, jid, m, text, d.avatar?.link || "");
    } catch {
      return say("Gagal mengambil data Discord. Coba lagi sebentar.");
    }
  }

  if (name === "mlstalk") {
    const [id, zone] = args.map((x) => String(x || "").replace(/[^\d]/g, ""));
    if (!id || !zone) return say(`Format: *${p}mlstalk <UserID> <ZoneID>*\nContoh: ${p}mlstalk 123456789 1234`);
    try {
      const r = await fetch(`https://api.isan.eu.org/nickname/ml?id=${encodeURIComponent(id)}&zone=${encodeURIComponent(zone)}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.json());
      if (!r?.success && !r?.name) return say(`Akun Mobile Legends *${id} (${zone})* tidak ditemukan.`);
      return say([
        "╭──「 *MOBILE LEGENDS STALK* 」",
        `│ • User ID   : ${id}`,
        `│ • Zone ID   : ${zone}`,
        `│ • Nickname  : *${r.name || "-"}*`,
        "╰───────────────────────",
      ].join("\n"));
    } catch {
      return say("Gagal cek akun Mobile Legends. Coba lagi sebentar.");
    }
  }

  if (name === "ffstalk") {
    const id = String(args[0] || "").replace(/[^\d]/g, "");
    if (!id) return say(`Format: *${p}ffstalk <UserID>*\nContoh: ${p}ffstalk 123456789`);
    try {
      const r = await fetch(`https://api.isan.eu.org/nickname/ff?id=${encodeURIComponent(id)}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.json());
      if (!r?.success && !r?.name) return say(`Akun Free Fire *${id}* tidak ditemukan.`);
      return say([
        "╭──「 *FREE FIRE STALK* 」",
        `│ • User ID   : ${id}`,
        `│ • Nickname  : *${r.name || "-"}*`,
        "╰───────────────────────",
      ].join("\n"));
    } catch {
      return say("Gagal cek akun Free Fire. Coba lagi sebentar.");
    }
  }

  if (name === "igstalk") {
    const user = q.replace(/^@/, "").split(/\s+/)[0];
    if (!user) return say(`Format: *${p}igstalk <username>*`);
    try {
      const r = await fetch(`https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(user)}`, {
        headers: { ...HDR, "x-ig-app-id": "936619743392459" },
        signal: AbortSignal.timeout(10000),
      });
      if (r.ok) {
        const j = await r.json();
        const u = j?.data?.user;
        if (u) {
          const text = [
            "╭──「 *INSTAGRAM STALK* 」",
            `│ • Nama      : ${u.full_name || "-"}`,
            `│ • Username  : @${u.username || user}`,
            `│ • Verified  : ${u.is_verified ? "Ya" : "Tidak"}`,
            `│ • Private   : ${u.is_private ? "Ya" : "Tidak"}`,
            `│ • Followers : ${fmtNum(u.edge_followed_by?.count)}`,
            `│ • Following : ${fmtNum(u.edge_follow?.count)}`,
            `│ • Post      : ${fmtNum(u.edge_owner_to_timeline_media?.count)}`,
            `│ • Bio       : ${(u.biography || "-").replace(/\n/g, " ").slice(0, 200)}`,
            `│ • Link      : https://instagram.com/${u.username || user}`,
            "╰───────────────────────",
          ].join("\n");
          return sendCard(sock, jid, m, text, u.profile_pic_url_hd || u.profile_pic_url);
        }
      }
      // Fallback via public meta tags
      const html = await fetch(`https://www.instagram.com/${encodeURIComponent(user)}/`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.text());
      const title = metaTag(html, "og:title");
      const desc = metaTag(html, "og:description");
      const img = metaTag(html, "og:image");
      if (!title) return say(`Akun Instagram *@${user}* tidak ditemukan atau dibatasi.`);
      const text = [
        "╭──「 *INSTAGRAM STALK* 」",
        `│ • Profil    : ${title}`,
        `│ • Info      : ${desc || "-"}`,
        `│ • Link      : https://instagram.com/${user}`,
        "╰───────────────────────",
      ].join("\n");
      return sendCard(sock, jid, m, text, img);
    } catch {
      return say("Gagal mengambil data Instagram. Coba lagi sebentar.");
    }
  }

  if (name === "twitterstalk") {
    const user = q.replace(/^@/, "").split(/\s+/)[0];
    if (!user) return say(`Format: *${p}xstalk <username>*`);
    try {
      const r = await fetch(`https://api.fxtwitter.com/${encodeURIComponent(user)}`, { headers: HDR, signal: AbortSignal.timeout(10000) }).then((x) => x.json());
      const u = r?.user;
      if (!u) return say(`Akun X/Twitter *@${user}* tidak ditemukan.`);
      const text = [
        "╭──「 *X / TWITTER STALK* 」",
        `│ • Nama      : ${u.name || "-"}`,
        `│ • Username  : @${u.screen_name || user}`,
        `│ • Verified  : ${u.verification?.verified ? "Ya" : "Tidak"}`,
        `│ • Followers : ${fmtNum(u.followers)}`,
        `│ • Following : ${fmtNum(u.following)}`,
        `│ • Tweets    : ${fmtNum(u.tweets)}`,
        `│ • Likes     : ${fmtNum(u.likes)}`,
        `│ • Bergabung : ${u.joined || "-"}`,
        `│ • Bio       : ${(u.description || "-").replace(/\n/g, " ").slice(0, 200)}`,
        `│ • Link      : https://x.com/${u.screen_name || user}`,
        "╰───────────────────────",
      ].join("\n");
      return sendCard(sock, jid, m, text, u.avatar_url || "");
    } catch {
      return say("Gagal mengambil data X/Twitter. Coba lagi sebentar.");
    }
  }

  if (name === "qc") {
    const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
    const quotedMsg = ctx.quotedMessage || {};
    const quotedText = quotedMsg.conversation || quotedMsg.extendedTextMessage?.text || quotedMsg.imageMessage?.caption || "";
    const rawText = q || quotedText.trim();
    if (!rawText) return say(`Format: *${p}qc <teks>* atau reply pesan lalu ketik *${p}qc*`);
    const isReply = Boolean(ctx.participant);
    const targetJid = ctx.participant || m.key?.participant || m.key?.remoteJid;
    const rawNum = String(targetJid || "").split("@")[0].split(":")[0];
    const { renderQc, formatPhone } = require("./qc");
    const formattedNum = formatPhone(rawNum);
    // Ambil username sesuai yang bikin atau yang di-reply (cek store/contacts jika tersedia)
    let senderName = "";
    if (!isReply) {
      senderName = m.pushName || "";
    } else {
      const contact = sock.store?.contacts?.[targetJid] || sock.contacts?.[targetJid];
      senderName = contact?.notify || contact?.name || contact?.verifiedName || "";
    }
    senderName = (senderName || formattedNum || rawNum || "User").slice(0, 22);
    // Ambil foto profil user (coba resolusi penuh dulu, lalu preview)
    let avatarUrl = await sock.profilePictureUrl(targetJid, "image").catch(() => "");
    if (!avatarUrl) avatarUrl = await sock.profilePictureUrl(targetJid, "preview").catch(() => "");
    try {
      const webp = await renderQc({
        text: rawText,
        name: senderName,
        number: formattedNum && formattedNum !== senderName ? formattedNum : "",
        avatar: avatarUrl,
        format: "webp",
      });
      return sock.sendMessage(jid, { sticker: webp }, { quoted: m });
    } catch (err) {
      return say("Gagal membuat stiker QC: " + err.message);
    }
  }
}

module.exports = { ACTIONS, run };
