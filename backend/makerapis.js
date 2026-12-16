"use strict";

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
    headers: { "user-agent": "Mozilla/5.0 (compatible; AyaSoftBot/4.0)" },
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

async function run({ sock, jid, m, name, text, sender, prefix, say }) {
  const parts = text.split("|").map((s) => s.trim()).filter(Boolean);
  const senderJid = m?.key?.participant || m?.key?.remoteJid || (sender ? `${sender}@s.whatsapp.net` : "");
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
        if (!text) return say(`Format: *${prefix}fakeff Nickname*\nContoh: ${prefix}fakeff AYA•PRO`);
        const url = `https://api-xemoz-official.my.id/api/maker/fakeff.php?text=${encodeURIComponent(text)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "fakeml": {
        if (!text) return say(`Format: *${prefix}fakeml Nickname*\nContoh: ${prefix}fakeml AyaSoft`);
        const avatar = await getAvatar(sock, senderJid);
        const url = `https://api-xemoz-official.my.id/api/maker/fakeml.php?text=${encodeURIComponent(text)}&avatar=${encodeURIComponent(avatar)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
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
        const url = `https://my.izuka-api.xyz/api/canvas/ig-story-v2?username=${encodeURIComponent(uname)}&caption=${encodeURIComponent(cap)}&avatar=${encodeURIComponent(avatar)}`;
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
        if (!text) return say(`Format: *${prefix}iqc Pesan*\nContoh: ${prefix}iqc Jangan lupa istirahat ya`);
        const time = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
        const url = `https://www.api-xyurei.my.id/api/maker/iqc?text=${encodeURIComponent(text)}&time=${encodeURIComponent(time)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      case "fakedana": {
        if (!text) return say(`Format: *${prefix}fakedana Nominal*\nContoh: ${prefix}fakedana 500.000`);
        const url = `https://api-nanzz.my.id/docs/api/maker/fake-dana.php?text=${encodeURIComponent(text)}`;
        return sendResult(sock, jid, m, say, await fetchMediaOrJson(url));
      }

      default:
        return null;
    }
  } catch (err) {
    return say(`Gagal memproses *${prefix}${name}*: ${err.message || "API sedang gangguan."}`);
  }
}

module.exports = { ACTIONS, run };
