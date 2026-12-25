const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const { addXp } = require("./db");

let FFMPEG_BIN = "ffmpeg";
try {
  const staticPath = require("ffmpeg-static");
  if (staticPath && fs.existsSync(staticPath)) FFMPEG_BIN = staticPath;
} catch {}

const COLORS_RGB = {
  merah: [229, 57, 53],
  kuning: [251, 192, 45],
  hijau: [67, 160, 71],
  biru: [30, 136, 229],
  wild: [33, 33, 33]
};

const COLOR_EMOJI = {
  merah: "🔴",
  kuning: "🟡",
  hijau: "🟢",
  biru: "🔵",
  wild: "⚫"
};

const GLYPHS = {
  "0": ["01110","10001","10011","10101","11001","10001","01110"],
  "1": ["00100","01100","00100","00100","00100","00100","01110"],
  "2": ["01110","10001","00001","00110","01000","10000","11111"],
  "3": ["11110","00001","00001","01110","00001","00001","11110"],
  "4": ["00010","00110","01010","10010","11111","00010","00010"],
  "5": ["11111","10000","11110","00001","00001","10001","01110"],
  "6": ["01110","10000","11110","10001","10001","10001","01110"],
  "7": ["11111","00001","00010","00100","01000","01000","01000"],
  "8": ["01110","10001","10001","01110","10001","10001","01110"],
  "9": ["01110","10001","10001","01111","00001","00001","01110"],
  "+": ["00000","00100","00100","11111","00100","00100","00000"],
  "S": ["01110","10011","10101","10101","11001","10001","01110"],
  "R": ["00100","01110","10101","00100","10101","01110","00100"],
  "W": ["10001","10001","10001","10101","10101","11011","10001"]
};

function cardLabel(val) {
  if (val === "skip") return "S";
  if (val === "reverse") return "R";
  if (val === "wild") return "W";
  return String(val);
}

function drawGlyph(buf, W, H, text, cx, cy, scale, rgb, shadow = false) {
  const chars = text.split("");
  const charW = 5 * scale;
  const gap = Math.max(2, Math.floor(scale * 0.9));
  const totalW = chars.length * charW + (chars.length - 1) * gap;
  const totalH = 7 * scale;
  const startX = Math.floor(cx - totalW / 2);
  const startY = Math.floor(cy - totalH / 2);

  const paint = (ox, oy, col) => {
    chars.forEach((ch, ci) => {
      const g = GLYPHS[ch] || GLYPHS["W"];
      const bx = startX + ci * (charW + gap) + ox;
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (g[r][c] !== "1") continue;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const px = bx + c * scale + dx;
              const py = startY + r * scale + dy + oy;
              if (px >= 0 && px < W && py >= 0 && py < H) {
                const i = (py * W + px) * 4;
                buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
              }
            }
          }
        }
      }
    });
  };
  if (shadow) paint(Math.max(3, Math.floor(scale * 0.35)), Math.max(3, Math.floor(scale * 0.35)), [20, 20, 20]);
  paint(0, 0, rgb);
}

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = x < x0 + r ? x0 + r : (x > x1 - r ? x1 - r : x);
  const cy = y < y0 + r ? y0 + r : (y > y1 - r ? y1 - r : y);
  return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
}

