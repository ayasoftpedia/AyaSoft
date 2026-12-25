const fb = require("./feedback");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");

const READMORE = String.fromCharCode(8206).repeat(4001);

function replaceVowels(str, v) {
  return str.replace(/[aiueo]/g, v).replace(/[AIUEO]/g, v.toUpperCase());
}

function detectPlatform(id = "") {
  if (!id) return "Tidak diketahui";
  if (id.startsWith("3EB0")) return "WhatsApp Web / Desktop / Bot";
  if (id.length === 20 || id.startsWith("3A")) return "iOS (iPhone)";
  if (id.length >= 28 || id.startsWith("BAE5") || id.startsWith("AC")) return "Android";
  return "WhatsApp Client";
}

function styleFonts(text) {
  const mapFont = (str, upperBase, lowerBase) =>
    str.split("").map((c) => {
      const code = c.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperBase + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerBase + (code - 97));
      return c;
    }).join("");
  return [
    `1. ${mapFont(text, 0x1D400, 0x1D41A)}`,
    `2. ${mapFont(text, 0x1D434, 0x1D44E)}`,
    `3. ${mapFont(text, 0x1D5D4, 0x1D5EE)}`,
    `4. ${mapFont(text, 0x1D670, 0x1D68A)}`
  ].join("\n");
}

