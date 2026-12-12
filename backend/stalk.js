"use strict";

const ACTIONS = new Set(["tiktokstalk", "telestalk", "dcstalk", "mlstalk", "ffstalk", "igstalk", "twitterstalk", "iqc", "qc"]);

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

  if (name === "iqc") {
    if (!q) return say(`Format: *${p}iqc <teks>*\nAtau: *${p}iqc <jam>|<baterai>|<teks>*\nContoh: ${p}iqc 21:30|88|Halo semuanya!`);
    const now = new Date();
    const defTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(now);
    let timeStr = defTime, bat = 87, msgText = q;
    const parts = q.split("|");
    if (parts.length >= 3) {
      timeStr = parts[0].trim() || defTime;
      bat = Math.max(1, Math.min(100, parseInt(parts[1], 10) || 87));
      msgText = parts.slice(2).join("|").trim();
    } else if (parts.length === 2 && /^\d{1,2}[:.]\d{2}$/.test(parts[0].trim())) {
      timeStr = parts[0].trim().replace(".", ":");
      msgText = parts[1].trim();
    }
    if (!msgText) return say(`Teks tidak boleh kosong. Contoh: *${p}iqc Halo dunia*`);
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    // Bungkus teks otomatis per ~30 karakter
    const words = msgText.slice(0, 260).split(/\s+/);
    const lines = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > 30) { if (cur) lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    }
    if (cur) lines.push(cur);
    const lineH = 32;
    const bubbleH = Math.max(76, 44 + lines.length * lineH);
    const bubbleW = Math.min(540, Math.max(220, Math.max(...lines.map((l) => l.length)) * 14 + 90));
    const W = 720, H = Math.max(460, 280 + bubbleH);
    const bx = W - bubbleW - 36, by = Math.floor((H - bubbleH) / 2) + 10;
    const batW = Math.round((bat / 100) * 30);
    const textSvg = lines.map((l, i) => `<text x="${bx + 22}" y="${by + 42 + i * lineH}" font-family="-apple-system,SF Pro Text,Segoe UI,Roboto,sans-serif" font-size="24" fill="#E9EDEF">${esc(l)}</text>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect width="${W}" height="${H}" fill="#0B141A"/>
      <!-- iOS Status Bar -->
      <text x="42" y="46" font-family="-apple-system,SF Pro Display,Segoe UI,sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">${esc(timeStr)}</text>
      <!-- Dynamic Island -->
      <rect x="${W / 2 - 78}" y="18" width="156" height="36" rx="18" fill="#000000"/>
      <!-- Signal + 5G + Battery -->
      <rect x="${W - 178}" y="38" width="5" height="8" rx="1.5" fill="#FFF"/>
      <rect x="${W - 170}" y="34" width="5" height="12" rx="1.5" fill="#FFF"/>
      <rect x="${W - 162}" y="29" width="5" height="17" rx="1.5" fill="#FFF"/>
      <rect x="${W - 154}" y="24" width="5" height="22" rx="1.5" fill="#FFF"/>
      <text x="${W - 138}" y="44" font-family="-apple-system,Segoe UI,sans-serif" font-size="18" font-weight="600" fill="#FFF">5G</text>
      <rect x="${W - 96}" y="26" width="38" height="20" rx="5" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="2"/>
      <rect x="${W - 92}" y="30" width="${batW}" height="12" rx="2.5" fill="${bat <= 20 ? "#EF4444" : "#22C55E"}"/>
      <rect x="${W - 56}" y="32" width="3" height="8" rx="1.5" fill="rgba(255,255,255,0.55)"/>
      <text x="${W - 44}" y="42" font-family="-apple-system,Segoe UI,sans-serif" font-size="15" font-weight="600" fill="#CBD5E1">${bat}%</text>
      <!-- Date Pill -->
      <rect x="${W / 2 - 66}" y="92" width="132" height="34" rx="12" fill="#182229"/>
      <text x="${W / 2}" y="114" text-anchor="middle" font-family="-apple-system,Segoe UI,sans-serif" font-size="16" font-weight="600" fill="#8696A0">Hari Ini</text>
      <!-- iPhone WhatsApp Bubble -->
      <rect x="${bx}" y="${by}" width="${bubbleW}" height="${bubbleH}" rx="20" fill="#005C4B"/>
      <path d="M${bx + bubbleW - 10} ${by + bubbleH - 18} L${bx + bubbleW + 10} ${by + bubbleH} L${bx + bubbleW - 18} ${by + bubbleH} Z" fill="#005C4B"/>
      ${textSvg}
      <text x="${bx + bubbleW - 58}" y="${by + bubbleH - 14}" text-anchor="end" font-family="-apple-system,Segoe UI,sans-serif" font-size="16" fill="rgba(233,237,239,0.7)">${esc(timeStr)}</text>
      <!-- Blue double check -->
      <path d="M${bx + bubbleW - 48} ${by + bubbleH - 19} l5 5 l10 -11" fill="none" stroke="#53BDEB" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M${bx + bubbleW - 40} ${by + bubbleH - 19} l5 5 l10 -11" fill="none" stroke="#53BDEB" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- iOS Home Indicator -->
      <rect x="${W / 2 - 90}" y="${H - 22}" width="180" height="7" rx="3.5" fill="rgba(255,255,255,0.45)"/>
    </svg>`;
    try {
      const sharp = require("sharp");
      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      return sock.sendMessage(jid, { image: png, caption: "" }, { quoted: m });
    } catch (err) {
      return say("Gagal membuat gambar IQC: " + err.message);
    }
  }

  if (name === "qc") {
    const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
    const quotedMsg = ctx.quotedMessage || {};
    const quotedText = quotedMsg.conversation || quotedMsg.extendedTextMessage?.text || quotedMsg.imageMessage?.caption || "";
    const rawText = q || quotedText.trim();
    if (!rawText) return say(`Format: *${p}qc <teks>* atau reply pesan lalu ketik *${p}qc*`);
    const targetJid = ctx.participant || m.key?.participant || m.key?.remoteJid;
    const senderName = (ctx.participant ? String(ctx.participant).split("@")[0] : (m.pushName || "User")).slice(0, 24);
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const words = rawText.slice(0, 200).split(/\s+/);
    const lines = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > 22) { if (cur) lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    }
    if (cur) lines.push(cur);
    const lineH = 34;
    const bH = Math.max(108, 72 + lines.length * lineH);
    const bW = Math.min(390, Math.max(210, Math.max(senderName.length, ...lines.map((l) => l.length)) * 14 + 68));
    const bx = 96, by = Math.max(24, Math.floor((512 - bH) / 2));
    const timeStr = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date());
    let avHref = "";
    try {
      const pp = await sock.profilePictureUrl(targetJid, "image").catch(() => "");
      if (pp) {
        const r = await fetch(pp, { signal: AbortSignal.timeout(4000) });
        if (r.ok) avHref = "data:image/jpeg;base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
      }
    } catch {}
    const initial = esc((senderName[0] || "U").toUpperCase());
    const textSvg = lines.map((l, i) => `<text x="${bx + 22}" y="${by + 68 + i * lineH}" font-family="-apple-system,Segoe UI,Roboto,sans-serif" font-size="24" fill="#F1F5F9">${esc(l)}</text>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs><clipPath id="avc"><circle cx="48" cy="${by + 36}" r="32"/></clipPath></defs>
      ${avHref
        ? `<image href="${avHref}" x="16" y="${by + 4}" width="64" height="64" clip-path="url(#avc)" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="48" cy="${by + 36}" r="32" fill="#6366F1"/><text x="48" y="${by + 46}" text-anchor="middle" font-family="-apple-system,Segoe UI,sans-serif" font-size="28" font-weight="700" fill="#FFF">${initial}</text>`}
      <rect x="${bx}" y="${by}" width="${bW}" height="${bH}" rx="22" fill="#1E293B"/>
      <path d="M${bx + 6} ${by + 16} L${bx - 12} ${by + 24} L${bx + 6} ${by + 38} Z" fill="#1E293B"/>
      <text x="${bx + 22}" y="${by + 34}" font-family="-apple-system,Segoe UI,Roboto,sans-serif" font-size="20" font-weight="700" fill="#38BDF8">${esc(senderName)}</text>
      ${textSvg}
      <text x="${bx + bW - 18}" y="${by + bH - 14}" text-anchor="end" font-family="-apple-system,Segoe UI,sans-serif" font-size="15" fill="#94A3B8">${esc(timeStr)}</text>
    </svg>`;
    try {
      const sharp = require("sharp");
      const webp = await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
      return sock.sendMessage(jid, { sticker: webp }, { quoted: m });
    } catch (err) {
      return say("Gagal membuat stiker QC: " + err.message);
    }
  }
}

module.exports = { ACTIONS, run };