// Sisipkan EXIF "uno-card": "merah_7" ke WebP agar stiker bisa dikenali saat dikirim balik
function attachUnoExif(webp, cardId) {
  const payload = {
    "sticker-pack-id": "com.satyabot.uno",
    "sticker-pack-name": "UNO Cards",
    "sticker-pack-publisher": "Satya Bot",
    "uno-card": cardId,
    emojis: ["🃏"]
  };
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  exifHeader.writeUInt32LE(json.length, 14);
  const exif = Buffer.concat([exifHeader, json]);
  const chunk = Buffer.alloc(8 + exif.length + (exif.length % 2));
  chunk.write("EXIF", 0, 4, "ascii");
  chunk.writeUInt32LE(exif.length, 4);
  exif.copy(chunk, 8);

  // Pastikan header VP8X dengan EXIF flag
  let base = webp;
  if (webp.toString("ascii", 12, 16) !== "VP8X") {
    const body = webp.subarray(12);
    const vp8x = Buffer.alloc(18);
    vp8x.write("VP8X", 0, 4, "ascii");
    vp8x.writeUInt32LE(10, 4);
    vp8x[8] = 0x10;
    vp8x.writeUIntLE(511, 12, 3);
    vp8x.writeUIntLE(511, 15, 3);
    base = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), vp8x, body]);
  }
  const out = Buffer.concat([base, chunk]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function readUnoCardFromExif(webp) {
  try {
    let off = 12;
    while (off + 8 <= webp.length) {
      const id = webp.toString("ascii", off, off + 4);
      const sz = webp.readUInt32LE(off + 4);
      const padded = sz + (sz % 2);
      if (off + 8 + padded > webp.length) break;
      if (id === "EXIF") {
        const raw = webp.subarray(off + 8, off + 8 + sz);
        const s = raw.indexOf("{");
        const e = raw.lastIndexOf("}");
        if (s !== -1 && e > s) {
          const obj = JSON.parse(raw.subarray(s, e + 1).toString("utf8"));
          if (obj["uno-card"]) return obj["uno-card"];
        }
      }
      off += 8 + padded;
    }
  } catch {}
  return null;
}

const cardWebpCache = new Map();

async function renderUnoCardWebp(color, value) {
  const cardId = `${color}_${value}`;
  if (cardWebpCache.has(cardId)) return cardWebpCache.get(cardId);

  const W = 512, H = 512;
  const buf = Buffer.alloc(W * H * 4, 0);
  const bg = COLORS_RGB[color] || COLORS_RGB.wild;

  const x0 = 96, y0 = 18, x1 = 416, y1 = 494;
  const radOuter = 34, radInner = 24, border = 14;
  const cx = 256, cy = 256;
  const angle = -0.45;
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  const a = 112, b = 178;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inRoundedRect(x, y, x0, y0, x1, y1, radOuter)) continue;
      const i = (y * W + x) * 4;
      const insideBody = inRoundedRect(x, y, x0 + border, y0 + border, x1 - border, y1 - border, radInner);
      if (!insideBody) {
        buf[i] = 250; buf[i + 1] = 250; buf[i + 2] = 250; buf[i + 3] = 255;
        continue;
      }
      const dx = x - cx, dy = y - cy;
      const rx = dx * cosA + dy * sinA;
      const ry = -dx * sinA + dy * cosA;
      const ell = (rx * rx) / (a * a) + (ry * ry) / (b * b);
      if (ell <= 1.0 && ell >= 0.84) {
        buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 255; buf[i + 3] = 255;
      } else if (ell < 0.84 && color === "wild") {
        const qCol = dx < 0 && dy < 0 ? COLORS_RGB.merah
          : dx >= 0 && dy < 0 ? COLORS_RGB.biru
          : dx < 0 && dy >= 0 ? COLORS_RGB.kuning
          : COLORS_RGB.hijau;
        buf[i] = qCol[0]; buf[i + 1] = qCol[1]; buf[i + 2] = qCol[2]; buf[i + 3] = 255;
      } else {
        buf[i] = bg[0]; buf[i + 1] = bg[1]; buf[i + 2] = bg[2]; buf[i + 3] = 255;
      }
    }
  }

  const label = cardLabel(value);
  const mainScale = label.length > 1 ? 14 : 22;
  drawGlyph(buf, W, H, label, cx, cy, mainScale, [255, 255, 255], true);
  drawGlyph(buf, W, H, label, x0 + 48, y0 + 54, label.length > 1 ? 5 : 7, [255, 255, 255], false);
  drawGlyph(buf, W, H, label, x1 - 48, y1 - 54, label.length > 1 ? 5 : 7, [255, 255, 255], false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uno-"));
  const out = path.join(dir, "card.webp");
  try {
    await new Promise((resolve, reject) => {
      const p = spawn(FFMPEG_BIN, [
        "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", "512x512", "-i", "pipe:0",
        "-c:v", "libwebp", "-lossless", "1", out
      ], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d.toString()));
      p.on("error", reject);
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-200)))));
      p.stdin.end(buf);
    });
    const rawWebp = fs.readFileSync(out);
    const tagged = attachUnoExif(rawWebp, cardId);
    if (cardWebpCache.size < 65) cardWebpCache.set(cardId, tagged);
    return tagged;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const unoRooms = new Map();

