// Kelompok 3 command langsung: cekpremium, kirim, rawmessage, qrcode.
const E = require("./economy");
const { targetsOf } = require("./groupadmin");

const ACTIONS = new Set(["cekpremium", "kirim", "rawmessage", "qrcode"]);
const DAY = 24 * 60 * 60 * 1000;
const phoneOfJid = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

async function run({ uid, sock, jid, m, name, args, sender, senderJid, settings, say }) {
  if (name === "cekpremium") {
    const phone = phoneOfJid(senderJid || sender);
    const u = E.getUser(uid, phone);
    const left = Math.max(0, Math.ceil((u.premiumUntil - Date.now()) / DAY));
    return say(E.isPremium(uid, phone)
      ? `Status premium: aktif, sisa ${left} hari.`
      : "Status premium: belum aktif. Beli paket di menu harga untuk mengaktifkan.");
  }

  if (name === "kirim") {
    const text = args.join(" ");
    const [numRaw, ...rest] = text.split("|");
    const num = String(numRaw || "").replace(/\D/g, "");
    const msg = rest.join("|").trim();
    if (!/^\d{8,15}$/.test(num) || !msg) return say("Format: !kirim 628xxxxxxxxxx | pesan");
    await sock.sendMessage(`${num}@s.whatsapp.net`, { text: msg });
    return say(`Pesan terkirim ke ${num}.`);
  }

  if (name === "rawmessage") {
    const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.contextInfo || {};
    if (!ctx.quotedMessage) return say("Balas (reply) pesan yang mau dilihat datanya.");
    let json = JSON.stringify(ctx.quotedMessage, (_k, v) => (v && v.type === "Buffer" ? "[buffer]" : v), 2);
    if (json.length > 3500) json = json.slice(0, 3500) + "\n...(terpotong)";
    return say("```\n" + json + "\n```");
  }

  if (name === "qrcode") {
    const text = args.join(" ").trim();
    if (!text) return say("Format: !qrcode teks atau link");
    const QR = require("qrcode");
    const buf = await QR.toBuffer(text, { width: 512, margin: 2 });
    return sock.sendMessage(jid, { image: buf, caption: text.slice(0, 200) }, { quoted: m });
  }
}

module.exports = { ACTIONS, run };
