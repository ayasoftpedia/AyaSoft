"use strict";

const { downloadMediaMessage } = require("@whiskeysockets/baileys");

// Maker & Downloader APIs khusus AyaSoft
const ACTIONS = new Set([
  "spotifycard",
  "fakecall",
  "idcard",
  "fakeff",
  "fakeml",
  "tiktokqc",
  "fakestoryig",
  "capcut",
  "faketweet",
  "iqc",
  "fakedana",
  "monopoly",
  "ludo",
  "ignote",
  "zzzstalk",
  "ffstalk",
  "mlstalk",
  "ttstalk",
  "ghstalk",
  "igstalk",
  "robloxstalk",
  "ytstalk",
  "npmstalk",
  "aio",
  "ytmp3",
  "smeme2",
  "upscale",
  "removebackground",
  "hdvideo",
  "hitamkan",
  "bratvideo",
  "alightmotion",
  "viu",
  "deepseek",
  "grok",
  "qwen",
  "blackbox",
  "otakudesu",
  "topanime",
  "jadwalshalat",
  "alquran",
  "asmaulhusna",
  "igdl",
  "facebook",
  "spotify",
  "twitterdl",
  "mediafire",
  "pinterest",
  "screenshot",
  "amedit",
]);

const DEFAULT_AVATAR = "https://telegra.ph/file/24fa902ead26340f3df2c.png";

async function getAvatar(sock, senderJid) {
  try {
    if (sock?.profilePictureUrl && senderJid) {
      const url = await sock.profilePictureUrl(senderJid, "image").catch(() => "");
      if (url) return url;
    }
  } catch (_) {}
  return DEFAULT_AVATAR;
}

async function fetchMediaOrJson(url) {
  const res = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      "accept": "image/*,video/*,application/json,*/*;q=0.8",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`API merespons ${res.status}`);
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("image/")) {
    return { kind: "image", buffer: Buffer.from(await res.arrayBuffer()) };
  }
  if (ct.includes("video/")) {
    return { kind: "video", buffer: Buffer.from(await res.arrayBuffer()) };
  }
  const json = await res.json().catch(() => null);
  if (!json) throw new Error("Respons API tidak valid.");
  return { kind: "json", data: json };
}

function extractUrl(obj, keys) {
  if (!obj || typeof obj !== "object") return "";
  for (const k of keys) {
    if (typeof obj[k] === "string" && /^https?:\/\//i.test(obj[k])) return obj[k];
  }
  for (const sub of ["data", "result", "media", "output"]) {
    if (obj[sub] && typeof obj[sub] === "object") {
      const hit = extractUrl(obj[sub], keys);
      if (hit) return hit;
    }
  }
  return "";
}

async function sendResult(sock, jid, m, say, result, caption = "") {
  if (result.kind === "image") {
    return sock.sendMessage(jid, { image: result.buffer, caption }, { quoted: m });
  }
  if (result.kind === "video") {
    return sock.sendMessage(jid, { video: result.buffer, caption, mimetype: "video/mp4" }, { quoted: m });
  }
  const vidUrl = extractUrl(result.data, ["video", "videoUrl", "video_url", "play", "hdplay", "mp4", "download", "url"]);
  const imgUrl = extractUrl(result.data, ["image", "imageUrl", "image_url", "result", "url", "thumbnail"]);
  if (vidUrl && /\.(mp4|mov|webm)|video|capcut/i.test(vidUrl)) {
    return sock.sendMessage(jid, { video: { url: vidUrl }, caption, mimetype: "video/mp4" }, { quoted: m });
  }
  if (imgUrl) {
    return sock.sendMessage(jid, { image: { url: imgUrl }, caption }, { quoted: m });
  }
  return say("API tidak mengembalikan media yang valid.");
}

function formatStalkObj(title, data) {
  const obj = data?.result || data?.data || data || {};
  const lines = [`*[ ${title} ]*`, ""];
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 2) return;
    for (const [k, v] of Object.entries(o)) {
      if (v == null || v === "" || /^(status|creator|success|code|avatar|photo|profile_?pic|image|banner|thumbnail|icon)$/i.test(k)) continue;
      if (Array.isArray(v)) {
        if (!v.length) continue;
        if (typeof v[0] !== "object") lines.push(`• *${k}:* ${v.slice(0, 8).join(", ")}`);
        else lines.push(`• *${k}:* ${v.length} item`);
      } else if (typeof v === "object") {
        walk(v, depth + 1);
      } else {
        const s = String(v).trim();
        if (s && s.length < 300) lines.push(`• *${k}:* ${s}`);
      }
      if (lines.length >= 24) break;
    }
  };
  walk(obj);
  return lines.length > 2 ? lines.join("\n") : JSON.stringify(obj, null, 2).slice(0, 1200);
}