async function handleToolsCommands(sock, msg, command, args, ctxInfo) {
  const { jid } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const raw = args.join(" ").trim();
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage;

  switch (command) {
    case "cekplatform": {
      const targetId = ctx?.stanzaId || msg.key.id;
      return reply(`Platform terdeteksi: *${detectPlatform(targetId)}*`);
    }
    case "ebase64":
    case "enc": {
      if (!raw) return reply(`Masukkan teks. Contoh: \`${command} halo\``);
      return reply(Buffer.from(raw, "utf8").toString("base64"));
    }
    case "dbase64":
    case "dec": {
      if (!raw) return reply(`Masukkan teks base64. Contoh: \`${command} aGFsbw==\``);
      return reply(Buffer.from(raw, "base64").toString("utf8"));
    }
    case "ehex": {
      if (!raw) return reply("Masukkan teks. Contoh: `ehex halo`");
      return reply(Buffer.from(raw, "utf8").toString("hex"));
    }
    case "dhex": {
      if (!raw) return reply("Masukkan hex. Contoh: `dhex 68616c6f`");
      return reply(Buffer.from(raw.replace(/\s+/g, ""), "hex").toString("utf8"));
    }
    case "halah": return reply(raw ? replaceVowels(raw, "a") : "Masukkan teks. Contoh: `halah aku lapar`");
    case "heleh": return reply(raw ? replaceVowels(raw, "e") : "Masukkan teks. Contoh: `heleh aku lapar`");
    case "hilih": return reply(raw ? replaceVowels(raw, "i") : "Masukkan teks. Contoh: `hilih aku lapar`");
    case "holoh": return reply(raw ? replaceVowels(raw, "o") : "Masukkan teks. Contoh: `holoh aku lapar`");
    case "huluh": return reply(raw ? replaceVowels(raw, "u") : "Masukkan teks. Contoh: `huluh aku lapar`");
    case "font": {
      if (!raw) return reply("Masukkan teks. Contoh: `font Satya Bot`");
      return reply(styleFonts(raw));
    }
    case "readmore": {
      const [a, b] = raw.split("|");
      if (!a || !b) return reply("Gunakan: `readmore teks_awal|teks_tersembunyi`");
      return reply(`${a.trim()}${READMORE}${b.trim()}`);
    }
    case "qrcode": {
      if (!raw) return reply("Masukkan teks atau link. Contoh: `qrcode https://ayasoft.my.id`");
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(raw)}`;
      await sock.sendMessage(jid, { image: { url }, caption: `QR Code: ${raw}` }, { quoted: msg });
      return true;
    }
    case "shortlink": {
      if (!raw || !/^https?:\/\//i.test(raw)) return reply("Masukkan URL lengkap (diawali `http://` atau `https://`).");
      try {
        const res = await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(raw)}`);
        const shortUrl = (await res.text()).trim();
        return reply(`Shortlink: ${shortUrl}`);
      } catch {
        return reply(fb.error);
      }
    }
    case "translate": {
      const lang = args[0] && args[0].length <= 5 ? args[0].toLowerCase() : "id";
      const textToTr = args[0] && args[0].length <= 5 ? args.slice(1).join(" ").trim() : raw;
      if (!textToTr) return reply("Gunakan: `translate <kode_bahasa> <teks>`\nContoh: `translate en halo dunia`");
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(textToTr)}`;
        const res = await fetch(url);
        const data = await res.json();
        const translated = (data[0] || []).map((x) => x[0]).join("");
        return reply(`*Translate (${lang})*\n${translated}`);
      } catch {
        return reply(fb.error);
      }
    }
    case "poll": {
      const parts = raw.split("|").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 3) return reply("Gunakan: `poll Pertanyaan|Opsi 1|Opsi 2|...`");
      const [name, ...values] = parts;
      await sock.sendMessage(jid, { poll: { name, values: values.slice(0, 12), selectableCount: 1 } });
      return true;
    }
    case "fakereply": {
      const [numRaw, fakeText, realText] = raw.split("|").map((s) => (s || "").trim());
      const num = (numRaw || "").replace(/[^0-9]/g, "");
      if (!num || !fakeText || !realText) return reply("Gunakan: `fakereply 628xxx|pesan_palsu|balasan`");
      const fakeQuoted = {
        key: { fromMe: false, participant: `${num}@s.whatsapp.net`, remoteJid: jid },
        message: { conversation: fakeText }
      };
      await sock.sendMessage(jid, { text: realText }, { quoted: fakeQuoted });
      return true;
    }
    case "kirim": {
      const num = (args[0] || "").replace(/[^0-9]/g, "");
      const textOut = args.slice(1).join(" ").trim();
      if (num.length < 8 || !textOut) return reply("Gunakan: `kirim 628xxx <pesan>`");
      await sock.sendMessage(`${num}@s.whatsapp.net`, { text: textOut });
      return reply(`Pesan terkirim ke ${num}.`);
    }
    case "readviewonce": {
      const vo =
        quoted?.viewOnceMessage?.message ||
        quoted?.viewOnceMessageV2?.message ||
        quoted?.viewOnceMessageV2Extension?.message;
      if (!vo) return reply("Reply pesan view-once (sekali lihat).");
      const fake = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: vo };
      const buf = await downloadMediaMessage(fake, "buffer", {});
      if (vo.imageMessage) await sock.sendMessage(jid, { image: buf, caption: vo.imageMessage.caption || "" }, { quoted: msg });
      else if (vo.videoMessage) await sock.sendMessage(jid, { video: buf, caption: vo.videoMessage.caption || "" }, { quoted: msg });
      else if (vo.audioMessage) await sock.sendMessage(jid, { audio: buf, mimetype: vo.audioMessage.mimetype || "audio/ogg; codecs=opus", ptt: true }, { quoted: msg });
      return true;
    }
    case "toviewonce": {
      const target = quoted?.imageMessage || quoted?.videoMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
        : (msg.message?.imageMessage || msg.message?.videoMessage ? msg : null);
      if (!target) return reply("Kirim atau reply foto/video untuk diubah menjadi view-once.");
      const buf = await downloadMediaMessage(target, "buffer", {});
      if (target.message.imageMessage) await sock.sendMessage(jid, { image: buf, viewOnce: true }, { quoted: msg });
      else await sock.sendMessage(jid, { video: buf, viewOnce: true }, { quoted: msg });
      return true;
    }
    case "hdsw":
    case "swhd": {
      const target = quoted?.imageMessage || quoted?.videoMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
        : (msg.message?.imageMessage || msg.message?.videoMessage ? msg : null);
      if (!target) return reply("Kirim atau reply foto/video untuk diproses ulang.");
      const buf = await downloadMediaMessage(target, "buffer", {});
      if (target.message.imageMessage) await sock.sendMessage(jid, { image: buf, caption: "Media siap diunggah ke status." }, { quoted: msg });
      else await sock.sendMessage(jid, { video: buf, caption: "Media siap diunggah ke status." }, { quoted: msg });
      return true;
    }
    case "tolive":
    case "toquickvideo": {
      const target = quoted?.videoMessage || quoted?.imageMessage
        ? { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
        : (msg.message?.videoMessage || msg.message?.imageMessage ? msg : null);
      if (!target) return reply("Kirim atau reply *foto / video* untuk dijadikan Live Video.");
      try {
        const buf = await downloadMediaMessage(target, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        if (target.message.videoMessage) {
          await sock.sendMessage(jid, { video: buf, gifPlayback: true }, { quoted: msg });
        } else {
          // Konversi foto -> video zoom halus 3 detik ala Live Photo (bukan bulat PTV)
          const { execFile } = require("child_process");
          const fs = require("fs");
          const os = require("os");
          const path = require("path");
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tolive-"));
          const inp = path.join(dir, "in.jpg");
          const out = path.join(dir, "out.mp4");
          try {
            fs.writeFileSync(inp, buf);
            await new Promise((resolve, reject) => {
              execFile("ffmpeg", [
                "-y", "-loop", "1", "-i", inp,
                "-vf", "scale=720:720:force_original_aspect_ratio=decrease,pad=720:720:(ow-iw)/2:(oh-ih)/2:color=black,zoompan=z='min(zoom+0.0018,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=75:s=720x720:fps=25",
                "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out
              ], { timeout: 30000 }, (e) => e ? reject(e) : resolve());
            });
            await sock.sendMessage(jid, { video: fs.readFileSync(out), gifPlayback: true }, { quoted: msg });
          } finally {
            fs.rmSync(dir, { recursive: true, force: true });
          }
        }
      } catch (err) {
        console.error("[TOLIVE]", err.message);
        await reply("Gagal memproses permintaan. Coba lagi sebentar.");
      }
      return true;
    }
    default:
      return false;
  }
}

const TOOLS_COMMANDS = new Set([
  "cekplatform", "dbase64", "dec", "dhex", "ebase64", "ehex", "enc", "fakereply",
  "font", "halah", "hdsw", "heleh", "hilih", "holoh", "huluh", "kirim", "poll",
  "qrcode", "readmore", "readviewonce", "shortlink", "swhd", "tolive",
  "toquickvideo", "toviewonce", "translate"
]);

module.exports = { TOOLS_COMMANDS, handleToolsCommands };
