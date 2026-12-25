function formatYtAudioCaption({ title = "-", size = "-", bitrate = "128" }) {
  return `*[ YOUTUBE AUDIO ]*\n\n• Title : ${title}\n• Size : ${size}\n• Quality : ${bitrate}kbps\n\n_Harap tunggu sebentar, audio anda akan segera dikirim_`;
}
function formatYtVideoCaption({ title = "-", size = "-", quality = "720p" }) {
  return `*[ YOUTUBE VIDEO ]*\n\n• Title : ${title}\n• Size : ${size}\n• Quality : ${quality}\n\n_Harap tunggu sebentar, video anda akan segera dikirim_`;
}
function formatTwitterCaption({ username = "-", likes = 0, replies = 0, retweets = 0, caption = "-" }) {
  return `*[Twitter Downloader]*\n\nUsername : ${username}\nLike : ${likes}\nReply : ${replies}\nRetweet : ${retweets}\nCaption : ${caption}`;
}

const fb = require("./feedback");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const yts = require("yt-search");

let FFMPEG_BIN = "ffmpeg";
try {
  const staticPath = require("ffmpeg-static");
  if (staticPath && fs.existsSync(staticPath)) FFMPEG_BIN = staticPath;
} catch {}

const BIN_DIR = path.join(__dirname, "bin");
const LOCAL_TMP = path.join(__dirname, "tmp");
if (!fs.existsSync(LOCAL_TMP)) fs.mkdirSync(LOCAL_TMP, { recursive: true });
const YTDLP_BIN = path.join(BIN_DIR, "yt-dlp");

// Auto-download binary yt-dlp resmi (self-hosted di server, tidak bergantung API pihak ketiga!)
async function ensureYtDlp() {
  if (fs.existsSync(YTDLP_BIN)) return YTDLP_BIN;
  if (!fs.existsSync(BIN_DIR)) fs.mkdirSync(BIN_DIR, { recursive: true });
  const arch = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${arch}`;
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Gagal mengunduh yt-dlp (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(YTDLP_BIN, buf);
  fs.chmodSync(YTDLP_BIN, 0o755);
  return YTDLP_BIN;
}

function runYtDlp(args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const p = spawn(YTDLP_BIN, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, TMPDIR: LOCAL_TMP, TEMP: LOCAL_TMP, TMP: LOCAL_TMP }
    });
    let err = "";
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error(fb.timeout));
    }, timeoutMs);
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(err.trim().split("\n").slice(-2).join(" ") || `yt-dlp exit ${code}`));
    });
  });
}

async function downloadAudioWithYtDlp(url, fallbackQuery = null) {
  await ensureYtDlp();
  const dir = fs.mkdtempSync(path.join(LOCAL_TMP, "ytmp3-"));
  const outTpl = path.join(dir, "audio.%(ext)s");
  const cookiesFile = path.join(__dirname, "cookies.txt");
  // Ambil audio langsung (mp3/m4a) tanpa perlu post-processing ffmpeg!
  const baseArgs = [
    "--no-playlist",
    "-f", "http_mp3_1_0/bestaudio[protocol=https][ext=mp3]/bestaudio[protocol=https][ext=m4a]/bestaudio[protocol=https]/bestaudio",
    "-o", outTpl
  ];
  if (fs.existsSync(cookiesFile)) baseArgs.push("--cookies", cookiesFile);

  // SoundCloud: coba beberapa hasil, lewati yang DRM / gagal, berhenti di yang pertama berhasil
  const scArgs = (q) => [
    ...baseArgs,
    "--max-downloads", "1",
    "--ignore-errors",
    "--match-filter", "!is_live",
    `scsearch8:${q}`
  ];
  const runSc = async (q) => {
    try { await runYtDlp(scArgs(q)); } catch (e) {
      // exit code 101 = max-downloads tercapai (sukses); error lain dicek dari file hasil
    }
  };

  try {
    if (fallbackQuery && !fs.existsSync(cookiesFile)) {
      await runSc(fallbackQuery);
    } else {
      try {
        await runYtDlp([
          ...baseArgs,
          "--extractor-args", "youtube:player_client=android_vr,tv_embedded",
          url
        ]);
      } catch (ytErr) {
        if (!fallbackQuery) throw ytErr;
        await runSc(fallbackQuery);
      }
    }
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("audio.") && !f.endsWith(".part"));
    if (!files.length) throw new Error("Lagu tidak ditemukan atau semua hasil terkunci. Coba judul lain.");
    const picked = files[0];
    const ext = path.extname(picked).toLowerCase();
    const mimetype = ext === ".m4a" || ext === ".mp4" ? "audio/mp4" : ext === ".ogg" || ext === ".opus" ? "audio/ogg; codecs=opus" : "audio/mpeg";
    return { buffer: fs.readFileSync(path.join(dir, picked)), mimetype, ext: ext || ".mp3" };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function downloadVideoWithYtDlp(url) {
  await ensureYtDlp();
  const dir = fs.mkdtempSync(path.join(LOCAL_TMP, "ytmp4-"));
  const outTpl = path.join(dir, "video.%(ext)s");
  try {
    await runYtDlp([
      "--no-playlist",
      "--ffmpeg-location", path.dirname(FFMPEG_BIN),
      "-f", "best[height<=720][ext=mp4]/best[height<=720]/best",
      "--max-filesize", "50M",
      "-o", outTpl,
      url
    ]);
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("video."));
    if (!files.length) throw new Error("File video tidak terbentuk.");
    return fs.readFileSync(path.join(dir, files[0]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function fetchTikWM(url) {
  const res = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`, {
    headers: { "User-Agent": "Mozilla/5.0" }
  });
  const json = await res.json();
  if (json.code !== 0 || !json.data) throw new Error("Gagal mengambil media TikTok.");
  return json.data;
}