async function sendStalk(sock, jid, m, say, title, url) {
  const r = await fetchMediaOrJson(url);
  if (r.kind !== "json") return sendResult(sock, jid, m, say, r, `*[ ${title} ]*`);
  const d = r.data;
  if (d?.status === false || d?.error) return say(String(d.message || d.error || "Data tidak ditemukan."));
  const caption = formatStalkObj(title, d);
  const img = extractUrl(d, ["avatar", "avatar_url", "avatarLarger", "profile_pic_url", "profilePic", "photo", "image", "thumbnail", "icon"]);
  if (img) {
    try {
      return await sock.sendMessage(jid, { image: { url: img }, caption }, { quoted: m });
    } catch (_) {}
  }
  return say(caption);
}

function unwrapMsg(msg) {
  return msg?.ephemeralMessage?.message || msg?.viewOnceMessage?.message ||
    msg?.viewOnceMessageV2?.message || msg?.viewOnceMessageV2Extension?.message || msg || {};
}

async function uploadMediaUrl(sock, m, jid, wantVideo = false) {
  const root = unwrapMsg(m?.message);
  let targetMsg = null;
  let ext = wantVideo ? "mp4" : "jpg";
  if (!wantVideo && root.imageMessage) targetMsg = { key: m.key, message: root };
  else if (wantVideo && root.videoMessage) targetMsg = { key: m.key, message: root };
  else {
    const ctx = root.extendedTextMessage?.contextInfo || root.imageMessage?.contextInfo || root.videoMessage?.contextInfo || root.contextInfo;
    const q = ctx?.quotedMessage ? unwrapMsg(ctx.quotedMessage) : null;
    if (q) {
      if (!wantVideo && q.imageMessage) targetMsg = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q };
      else if (wantVideo && q.videoMessage) targetMsg = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q };
    }
  }
  if (!targetMsg) return "";
  const silentLog = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silentLog; } };
  const buf = await downloadMediaMessage(targetMsg, "buffer", {}, { logger: silentLog, reuploadRequest: sock.updateMediaMessage });
  if (!buf || !buf.length) return "";
  const fd = new FormData();
  fd.append("reqtype", "fileupload");
  fd.append("fileToUpload", new Blob([buf]), `media.${ext}`);
  const up = await fetch("https://catbox.moe/user/api.php", { method: "POST", body: fd, signal: AbortSignal.timeout(25000) });
  const link = (await up.text()).trim();
  return /^https?:\/\//i.test(link) ? link : "";
}

function quotedInfo(m) {
  const root = m?.message?.ephemeralMessage?.message || m?.message || {};
  const ctx = root.extendedTextMessage?.contextInfo || root.imageMessage?.contextInfo || root.videoMessage?.contextInfo || root.contextInfo;
  if (!ctx?.quotedMessage) return { text: "", participant: "" };
  const q = ctx.quotedMessage.ephemeralMessage?.message || ctx.quotedMessage;
  const qText = q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || "";
  return { text: String(qText || "").trim(), participant: ctx.participant || "" };
}