function createDeck() {
  const colors = ["merah", "kuning", "hijau", "biru"];
  const vals = ["0","1","2","3","4","5","6","7","8","9","skip","reverse","+2"];
  const deck = [];
  for (const c of colors) {
    for (const v of vals) {
      deck.push({ color: c, value: v });
      if (v !== "0") deck.push({ color: c, value: v });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ color: "wild", value: "wild" });
    deck.push({ color: "wild", value: "+4" });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function formatCardText(c) {
  return `${COLOR_EMOJI[c.color] || "⚫"} ${c.color.toUpperCase()} ${c.value.toUpperCase()}`;
}

function canPlay(card, top, activeColor) {
  if (card.color === "wild") return true;
  return card.color === activeColor || card.value === top.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tagOf(p) {
  return p.num === "BOT" ? "*Bot*" : `@${p.jid.split("@")[0]}`;
}

function mentionsOf(...players) {
  return players.filter((p) => p && p.num !== "BOT" && p.jid).map((p) => p.jid);
}

// Kirim stiker kartu tangan ke PC pemain (pakai JID asli agar selalu terkirim, termasuk @lid)
async function sendHandStickersToPC(sock, player) {
  if (!player || player.num === "BOT" || !player.jid) return;
  const lines = player.hand.map((c, i) => `${i + 1}. ${formatCardText(c)}`).join("\n");
  await sock.sendMessage(player.jid, {
    text: `*Kartu UNO Kamu (${player.hand.length})*\n\n${lines}\n\n_Kirim langsung stiker kartu di bawah ke grup saat giliranmu!_`
  }).catch((e) => console.error("[UNO PC TEXT]", e.message));
  for (const c of player.hand) {
    try {
      const webp = await renderUnoCardWebp(c.color, c.value);
      await sock.sendMessage(player.jid, { sticker: webp });
      await sleep(250);
    } catch (e) {
      console.error("[UNO PC STK]", e.message);
    }
  }
}

// Kirim seluruh koleksi 54 stiker kartu UNO ke PC pemain
async function sendFullUnoPackToPC(sock, targetJid) {
  const colors = ["merah", "kuning", "hijau", "biru"];
  const vals = ["0","1","2","3","4","5","6","7","8","9","skip","reverse","+2"];
  const allCards = [];
  for (const c of colors) {
    for (const v of vals) allCards.push({ color: c, value: v });
  }
  allCards.push({ color: "wild", value: "wild" }, { color: "wild", value: "+4" });

  await sock.sendMessage(targetJid, {
    text: `*Pack Lengkap Stiker UNO (${allCards.length} kartu)*\nSedang mengirim seluruh stiker UNO ke PC kamu...`
  }).catch(() => {});

  for (const c of allCards) {
    try {
      const webp = await renderUnoCardWebp(c.color, c.value);
      await sock.sendMessage(targetJid, { sticker: webp });
      await sleep(200);
    } catch {}
  }
}

async function sendTableSticker(sock, jid, card, captionText, mentions = []) {
  try {
    const webp = await renderUnoCardWebp(card.color, card.value);
    await sock.sendMessage(jid, { sticker: webp });
  } catch (e) {
    console.error("[UNO STICKER]", e.message);
  }
  await sock.sendMessage(jid, { text: captionText, mentions });
}

async function applyPlayedCard(sock, jid, room, cur, cardIdx, nextColor) {
  const [chosen] = cur.hand.splice(cardIdx, 1);
  room.top = chosen;
  room.activeColor = nextColor;
  room.waitingWildColor = null;

  if (cur.hand.length === 0) {
    unoRooms.delete(jid);
    if (cur.num !== "BOT") addXp(cur.num, 100, 100);
    await sock.sendMessage(jid, {
      text: `🎉 *UNO SELESAI!*\nPemenang: ${tagOf(cur)}${cur.num !== "BOT" ? "\nHadiah: +100 XP · +100 Balance" : ""}`,
      mentions: mentionsOf(cur)
    });
    return;
  }

  let step = 1;
  let note = "";
  if (chosen.value === "reverse") {
    if (room.players.length === 2) step = 2;
    else room.dir *= -1;
    note = " (Arah dibalik!)";
  } else if (chosen.value === "skip") {
    step = 2;
    note = " (Skip!)";
  } else if (chosen.value === "+2" || chosen.value === "+4") {
    const victimIdx = (room.turn + room.dir + room.players.length) % room.players.length;
    const victim = room.players[victimIdx];
    const drawN = chosen.value === "+4" ? 4 : 2;
    const drawnCards = [];
    for (let k = 0; k < drawN; k++) {
      if (!room.deck.length) room.deck = createDeck();
      const nc = room.deck.pop();
      victim.hand.push(nc);
      drawnCards.push(nc);
    }
    if (victim.num !== "BOT" && victim.jid) {
      await sock.sendMessage(victim.jid, { text: `Kamu kena *+${drawN}*! Kartu tambahanmu:` }).catch(() => {});
      for (const nc of drawnCards) {
        try {
          await sock.sendMessage(victim.jid, { sticker: await renderUnoCardWebp(nc.color, nc.value) });
          await sleep(200);
        } catch {}
      }
    }
    step = 2;
    note = ` (+${drawN} kartu!)`;
  }

  room.turn = (room.turn + room.dir * step + room.players.length * 4) % room.players.length;
  const next = room.players[room.turn];
  const unoAlert = cur.hand.length === 1 ? "\n🔥 *UNO!* (Sisa 1 kartu!)" : "";
  await sock.sendMessage(jid, {
    text:
      `${tagOf(cur)} buang *${formatCardText(chosen)}*${note}${unoAlert}\n` +
      `Warna aktif: ${COLOR_EMOJI[room.activeColor]} *${room.activeColor.toUpperCase()}*\n` +
      `Giliran: ${tagOf(next)} _(kirim stiker UNO atau \`uno ambil\`)_`,
    mentions: mentionsOf(cur, next)
  });

  if (next.num === "BOT") setTimeout(() => botPlayTurn(sock, jid, room), 1500);
}

async function botPlayTurn(sock, jid, room) {
  const bot = room.players[room.turn];
  if (!bot || bot.num !== "BOT") return;
  const idx = bot.hand.findIndex((c) => canPlay(c, room.top, room.activeColor));
  if (idx === -1) {
    if (!room.deck.length) room.deck = createDeck();
    bot.hand.push(room.deck.pop());
    room.turn = (room.turn + room.dir + room.players.length) % room.players.length;
    const next = room.players[room.turn];
    await sock.sendMessage(jid, {
      text: `Bot ambil 1 kartu (sisa ${bot.hand.length}).\nGiliran: ${tagOf(next)}`,
      mentions: mentionsOf(next)
    });
    return;
  }
  const played = bot.hand[idx];
  const nextColor = played.color === "wild" ? ["merah","kuning","hijau","biru"][Math.floor(Math.random()*4)] : played.color;
  try {
    await sock.sendMessage(jid, { sticker: await renderUnoCardWebp(played.color, played.value) });
  } catch {}
  await applyPlayedCard(sock, jid, room, bot, idx, nextColor);
}

async function handleUnoSticker(sock, msg, senderNum) {
  const jid = msg.key.remoteJid;
  const room = unoRooms.get(jid);
  if (!room || !room.started || !msg.message?.stickerMessage) return false;

  const cur = room.players[room.turn];
  if (!cur || cur.num !== senderNum) return false;

  try {
    const buf = await downloadMediaMessage(msg, "buffer", {});
    const cardId = readUnoCardFromExif(buf);
    if (!cardId || !cardId.includes("_")) return false;
    const [color, value] = cardId.split("_");
    const cardIdx = cur.hand.findIndex((c) => c.color === color && c.value === value);
    if (cardIdx === -1) {
      await sock.sendMessage(jid, { text: `Kamu tidak punya kartu *${color.toUpperCase()} ${value.toUpperCase()}* di tangan.` }, { quoted: msg });
      return true;
    }
    const chosen = cur.hand[cardIdx];
    if (!canPlay(chosen, room.top, room.activeColor)) {
      await sock.sendMessage(jid, {
        text: `Kartu *${formatCardText(chosen)}* tidak cocok dengan warna *${room.activeColor.toUpperCase()}* atau simbol *${room.top.value.toUpperCase()}*.`
      }, { quoted: msg });
      return true;
    }
    if (chosen.color === "wild") {
      room.waitingWildColor = { senderNum, cardIdx };
      await sock.sendMessage(jid, {
        text: "Kartu Wild diterima! Ketik warna yang dipilih: `merah`, `kuning`, `hijau`, atau `biru`."
      }, { quoted: msg });
      return true;
    }
    await applyPlayedCard(sock, jid, room, cur, cardIdx, chosen.color);
    return true;
  } catch (err) {
    console.error("[UNO STICKER PLAY]", err.message);
    return false;
  }
}

async function handleUnoWildColor(sock, msg, text, senderNum) {
  const jid = msg.key.remoteJid;
  const room = unoRooms.get(jid);
  if (!room || !room.waitingWildColor || room.waitingWildColor.senderNum !== senderNum) return false;
  const col = (text || "").trim().toLowerCase();
  if (!["merah", "kuning", "hijau", "biru"].includes(col)) return false;
  const cur = room.players[room.turn];
  const { cardIdx } = room.waitingWildColor;
  await applyPlayedCard(sock, jid, room, cur, cardIdx, col);
  return true;
}

async function handleUnoCommand(sock, msg, args, ctxInfo) {
  const { jid, senderJid, senderNum } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const sub = (args[0] || "").toLowerCase();
  const room = unoRooms.get(jid);

  if (sub === "pack") {
    await reply("Mengirim pack lengkap 54 stiker kartu UNO ke chat pribadi (PC) kamu...");
    sendFullUnoPackToPC(sock, senderJid).catch(() => {});
    return true;
  }

  if (sub === "buat") {
    if (room) return reply("Sudah ada room UNO di chat ini. Ketik `uno join` atau `uno stop`.");
    const hostPlayer = { num: senderNum, jid: senderJid, hand: [] };
    unoRooms.set(jid, {
      started: false,
      host: senderNum,
      players: [hostPlayer],
      deck: [],
      top: null,
      activeColor: "",
      turn: 0,
      dir: 1,
      waitingWildColor: null
    });
    return reply(
      `*Room UNO Dibuat!*\n` +
      `• Host: ${tagOf(hostPlayer)}\n\n` +
      `Ketik \`uno join\` untuk ikut, \`uno pack\` untuk ambil pack stiker UNO, lalu \`uno mulai\`.`,
      { mentions: mentionsOf(hostPlayer) }
    );
  }

  if (sub === "join") {
    if (!room) return reply("Belum ada room UNO. Buat dulu dengan `uno buat`.");
    if (room.started) return reply("Permainan UNO sudah berjalan.");
    if (room.players.some((p) => p.num === senderNum)) return reply("Kamu sudah bergabung di room ini.");
    if (room.players.length >= 8) return reply("Room UNO sudah penuh (maks. 8 pemain).");
    const np = { num: senderNum, jid: senderJid, hand: [] };
    room.players.push(np);
    return reply(`${tagOf(np)} bergabung (${room.players.length} pemain).`, { mentions: mentionsOf(np) });
  }

  if (sub === "mulai") {
    if (!room) return reply("Belum ada room UNO. Buat dulu dengan `uno buat`.");
    if (room.started) return reply("Permainan sudah dimulai.");
    if (room.players.length === 1) room.players.push({ num: "BOT", jid: null, hand: [] });
    room.deck = createDeck();

    await reply("Membagikan stiker kartu UNO ke chat pribadi (PC) tiap pemain...");
    for (const p of room.players) {
      p.hand = room.deck.splice(0, 7);
      await sendHandStickersToPC(sock, p);
    }

    let first = room.deck.pop();
    while (first.color === "wild") {
      room.deck.unshift(first);
      first = room.deck.pop();
    }
    room.top = first;
    room.activeColor = first.color;
    room.started = true;
    room.turn = 0;

    const firstP = room.players[0];
    await sendTableSticker(
      sock,
      jid,
      first,
      `*UNO Dimulai!* (${room.players.length} pemain)\n` +
      `Kartu awal: *${formatCardText(first)}*\n` +
      `Stiker kartu tangan sudah dikirim ke PC masing-masing.\n\n` +
      `Giliran pertama: ${tagOf(firstP)}\n` +
      `_Kirim langsung stiker kartu UNO-nya ke sini untuk membuang!_`,
      mentionsOf(firstP)
    );
    return true;
  }

  if (sub === "kartu") {
    if (!room || !room.started) return reply("Belum ada permainan UNO aktif.");
    const me = room.players.find((p) => p.num === senderNum);
    if (!me) return reply("Kamu bukan pemain di room ini.");
    await sendHandStickersToPC(sock, me);
    return reply("Stiker kartu tanganmu sudah dikirim ulang ke PC.");
  }

  if (sub === "ambil") {
    if (!room || !room.started) return reply("Belum ada permainan UNO aktif.");
    const cur = room.players[room.turn];
    if (cur.num !== senderNum) return reply(`Bukan giliranmu. Sekarang giliran ${tagOf(cur)}.`, { mentions: mentionsOf(cur) });
    if (!room.deck.length) room.deck = createDeck();
    const drawn = room.deck.pop();
    cur.hand.push(drawn);
    if (cur.jid) {
      await sock.sendMessage(cur.jid, { text: `Kartu tambahanmu: *${formatCardText(drawn)}*` }).catch(() => {});
      try { await sock.sendMessage(cur.jid, { sticker: await renderUnoCardWebp(drawn.color, drawn.value) }); } catch {}
    }
    room.turn = (room.turn + room.dir + room.players.length) % room.players.length;
    const next = room.players[room.turn];
    await reply(
      `${tagOf(cur)} mengambil 1 kartu (sisa ${cur.hand.length}).\nGiliran: ${tagOf(next)}`,
      { mentions: mentionsOf(cur, next) }
    );
    if (next.num === "BOT") setTimeout(() => botPlayTurn(sock, jid, room), 1500);
    return true;
  }

  if (sub === "stop") {
    if (!room) return reply("Tidak ada room UNO aktif.");
    unoRooms.delete(jid);
    return reply("Permainan UNO dihentikan.");
  }

  return reply(
    "*UNO (Main Pakai Stiker Kartu Asli)*\n\n" +
    "• `uno pack` — Kirim pack lengkap 54 stiker UNO ke PC\n" +
    "• `uno buat` — Buat room UNO\n" +
    "• `uno join` — Gabung ke room\n" +
    "• `uno mulai` — Mulai & bagikan stiker kartu tangan ke PC\n" +
    "• *Buang kartu:* Kirim langsung stiker kartu UNO ke chat ini\n" +
    "• `uno ambil` — Ambil 1 kartu (stiker dikirim ke PC)\n" +
    "• `uno kartu` — Kirim ulang stiker kartu tangan ke PC\n" +
    "• `uno stop` — Hentikan permainan"
  );
}

module.exports = { handleUnoCommand, handleUnoSticker, handleUnoWildColor };