const UNWANTED_REMIX_WORDS = ["dj ", " dj", "remix", "jedag", "jedug", "slowed", "reverb", "koplo", "cover", "karaoke", "sped up", "nightcore", "8d ", "bass boosted", "full bass", "tiktok viral"];

function pickBestSong(videos, query) {
  if (!Array.isArray(videos) || !videos.length) return null;
  const qLower = query.toLowerCase();
  const qWords = qLower.split(/\s+/).filter((w) => w.length >= 2);
  const wantsRemix = UNWANTED_REMIX_WORDS.some((w) => qLower.includes(w.trim()));

  let best = videos[0];
  let bestScore = -1e9;

  for (const v of videos.slice(0, 12)) {
    const title = (v.title || "").toLowerCase();
    const author = (v.author?.name || "").toLowerCase();
    const hay = `${title} ${author}`;
    let score = 0;

    // Keyword match score
    for (const w of qWords) {
      if (title.includes(w)) score += 20;
      else if (author.includes(w)) score += 12;
    }

    // Penalize unwanted DJ/remix/slowed/cover unless user asked for it
    if (!wantsRemix) {
      for (const bad of UNWANTED_REMIX_WORDS) {
        if (title.includes(bad)) score -= 120;
      }
    }

    // Prefer normal song duration (1 - 9 minutes), penalize Shorts (<45s) or long mixes (>15m)
    const sec = Number(v.seconds || 0);
    if (sec >= 60 && sec <= 540) score += 25;
    else if (sec > 0 && sec < 45) score -= 50;
    else if (sec > 900) score -= 80;

    // Small bonus for official audio / lyric / MV
    if (/official|lyric|lirik|audio|mv/i.test(title)) score += 10;

    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

async function handleDownloadCommands(sock, msg, command, args, ctxInfo) {
  const { jid } = ctxInfo;
  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: msg });

  // 1. PLAY: cari lagu -> LANGSUNG kirim thumbnail + [ PLAY YOUTUBE ] -> download & kirim audio FULL durasi
  if (command === "play") {
    const query = args.join(" ").trim();
    if (!query) return reply("Masukkan judul lagu. Contoh: `play Nina Feast`");
    const statusMsg = await reply(fb.loading);
    try {
      const search = await yts(query);
      const video = pickBestSong(search?.videos, query);
      if (!video) return reply("Lagu tidak ditemukan.");

      const views = typeof video.views === "number" ? video.views.toLocaleString("id-ID") : (video.views || "-");
      const desc = (video.description || "-").slice(0, 200);
      const caption =
        `*[ PLAY YOUTUBE ]*\n\n` +
        `• Id : ${video.videoId || "-"}\n` +
        `• Title : ${video.title || "-"}\n` +
        `• Url : ${video.url || "-"}\n` +
        `• Size : Auto (Full Audio)\n` +
        `• Resolusi/Bitrate : 128 kbps\n` +
        `• Timestamp : ${video.timestamp || "-"}\n` +
        `• Upload : ${video.ago || "-"}\n` +
        `• Views : ${views}\n` +
        `• Author Name : ${video.author?.name || "-"}\n` +
        `• Author Channel : ${video.author?.url || "-"}\n` +
        `• Description : ${desc}\n\n` +
        `_Harap tunggu sebentar, permintaan anda akan segera dikirim_`;

      if (video.thumbnail) {
        await sock.sendMessage(jid, { image: { url: video.thumbnail }, caption }, { quoted: msg });
      } else {
        await reply(caption);
      }

      const audioRes = await downloadAudioWithYtDlp(video.url, query);
      await sock.sendMessage(
        jid,
        {
          audio: audioRes.buffer,
          mimetype: audioRes.mimetype,
          fileName: `${(video.title || "audio").replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 60) || "audio"}${audioRes.ext}`
        },
        { quoted: msg }
      );
    } catch (err) {
      console.error("[PLAY]", err.message);
      console.error("[PLAY]", err.message);
      await reply(/terkunci|tidak ditemukan/i.test(err.message) ? err.message : fb.error);
    }
    return true;
  }

  let url = (args[0] || "").trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return reply(`Masukkan tautan yang valid.\nContoh: \`${command} https://...\``);
  }

  let targetCmd = command;
  if (command === "mediadownload") {
    if (/tiktok\.com|vt\.tiktok/i.test(url)) targetCmd = "tiktokdownload";
    else if (/instagram\.com/i.test(url)) targetCmd = "instagramdownload";
    else if (/facebook\.com|fb\.watch/i.test(url)) targetCmd = "facebookdownload";
    else if (/youtu\.be|youtube\.com/i.test(url)) targetCmd = "youtubedownload";
    else if (/twitter\.com|x\.com/i.test(url)) targetCmd = "twitterdownload";
    else if (/pinterest\.com|pin\.it/i.test(url)) targetCmd = "pinterestdownload";
  }

  const statusMsg = await reply(fb.loading);

  try {
    if (targetCmd === "instagramdownload" && /instagram\.com\/share\//i.test(url)) {
      try {
        const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
        if (res.url && /instagram\.com/i.test(res.url)) url = res.url;
      } catch {}
    }
    if (targetCmd === "tiktokdownload") {
      const d = await fetchTikWM(url);
      const ttType = Array.isArray(d.images) && d.images.length ? "image" : "video";
      const ttCreated = d.create_time ? new Date(d.create_time * 1000).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "-";
      const ttCap =
        `*[ Tiktok Downloader ]*\n\n` +
        `- Id : ${d.id || "-"}\n` +
        `- Username : ${d.author?.unique_id || "-"}\n` +
        `- Nickname : ${d.author?.nickname || "-"}\n` +
        `- Type : ${ttType}\n` +
        `- CreateAt : ${ttCreated}\n` +
        `- Play : ${d.play_count ?? 0}\n` +
        `- Download : ${d.download_count ?? 0}\n` +
        `- Share : ${d.share_count ?? 0}\n` +
        `- Comment : ${d.comment_count ?? 0}\n` +
        `- Like : ${d.digg_count ?? 0}\n` +
        `- Favourite : ${d.collect_count ?? 0}\n` +
        `- Description : ${(d.title || "-").slice(0, 250)}`;
      if (ttType === "image") {
        for (let i = 0; i < Math.min(d.images.length, 6); i++) {
          await sock.sendMessage(jid, { image: { url: d.images[i] }, ...(i === 0 ? { caption: ttCap } : {}) }, { quoted: msg });
        }
      } else if (d.play) {
        await sock.sendMessage(jid, { video: { url: d.play }, caption: ttCap }, { quoted: msg });
      } else {
        throw new Error("Media TikTok tidak ditemukan.");
      }
      return true;
    }

    if (targetCmd === "tiktokaudio") {
      const d = await fetchTikWM(url);
      const audioUrl = d.music || d.music_info?.play;
      if (!audioUrl) throw new Error("Audio TikTok tidak tersedia.");
      await sock.sendMessage(
        jid,
        { audio: { url: audioUrl }, mimetype: "audio/mpeg", fileName: "tiktok-audio.mp3" },
        { quoted: msg }
      );
      return true;
    }

    if (targetCmd === "youtubeaudio") {
      const audioRes = await downloadAudioWithYtDlp(url);
      await sock.sendMessage(
        jid,
        { audio: audioRes.buffer, mimetype: audioRes.mimetype, fileName: `youtube-audio${audioRes.ext}` },
        { quoted: msg }
      );
      return true;
    }

    const vidBuf = await downloadVideoWithYtDlp(url);
    await sock.sendMessage(jid, { video: vidBuf }, { quoted: msg });
    return true;
  } catch (err) {
    console.error("[DOWNLOAD]", err.message);
    await sock.sendMessage(jid, {
      text: `Gagal mengunduh media. ${err.message}`,
      edit: statusMsg.key
    });
    return true;
  }
}

const DOWNLOAD_COMMANDS = new Set([
  "tiktokdownload", "tiktokaudio", "instagramdownload", "facebookdownload",
  "youtubedownload", "youtubeaudio", "twitterdownload", "pinterestdownload",
  "mediadownload", "play"
]);

module.exports = { DOWNLOAD_COMMANDS, handleDownloadCommands };