async function run({ sock, jid, m, name, text, sender, prefix, say }) {
  const qInfo = quotedInfo(m);
  const effText = (text || "").trim() || qInfo.text;
  const parts = effText.split("|").map((s) => s.trim()).filter(Boolean);
  const senderJid = qInfo.participant || m?.key?.participant || m?.key?.remoteJid || (sender ? `${sender}@s.whatsapp.net` : "");
  const pushName = m?.pushName || "User";

  try {
    switch (name) {
      case "spotifycard": {
        if (!parts[0]) return say(`Format: *${prefix}spotifycard Judul | Artis*\nContoh: ${prefix}spotifycard Night Changes | One Direction`);
        const title = parts[0];
        const artist = parts[1] || pushName;
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://api.synoxcloud.xyz/canvas/spotifycard?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&image=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "fakecall": {
        if (!parts[0]) return say(`Format: *${prefix}fakecall Nama | Durasi*\nContoh: ${prefix}fakecall Ayang | 02:15`);
        const caller = parts[0];
        const duration = parts[1] || "00:45";
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://my.izuka-api.xyz/api/canvas/fakecall-ios?name=${encodeURIComponent(caller)}&duration=${encodeURIComponent(duration)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "idcard": {
        if (!parts[0]) return say(`Format: *${prefix}idcard Nama | Role*\nContoh: ${prefix}idcard AyaSoft | Developer`);
        const nama = parts[0];
        const role = parts[1] || "Member";
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://api.synoxcloud.xyz/canvas/idcard?name=${encodeURIComponent(nama)}&role=${encodeURIComponent(role)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "fakeff": {
        if (!effText) return say(`Format: *${prefix}fakeff Nickname* (opsional: *Nickname | Guild | Level*)\nContoh: ${prefix}fakeff AYA•PRO`);
        const { renderFakeFf } = require("./fakeff");
        const ffName = parts[0] || effText;
        const ffGuild = parts[1] || undefined;
        const ffLevel = parts[2] || undefined;
        try {
          const buf = await renderFakeFf({ name: ffName, guild: ffGuild, level: ffLevel });
          return sock.sendMessage(jid, { image: buf, caption: `*[ Fake Free Fire ]*\nNickname: *${ffName}*` }, { quoted: m });
        } catch (err) {
          return say(`Gagal membuat FakeFF: ${err.message || "error internal"}`);
        }
      }

      case "fakeml": {
        if (!effText) return say(`Format: *${prefix}fakeml Nickname*\nContoh: ${prefix}fakeml AyaSoft`);
        const avatar = await getAvatar(sock, senderJid);
        const urls = [
          `https://my.izuka-api.xyz/api/canvas/fake-ml?name=${encodeURIComponent(effText)}&text=${encodeURIComponent(effText)}&avatar=${encodeURIComponent(avatar)}`,
          `https://api-xemoz-official.my.id/api/maker/fakeml.php?name=${encodeURIComponent(effText)}&text=${encodeURIComponent(effText)}&avatar=${encodeURIComponent(avatar)}`,
        ];
        let lastErr;
        for (const u of urls) {
          try { return await sendResult(sock, jid, m, say, await fetchMediaOrJson(u)); } catch (e) { lastErr = e; }
        }
        throw lastErr;
      }

      case "tiktokqc": {
        if (!parts[0]) return say(`Format: *${prefix}tiktokqc Nama | Pesan*\nContoh: ${prefix}tiktokqc Aya | Halo semua!`);
        const uname = parts.length > 1 ? parts[0] : pushName;
        const msg = parts.length > 1 ? parts.slice(1).join(" | ") : parts[0];
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://api.snowping.cfd/api/maker/tiktokChat?name=${encodeURIComponent(uname)}&text=${encodeURIComponent(msg)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "fakestoryig": {
        if (!parts[0]) return say(`Format: *${prefix}fakestoryig Username | Caption*\nContoh: ${prefix}fakestoryig ayasoft | Lagi ngoding`);
        const uname = parts.length > 1 ? parts[0] : pushName;
        const cap = parts.length > 1 ? parts.slice(1).join(" | ") : parts[0];
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://api.snowping.cfd/api/maker/fakeIgstory?username=${encodeURIComponent(uname)}&caption=${encodeURIComponent(cap)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "capcut": {
        if (!text || !/capcut\.com/i.test(text)) return say(`Format: *${prefix}capcut <link CapCut>*`);
        const url = `https://api.snowping.cfd/api/downloader/capcut?url=${encodeURIComponent(text)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), "*[ CapCut Downloader ]*");
      }

      case "faketweet": {
        if (!parts[0]) return say(`Format: *${prefix}faketweet Nama | Username | Tweet*\nContoh: ${prefix}faketweet Aya | ayasoft | Halo dunia!`);
        const nameTw = parts.length >= 3 ? parts[0] : pushName;
        const userTw = parts.length >= 3 ? parts[1] : (parts.length === 2 ? parts[0] : pushName.toLowerCase().replace(/\s+/g, ""));
        const tweet = parts.length >= 3 ? parts.slice(2).join(" | ") : (parts.length === 2 ? parts[1] : parts[0]);
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://iniapisanzz.vercel.app/api/tweet?name=${encodeURIComponent(nameTw)}&username=${encodeURIComponent(userTw)}&comment=${encodeURIComponent(tweet)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "iqc": {
        if (!effText) return say(`Format: *${prefix}iqc Pesan* (atau reply pesan)\nContoh: ${prefix}iqc Jangan lupa istirahat ya`);
        const time = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }).replace(".", ":");
        try {
          const { renderIqc } = require("./iqc");
          const buf = await renderIqc({ text: effText, name: pushName || "Aya", time });
          return sock.sendMessage(jid, { image: buf }, { quoted: m });
        } catch (err) {
          return say(`Gagal membuat gambar iQC: ${err.message || "error internal"}`);
        }
      }

      case "fakedana": {
        if (!text) return say(`Format: *${prefix}fakedana Nominal*\nContoh: ${prefix}fakedana 500.000`);
        const url = `https://api-nanzz.my.id/docs/api/maker/fake-dana.php?text=${encodeURIComponent(text)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "monopoly": {
        const sub = (text.split(/\s+/)[0] || "").toLowerCase();
        const extra = text.split(/\s+/).slice(1).join(" ").trim();
        const BASE = "https://arunika-api-3xqp.vercel.app/api/v1/monopoly";
        const room = encodeURIComponent(jid);
        const player = encodeURIComponent(sender || pushName);
        const pname = encodeURIComponent(pushName);
        if (!sub || sub === "help") {
          return say(
            `*[ MONOPOLY INDONESIA ]*\n\n` +
            `• *${prefix}monopoly create* — Buat room baru\n` +
            `• *${prefix}monopoly join* — Gabung room\n` +
            `• *${prefix}monopoly start* — Mulai game\n` +
            `• *${prefix}monopoly roll* — Lempar dadu\n` +
            `• *${prefix}monopoly buy* — Beli properti\n` +
            `• *${prefix}monopoly upgrade* — Upgrade rumah/hotel\n` +
            `• *${prefix}monopoly pay* — Bayar sewa\n` +
            `• *${prefix}monopoly board* — Lihat papan\n` +
            `• *${prefix}monopoly card* — Ambil kartu Kesempatan/Dana Umum\n` +
            `• *${prefix}monopoly status* — Cek status room\n` +
            `• *${prefix}monopoly reset* — Reset room`
          );
        }
        if (sub === "board") {
          return sendResult(sock, jid, m, say, await fetchMediaOrJson(`${BASE}/board?room=${room}`), "*[ Papan Monopoly Indonesia ]*");
        }
        if (sub === "card") {
          const type = extra || "kesempatan";
          return sendResult(sock, jid, m, say, await fetchMediaOrJson(`${BASE}/card?room=${room}&type=${encodeURIComponent(type)}`), "*[ Kartu Monopoly ]*");
        }
        const url = `${BASE}?action=${encodeURIComponent(sub)}&room=${room}&player=${player}&name=${pname}${extra ? `&arg=${encodeURIComponent(extra)}` : ""}`;
        const r = await fetchMediaOrJson(url);
        if (r.kind !== "json") return sendResult(sock, jid, m, say, r);
        const d = r.data?.data || r.data?.result || r.data || {};
        const msg = d.message || r.data?.message || d.status || JSON.stringify(d).slice(0, 600);
        if (["start", "roll", "buy", "upgrade"].includes(sub)) {
          try {
            const brd = await fetchMediaOrJson(`${BASE}/board?room=${room}`);
            if (brd.kind === "image") return sock.sendMessage(jid, { image: brd.buffer, caption: String(msg) }, { quoted: m });
          } catch (_) {}
        }
        return say(String(msg));
      }

      case "ludo": {
        const sub = (text.split(/\s+/)[0] || "").toLowerCase();
        const extra = text.split(/\s+/).slice(1).join(" ").trim();
        const BASE = "https://arunika-api-3xqp.vercel.app/api/v1/ludo";
        const room = encodeURIComponent(jid);
        const player = encodeURIComponent(sender || pushName);
        const pname = encodeURIComponent(pushName);
        if (!sub || sub === "help") {
          return say(
            `*[ LUDO GAME ]*\n\n` +
            `• *${prefix}ludo create* — Buat room Ludo\n` +
            `• *${prefix}ludo join* — Gabung room\n` +
            `• *${prefix}ludo start* — Mulai permainan\n` +
            `• *${prefix}ludo roll* — Lempar dadu\n` +
            `• *${prefix}ludo move <1-4>* — Gerakkan pion\n` +
            `• *${prefix}ludo board* — Lihat papan Ludo\n` +
            `• *${prefix}ludo status* — Cek giliran & pion\n` +
            `• *${prefix}ludo leave* — Keluar room\n` +
            `• *${prefix}ludo reset* — Reset room`
          );
        }
        if (sub === "board") {
          return sendResult(sock, jid, m, say, await fetchMediaOrJson(`${BASE}/board?room=${room}`), "*[ Papan Ludo ]*");
        }
        const url = `${BASE}?action=${encodeURIComponent(sub)}&room=${room}&player=${player}&name=${pname}${extra ? `&token=${encodeURIComponent(extra)}&pawn=${encodeURIComponent(extra)}` : ""}`;
        const r = await fetchMediaOrJson(url);
        if (r.kind !== "json") return sendResult(sock, jid, m, say, r);
        const d = r.data?.data || r.data?.result || r.data || {};
        const msg = d.message || r.data?.message || d.status || JSON.stringify(d).slice(0, 600);
        if (["start", "roll", "move"].includes(sub)) {
          try {
            const brd = await fetchMediaOrJson(`${BASE}/board?room=${room}`);
            if (brd.kind === "image") return sock.sendMessage(jid, { image: brd.buffer, caption: String(msg) }, { quoted: m });
          } catch (_) {}
        }
        return say(String(msg));
      }

      case "ignote": {
        if (!parts[0]) return say(`Format: *${prefix}ignote Nama | Pesan | Waktu*\nContoh: ${prefix}ignote zann | Halo semua | 3 menit`);
        const nm = parts.length >= 2 ? parts[0] : pushName;
        const txt = parts.length >= 2 ? parts[1] : parts[0];
        const tm = parts[2] || "3 menit";
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://arunika-api-3xqp.vercel.app/api/v1/ignote?name=${encodeURIComponent(nm)}&text=${encodeURIComponent(txt)}&time=${encodeURIComponent(tm)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "zzzstalk": {
        if (!text) return say(`Format: *${prefix}zzzstalk <UID ZZZ>*`);
        return sendStalk(sock, jid, m, say, "ZZZ STALK", `https://my.izuka-api.xyz/api/stalk/zzz?uid=${encodeURIComponent(text)}`);
      }
      case "ffstalk": {
        if (!text) return say(`Format: *${prefix}ffstalk <UID Free Fire>*`);
        return sendStalk(sock, jid, m, say, "FREE FIRE STALK", `https://my.izuka-api.xyz/api/stalk/freefire?uid=${encodeURIComponent(text)}`);
      }
      case "mlstalk": {
        const mlParts = text.split(/[\s|]+/).filter(Boolean);
        if (mlParts.length < 2) return say(`Format: *${prefix}mlstalk <UserID> <ServerID>*\nContoh: ${prefix}mlstalk 12345678 1234`);
        return sendStalk(sock, jid, m, say, "MOBILE LEGENDS STALK", `https://my.izuka-api.xyz/api/stalk/mobilelegends?id=${encodeURIComponent(mlParts[0])}&server=${encodeURIComponent(mlParts[1])}`);
      }
      case "ttstalk": {
        if (!text) return say(`Format: *${prefix}ttstalk <username>*`);
        return sendStalk(sock, jid, m, say, "TIKTOK STALK", `https://my.izuka-api.xyz/api/stalk/tiktok?username=${encodeURIComponent(text.replace(/^@/, ""))}`);
      }
      case "ghstalk": {
        if (!text) return say(`Format: *${prefix}ghstalk <username>*`);
        return sendStalk(sock, jid, m, say, "GITHUB STALK", `https://my.izuka-api.xyz/api/stalk/github?username=${encodeURIComponent(text.replace(/^@/, ""))}`);
      }
      case "igstalk": {
        if (!text) return say(`Format: *${prefix}igstalk <username>*`);
        return sendStalk(sock, jid, m, say, "INSTAGRAM STALK", `https://my.izuka-api.xyz/api/stalk/instagram?username=${encodeURIComponent(text.replace(/^@/, ""))}`);
      }
      case "robloxstalk": {
        if (!text) return say(`Format: *${prefix}robloxstalk <username>*`);
        return sendStalk(sock, jid, m, say, "ROBLOX STALK", `https://my.izuka-api.xyz/api/stalk/roblox?username=${encodeURIComponent(text.replace(/^@/, ""))}`);
      }
      case "ytstalk": {
        if (!text) return say(`Format: *${prefix}ytstalk <nama channel>*`);
        return sendStalk(sock, jid, m, say, "YOUTUBE STALK", `https://my.izuka-api.xyz/api/stalk/youtube?channel=${encodeURIComponent(text)}`);
      }
      case "npmstalk": {
        if (!text) return say(`Format: *${prefix}npmstalk <username>*`);
        return sendStalk(sock, jid, m, say, "NPM STALK", `https://my.izuka-api.xyz/api/stalk/npm?username=${encodeURIComponent(text.replace(/^@/, ""))}`);
      }

      case "aio": {
        if (!text || !/^https?:\/\//i.test(text)) return say(`Format: *${prefix}aio <link video/media>*\nContoh: ${prefix}aio https://vt.tiktok.com/...`);
        const url = `https://my.izuka-api.xyz/api/downloader/aio-v2?url=${encodeURIComponent(text)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), "*[ AIO Downloader ]*");
      }

      case "ytmp3": {
        if (!text || !/youtu\.?be/i.test(text)) return say(`Format: *${prefix}ytmp3 <link YouTube>*`);
        const url = `https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(text)}`;
        const r = await fetchMediaOrJson(url);
        if (r.kind !== "json") return sendResult(sock, jid, m, say, r);
        const audioUrl = extractUrl(r.data, ["download_url", "downloadUrl", "audio", "audioUrl", "audio_url", "download", "mp3", "url", "result"]);
        if (!audioUrl) return say("Gagal mengambil audio YouTube. Coba link lain.");
        return sock.sendMessage(jid, { audio: { url: audioUrl }, mimetype: "audio/mpeg", ptt: false }, { quoted: m });
      }

      case "smeme2": {
        if (!parts[0]) return say(`Format: *${prefix}smeme2 Teks Atas | Teks Bawah* (bisa reply pesan/orang)\nContoh: ${prefix}smeme2 Ketika | Deadline mepet`);
        const top = parts.length > 1 ? parts[0] : "";
        const bottom = parts.length > 1 ? parts.slice(1).join(" ") : parts[0];
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://my.izuka-api.xyz/api/canvas/smeme?top=${encodeURIComponent(top)}&bottom=${encodeURIComponent(bottom)}&image=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "upscale": {
        const { renderHd } = require("./hd");
        let hdInput = null;
        if (/^https?:\/\//i.test(effText)) {
          hdInput = { url: effText };
        } else {
          const root = unwrapMsg(m?.message);
          let targetMsg = root.imageMessage ? { key: m.key, message: root } : null;
          if (!targetMsg) {
            const ctx = root.extendedTextMessage?.contextInfo || root.imageMessage?.contextInfo || root.contextInfo;
            const q = ctx?.quotedMessage ? unwrapMsg(ctx.quotedMessage) : null;
            if (q?.imageMessage) {
              targetMsg = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q };
            }
          }
          if (!targetMsg) return say(`Reply gambar atau kirim gambar dengan caption *${prefix}upscale* (atau *${prefix}hd*)`);
          const silentLog = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silentLog; } };
          const buf = await downloadMediaMessage(targetMsg, "buffer", {}, { logger: silentLog, reuploadRequest: sock.updateMediaMessage });
          if (!buf || !buf.length) return say("Gagal mengunduh gambar.");
          hdInput = { buffer: buf };
        }
        try {
          const out = await renderHd({ ...hdInput, scale: 2, format: "jpeg" });
          return sock.sendMessage(jid, { image: out.buffer, caption: `*[ HD Upscale ]* (${out.width}x${out.height})` }, { quoted: m });
        } catch (err) {
          return say(`Gagal memproses HD: ${err.message || "error internal"}`);
        }
      }

      case "removebackground": {
        const mediaUrl = /^https?:\/\//i.test(effText) ? effText : await uploadMediaUrl(sock, m, jid, false);
        if (!mediaUrl) return say(`Reply gambar atau kirim gambar dengan caption *${prefix}removebg*`);
        const url = `https://api.snowping.cfd/api/tools/removebg?url=${encodeURIComponent(mediaUrl)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), "*[ Remove Background ]*");
      }

      case "hdvideo": {
        const mediaUrl = /^https?:\/\//i.test(effText) ? effText : await uploadMediaUrl(sock, m, jid, true);
        if (!mediaUrl) return say(`Reply video atau kirim video dengan caption *${prefix}hdvideo*`);
        const url = `https://api.snowping.cfd/api/tools/hdvideo?url=${encodeURIComponent(mediaUrl)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), "*[ HD Video ]*");
      }

      case "hitamkan": {
        const mediaUrl = /^https?:\/\//i.test(effText) ? effText : await uploadMediaUrl(sock, m, jid, false);
        if (!mediaUrl) return say(`Reply foto atau kirim foto dengan caption *${prefix}hitamkan*`);
        const url = `https://api.snowping.cfd/api/imageai/tohitam?url=${encodeURIComponent(mediaUrl)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), "*[ Penghitaman ]*");
      }

      case "bratvideo": {
        if (!effText) return say(`Format: *${prefix}bratvideo <teks>* (atau reply pesan)`);
        const url = `https://api.snowping.cfd/api/maker/bratVid?text=${encodeURIComponent(effText)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "alightmotion": {
        return sendStalk(sock, jid, m, say, "ALIGHT MOTION PREMIUM", "https://api.snowping.cfd/api/premium/alightmotion");
      }

      case "viu": {
        return sendStalk(sock, jid, m, say, "VIU PREMIUM", "https://api.snowping.cfd/api/premium/viu");
      }

      case "deepseek":
      case "grok":
      case "qwen":
      case "blackbox": {
        if (!effText) return say(`Format: *${prefix}${name} <pertanyaan>* (atau reply pesan)`);
        const r = await fetchMediaOrJson(`https://my.izuka-api.xyz/api/ai/${name}?prompt=${encodeURIComponent(effText)}&text=${encodeURIComponent(effText)}&q=${encodeURIComponent(effText)}`);
        if (r.kind !== "json") return sendResult(sock, jid, m, say, r);
        const ans = r.data?.result?.response || r.data?.result?.answer || r.data?.result?.text || (typeof r.data?.result === "string" ? r.data.result : "") || r.data?.data || r.data?.answer || r.data?.message;
        return say(ans ? String(ans).slice(0, 3500) : "AI tidak memberikan jawaban. Coba lagi.");
      }

      case "otakudesu": {
        if (!effText) return say(`Format: *${prefix}otakudesu <judul anime>*`);
        return sendStalk(sock, jid, m, say, "OTAKUDESU SEARCH", `https://my.izuka-api.xyz/api/anime/otakudesu-search?q=${encodeURIComponent(effText)}`);
      }

      case "topanime": {
        return sendStalk(sock, jid, m, say, "TOP ANIME", "https://my.izuka-api.xyz/api/anime/top-anime");
      }

      case "jadwalshalat": {
        const kota = effText || "Jakarta";
        return sendStalk(sock, jid, m, say, `JADWAL SHALAT (${kota.toUpperCase()})`, `https://my.izuka-api.xyz/api/religion/jadwalsholat?kota=${encodeURIComponent(kota)}`);
      }

      case "alquran": {
        const surah = effText || "1";
        return sendStalk(sock, jid, m, say, `AL-QURAN SURAH ${surah}`, `https://my.izuka-api.xyz/api/religion/alquran?surah=${encodeURIComponent(surah)}`);
      }

      case "asmaulhusna": {
        return sendStalk(sock, jid, m, say, "ASMAUL HUSNA", "https://my.izuka-api.xyz/api/religion/asmaulhusna");
      }

      case "igdl":
      case "facebook":
      case "spotify":
      case "twitterdl":
      case "mediafire": {
        if (!effText || !/^https?:\/\//i.test(effText)) return say(`Format: *${prefix}${name} <link>*`);
        const url = `https://my.izuka-api.xyz/api/downloader/aio-v2?url=${encodeURIComponent(effText)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), `*[ ${name.toUpperCase()} DOWNLOADER ]*`);
      }

      case "pinterest": {
        if (!effText) return say(`Format: *${prefix}pinterest <kata kunci>*\nContoh: ${prefix}pinterest anime aesthetic`);
        const url = `https://my.izuka-api.xyz/api/search/pinterest?query=${encodeURIComponent(effText)}&q=${encodeURIComponent(effText)}`;
        const r = await fetchMediaOrJson(url);
        if (r.kind !== "json") return sendResult(sock, jid, m, say, r);
        const arr = Array.isArray(r.data?.result) ? r.data.result : (Array.isArray(r.data?.data) ? r.data.data : []);
        const pick = arr[Math.floor(Math.random() * Math.min(arr.length, 8))];
        const imgUrl = typeof pick === "string" ? pick : (pick?.image || pick?.url || pick?.images_url || extractUrl(r.data, ["image", "url"]));
        if (!imgUrl) return say(`Gambar Pinterest untuk *${effText}* tidak ditemukan.`);
        return sock.sendMessage(jid, { image: { url: imgUrl }, caption: `*[ PINTEREST ]* ${effText}` }, { quoted: m });
      }

      case "screenshot": {
        if (!effText || !/^https?:\/\//i.test(effText)) return say(`Format: *${prefix}screenshot <https://...>*`);
        const url = `https://my.izuka-api.xyz/api/tools/ssweb?url=${encodeURIComponent(effText)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url), `*[ SCREENSHOT ]* ${effText}`);
      }

      case "amedit": {
        const am = require("./amedit");
        if (!global.__amQueue) global.__amQueue = new Map();
        const qKey = `${jid}|${senderJid || ""}`;
        const amArgs = String(effText || "").trim().split(/\s+/).filter(Boolean);
        const sub = String(amArgs[0] || "").trim().toLowerCase();

        let repliedAlbum = false;
        const getImgTarget = () => {
          const root = unwrapMsg(m?.message);
          if (root?.imageMessage || (root?.documentMessage && /^image\//i.test(root.documentMessage.mimetype || ""))) {
            return { key: m.key, message: root };
          }
          const ctx = root?.extendedTextMessage?.contextInfo || root?.imageMessage?.contextInfo || root?.contextInfo;
          const q = ctx?.quotedMessage ? unwrapMsg(ctx.quotedMessage) : null;
          if (q?.albumMessage) repliedAlbum = true;
          if (q?.imageMessage || (q?.documentMessage && /^image\//i.test(q.documentMessage.mimetype || ""))) {
            return { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q };
          }
          return null;
        };
        const dlImg = async (tMsg) => {
          const silentLog = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silentLog; } };
          const b = await downloadMediaMessage(tMsg, "buffer", {}, { logger: silentLog, reuploadRequest: sock.updateMediaMessage });
          return b && b.length ? b : null;
        };

        if (sub === "clear" || sub === "reset") {
          global.__amQueue.delete(qKey);
          return say("Antrean foto AM Edit sudah dikosongkan.");
        }
        if (sub === "add" || sub === "tambah") {
          const targetMsg = getImgTarget();
          if (!targetMsg) return say(`Kirim atau reply foto dengan caption *${prefix}amedit add* (maksimal 5 foto).`);
          const imgBuf = await dlImg(targetMsg);
          if (!imgBuf) return say("Gagal mengunduh foto.");
          const cur = global.__amQueue.get(qKey) || { bufs: [], at: Date.now() };
          if (Date.now() - cur.at > 10 * 60_000) cur.bufs = [];
          if (cur.bufs.length >= 5) return say(`Antrean sudah penuh (5/5 foto). Langsung ketik *${prefix}amedit jj*, *phonk*, *velocity*, atau *sad* untuk render!`);
          cur.bufs.push(imgBuf);
          cur.at = Date.now();
          global.__amQueue.set(qKey, cur);
          return say(`Foto *${cur.bufs.length}/5* ditambahkan!\nKirim lagi *${prefix}amedit add* untuk tambah foto, atau ketik *${prefix}amedit jj* / *phonk* / *velocity* / *sad* untuk mulai render (No Watermark).`);
        }

        const presetKey = am.resolvePreset(sub);
        const queued = global.__amQueue.get(qKey);
        const hasQueue = queued && queued.bufs.length > 0 && Date.now() - queued.at <= 10 * 60_000;
        const targetMsg = getImgTarget();

        // Ambil foto terbaru user di chat ini secara otomatis (mendukung kirim 2-5 foto/album langsung tanpa reply satu-satu)
        const recentKey = `${jid}|${sender}`;
        const recentArr = (global.__recentUserPhotos?.get(recentKey) || []).filter((x) => Date.now() - x.at < 5 * 60_000);

        if (!presetKey || (!targetMsg && !hasQueue && !recentArr.length)) {
          return say(am.listPresetsText(prefix));
        }

        const preset = am.PRESETS[presetKey];
        let bufs = [];
        if (hasQueue) {
          bufs = [...queued.bufs];
          if (targetMsg && bufs.length < 5) {
            const extra = await dlImg(targetMsg);
            if (extra) bufs.push(extra);
          }
          global.__amQueue.delete(qKey);
        } else if (repliedAlbum || (!targetMsg && recentArr.length > 0)) {
          for (const item of recentArr.slice(-5)) {
            const b = await dlImg(item.msg).catch(() => null);
            if (b) bufs.push(b);
          }
          global.__recentUserPhotos?.delete(recentKey);
          if (!bufs.length) return say("Gagal mengunduh foto terbaru. Coba kirim ulang fotonya lalu ketik *.amedit jj*.");
        } else {
          const imgBuf = await dlImg(targetMsg);
          if (!imgBuf) return say("Gagal mengunduh gambar. Pastikan kamu mengirim atau me-reply foto.");
          bufs = [imgBuf];
        }

        if (preset.type === "video") {
          const vOpts = am.parseVideoOptions(amArgs.slice(1), bufs.length);
          const qMult = vOpts.quality === "1080p" ? 2.1 : vOpts.quality === "480p" ? 0.65 : 1.0;
          const fMult = vOpts.fps === 60 ? 1.8 : 1.0;
          const estSec = Math.max(8, Math.round((vOpts.duration * 1.15 + bufs.length * 1.5) * qMult * fMult));
          const fmtTime = (sec) => sec >= 60 ? `${Math.floor(sec / 60)} menit ${sec % 60 ? (sec % 60) + " detik" : ""}`.trim() : `${sec} detik`;
          await say(
            `⏳ *Sedang memproses AM Edit...*\n` +
            `• Preset: *${preset.label}*\n` +
            `• Detail: ${bufs.length} foto • ${vOpts.duration}s • ${vOpts.quality} ${vOpts.fps}fps (No Watermark)\n` +
            `• Perkiraan selesai: *~${fmtTime(estSec)}*`
          );
          const t0 = Date.now();
          const vidBuf = await am.renderViralVideo(bufs, preset.mode || presetKey, vOpts);
          const tookSec = Math.max(1, Math.round((Date.now() - t0) / 1000));
          return sock.sendMessage(
            jid,
            {
              video: vidBuf,
              caption: `✅ *Selesai dalam ${fmtTime(tookSec)}!*\n✨ *AM Edit — ${preset.label}*\n(${bufs.length} foto • ${vOpts.duration}s • ${vOpts.quality} ${vOpts.fps}fps • No Watermark)`,
            },
            { quoted: m }
          );
        }
        const outBuf = await am.renderImagePreset(bufs[0], presetKey);
        return sock.sendMessage(jid, { image: outBuf, caption: `✨ *AM Edit — ${preset.label}*` }, { quoted: m });
      }

      default:
        return null;
    }
  } catch (err) {
    return say(`Gagal memproses *${prefix}${name}*: ${err.message || "API sedang gangguan."}`);
  }
}

module.exports = { ACTIONS, run };
