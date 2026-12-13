// AI (ChatGPT) untuk bot:
//   - command "ai" dan "gpt4": tanya jawab teks.
//   - command "aivoice": teks diubah jadi voice note.
//   - obrolan suara: voice note yang dikirim ke chat pribadi dijawab dengan teks dan voice note,
//     selama command "ai" aktif. Panggilan suara masuk ditolak dengan pesan yang mengarahkan ke voice note.
// Butuh OPENAI_API_KEY di environment server. Tanpa kunci, bot memberi tahu, bukan diam.

const U = require("./userdata");

const ACTIONS = new Set(["ai", "gpt4", "aivoice"]);
const OPENAI = "https://api.openai.com/v1";
const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";
const PREMIUM_MODEL = "gpt-4o";
const STT_MODEL = "whisper-1";
const TTS_MODEL = "tts-1";
const TTS_VOICE = "alloy";
const HISTORY_TURNS = 8;
const MAX_TTS_CHARS = 1000;
const VOICE_MIME = "audio/ogg; codecs=opus";
const SYSTEM = "Kamu asisten AI di WhatsApp. Jawab dalam bahasa Indonesia yang santai dan singkat (maksimal 3 kalimat), karena jawabanmu bisa dibacakan sebagai suara.";
const MSG_NO_KEY = "Fitur AI belum aktif di server. Hubungi admin AyaSoft.";
const MSG_ERROR = "Maaf, asisten AI sedang gangguan. Coba lagi sebentar.";

// Riwayat percakapan per chat, disimpan di memori (hilang saat server restart).
const history = new Map();
const logger = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return logger; } };

function keyOk() {
  return !!process.env.OPENAI_API_KEY;
}

// Fitur AI aktif bila command "ai" dinyalakan di dashboard.
function voiceEnabled(uid) {
  if (!uid) return false;
  const c = U.getCommands(uid).find((x) => x.name === "ai");
  return !!(c && c.active && !c.maintenance);
}

async function openai(pathname, init = {}, timeoutMs = 60000) {
  const res = await fetch(OPENAI + pathname, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, ...(init.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`OpenAI ${res.status}: ${detail.slice(0, 200)}`);
  }
  return res;
}

async function chat(key, userText, model = CHAT_MODEL) {
  const past = history.get(key) || [];
  const messages = [{ role: "system", content: SYSTEM }, ...past, { role: "user", content: userText }];
  const res = await openai("/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, max_tokens: 300 }),
  });
  const data = await res.json();
  const answer = (data.choices?.[0]?.message?.content || "").trim() || "Maaf, aku belum punya jawaban.";
  history.set(key, [...past, { role: "user", content: userText }, { role: "assistant", content: answer }].slice(-HISTORY_TURNS * 2));
  if (history.size > 500) history.delete(history.keys().next().value);
  return answer;
}

// Teks jadi voice note (Ogg Opus), siap dikirim sebagai ptt.
async function speak(text) {
  const res = await openai("/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: text.slice(0, MAX_TTS_CHARS), response_format: "opus" }),
  });
  return Buffer.from(await res.arrayBuffer());
}

async function transcribe(buf, mimetype) {
  const form = new FormData();
  form.append("model", STT_MODEL);
  form.append("language", "id");
  form.append("file", new Blob([buf], { type: mimetype || "audio/ogg" }), "voice.ogg");
  const res = await openai("/audio/transcriptions", { method: "POST", body: form }, 90000);
  const data = await res.json();
  return String(data.text || "").trim();
}

function textOf(m, args) {
  const typed = args.join(" ").trim();
  if (typed) return typed;
  const q = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  return (q?.conversation || q?.extendedTextMessage?.text || "").trim();
}

// Command ai, gpt4, aivoice.
async function run({ sock, jid, m, uid, name, args, say, prefix }) {
  if (!keyOk()) return say(MSG_NO_KEY);
  const text = textOf(m, args);
  if (!text) return say(`Contoh: ${prefix || ""}${name} <teks>`);
  try {
    if (name === "aivoice") {
      const audio = await speak(text);
      return sock.sendMessage(jid, { audio, ptt: true, mimetype: VOICE_MIME }, { quoted: m });
    }
    const model = name === "gpt4" ? PREMIUM_MODEL : CHAT_MODEL;
    const answer = await chat(`${uid}|${jid}`, text, model);
    return say(answer);
  } catch (err) {
    return say(MSG_ERROR);
  }
}

// Voice note masuk ke chat pribadi: transkrip, jawab, lalu kirim teks dan voice note.
// Mengembalikan true bila pesan sudah ditangani (agar tidak diproses sebagai command).
async function onVoiceNote({ bot, sock, m }) {
  const jid = m.key?.remoteJid;
  if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast" || m.key?.fromMe) return false;
  const node = m.message?.audioMessage;
  if (!node || !node.ptt) return false;
  if (!voiceEnabled(bot.userId)) return false;
  if (!keyOk()) {
    await sock.sendMessage(jid, { text: MSG_NO_KEY }, { quoted: m }).catch(() => {});
    return true;
  }
  try {
    const { downloadMediaMessage } = require("@whiskeysockets/baileys");
    const buf = await downloadMediaMessage({ key: m.key, message: m.message }, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
    const said = await transcribe(buf, node.mimetype);
    if (!said) {
      await sock.sendMessage(jid, { text: "Maaf, suaramu tidak terdengar jelas. Coba kirim ulang." }, { quoted: m });
      return true;
    }
    const answer = await chat(`${bot.userId}|${jid}`, said);
    await sock.sendMessage(jid, { text: answer }, { quoted: m });
    const audio = await speak(answer);
    await sock.sendMessage(jid, { audio, ptt: true, mimetype: VOICE_MIME }, { quoted: m });
  } catch (err) {
    bot.log?.(`AI voice: ${err.message}`, "warn");
    await sock.sendMessage(jid, { text: MSG_ERROR }, { quoted: m }).catch(() => {});
  }
  return true;
}

module.exports = { ACTIONS, run, onVoiceNote, voiceEnabled };
