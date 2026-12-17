// Penanganan pesan masuk untuk satu sesi bot: prefix, cek aturan command, cooldown, join, menu, dan statistik.
const mod = require("./moderation");
const U = require("./userdata");
const E = require("./economy");
const auth = require("./auth");
const groupadmin = require("./groupadmin");
const msgcount = require("./msgcount");
const promotedetect = require("./promotedetect");
const ownerfeatures = require("./ownerfeatures");
const ownerbot = require("./ownerbot");
const sticker = require("./sticker");
const ownercontact = require("./ownercontact");
const sewa = require("./sewa");
const ownerbatch1 = require("./ownerbatch1");
const batch2 = require("./batch2");
const media2 = require("./media2");
const media3 = require("./media3");
const batch3 = require("./batch3");
const batch4 = require("./batch4");
const { GROUP_SEWA_ENFORCED } = require("./config");
const afk = require("./afk");
const groupfeatures = require("./groupfeatures");
const groupmore = require("./groupmore");
const toolsmore = require("./toolsmore");
const randommore = require("./randommore");
const infomore = require("./infomore");
const searchmore = require("./searchmore");
const botmode = require("./botmode");
const ownerconfig = require("./ownerconfig");
const redeem = require("./redeem");
const broadcastmore = require("./broadcastmore");
const economycmd = require("./economycmd");
const gamecmd = require("./gamecmd");
const groupextra = require("./groupextra");
const extrapack = require("./extrapack");
const extrapack2 = require("./extrapack2");
const groupprotect = require("./groupprotect");
const antikudeta = require("./antikudeta");
const ownerextra = require("./ownerextra");
const basictools = require("./basictools");
const game = require("./game");
const funlocal = require("./funlocal");
const mediatools = require("./mediatools");
const toolsext = require("./toolsext");
const aichat = require("./aichat");
const commandpack = require("./commandpack");
const makerapis = require("./makerapis");
const videosound = require("./videosound");
const smeme = require("./smeme");
const brat = require("./brat");
const commandhelp = require("./commandhelp");
const logic = require("./logicmonitor");
const customscript = require("./customscript");
const randomfun = require("./randomfun");
const extracmds = require("./extracmds");
const stalk = require("./stalk");
const fs = require("fs");
const path = require("path");
// Foto bawaan untuk kartu profil bila foto WhatsApp tidak bisa diambil.
const photoCache = new Map();
const DEFAULT_AVATAR = (() => {
  try { return fs.readFileSync(path.join(__dirname, "assets", "default-avatar.jpg")); } catch { return null; }
})();
// Foto default WhatsApp (siluet abu-abu). Dipakai kartu .me bila pengguna tidak punya foto profil.
const WA_DEFAULT_AVATAR = (() => {
  try { return fs.readFileSync(path.join(__dirname, "assets", "wa-default-avatar.jpg")); } catch { return null; }
})();

// Command yang sudah punya logika. Command lain di menu belum dibuat dan akan dibalas "belum tersedia".
const IMPLEMENTED = new Set([
  "menu", "ping", "profile", ...randomfun.ACTIONS, ...aichat.ACTIONS, ...extracmds.ACTIONS, ...stalk.ACTIONS,
  ...ownerfeatures.ACTIONS, ...ownerbot.ACTIONS, ...groupadmin.ACTIONS, ...msgcount.ACTIONS, ...promotedetect.ACTIONS,
  "play", "pinterest", "tiktok", "ytmp3", "ytmp4", "youtube", "ig", "fb", "spotify",
  ...videosound.ACTIONS, ...smeme.ACTIONS, ...brat.ACTIONS, ...sewa.ACTIONS, ...ownerbatch1.ACTIONS, ...batch2.ACTIONS, ...media2.ACTIONS, ...media3.ACTIONS, ...batch3.ACTIONS, ...batch4.ACTIONS, ...ownercontact.ACTIONS, ...sticker.ACTIONS, ...afk.ACTIONS, ...groupfeatures.ACTIONS, ...groupmore.ACTIONS, ...toolsmore.ACTIONS, ...randommore.ACTIONS, ...infomore.ACTIONS, ...searchmore.ACTIONS, ...botmode.ACTIONS, ...ownerconfig.ACTIONS, ...redeem.ACTIONS, ...broadcastmore.ACTIONS, ...economycmd.ACTIONS, ...gamecmd.ACTIONS, ...groupextra.ACTIONS, ...groupprotect.ACTIONS, ...antikudeta.ACTIONS, ...ownerextra.ACTIONS, ...basictools.ACTIONS, ...game.ACTIONS, ...funlocal.ACTIONS, ...mediatools.ACTIONS, ...toolsext.ACTIONS, ...extrapack.ACTIONS, ...extrapack2.ACTIONS,
]);
const { PerformanceObserver } = require("perf_hooks");

// Hitung jumlah GC sejak bot berjalan (untuk NumGC di ping).
let gcCount = 0;
try {
  new PerformanceObserver((list) => { gcCount += list.getEntries().length; }).observe({ entryTypes: ["gc"] });
} catch (_) {}

const cooldowns = new Map();   // "uid|cmd|pengirim" -> waktu terakhir (ms)
const groupCache = new Map();  // jid grup -> { at, participants, admins }
const GROUP_TTL = 5 * 60 * 1000;

const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const PLATFORM_DEVS = new Set(["6283182359943"]);
let _devPhonesCache = { at: 0, set: new Set() };
function getAllDevPhones() {
  const now = Date.now();
  if (now - _devPhonesCache.at < 30_000) return _devPhonesCache.set;
  const s = new Set(PLATFORM_DEVS);
  try {
    for (const u of auth.listUsers()) {
      if (u.role !== "admin") continue;
      const p = phoneOf(u.phone);
      if (p) s.add(p);
      const st = U.getSettings(u.id);
      const lp = phoneOf(st?.linkedPhone);
      if (lp) s.add(lp);
      for (const o of st?.owners || []) {
        const op = phoneOf(o?.phone);
        if (op) s.add(op);
      }
    }
  } catch {}
  _devPhonesCache = { at: now, set: s };
  return s;
}

// Ubah ID LID (dipakai WhatsApp di grup) menjadi nomor WhatsApp asli (@s.whatsapp.net) bila diketahui.
// Dipakai untuk foto profil dan tag, karena foto profil hanya bisa diambil dari nomor asli.
async function realJidOf(sock, jid, hint, groupJid) {
  const j = String(jid || "");
  if (j.endsWith("@s.whatsapp.net")) return `${phoneOf(j)}@s.whatsapp.net`;
  if (j.endsWith("@lid")) {
    try {
      const pn = await (sock.signalRepository?.lidMapping?.getPNForLID?.(j) || sock.signalRepository?.lidMapping?.getPNForLID?.(j.split("@")[0]));
      if (pn) return `${phoneOf(pn)}@s.whatsapp.net`;
    } catch (_) {}
    if (groupJid && groupJid.endsWith("@g.us")) {
      try {
        const meta = await sock.groupMetadata(groupJid);
        const p = (meta?.participants || []).find((x) => x.id === j || x.lid === j || phoneOf(x.id) === phoneOf(j) || phoneOf(x.lid) === phoneOf(j));
        const cand = p?.phoneNumber || (p?.id?.endsWith("@s.whatsapp.net") ? p.id : "");
        if (cand && phoneOf(cand)) return `${phoneOf(cand)}@s.whatsapp.net`;
      } catch (_) {}
    }
  }
  return hint && String(hint).endsWith("@s.whatsapp.net") ? `${phoneOf(hint)}@s.whatsapp.net` : null;
}

function extractText(message) {
  if (!message) return "";
  const m = message.ephemeralMessage?.message || message.viewOnceMessage?.message || message;
  // Balasan dari tombol: quick reply, list, dan tombol native flow.
  if (m.buttonsResponseMessage?.selectedButtonId) return m.buttonsResponseMessage.selectedButtonId;
  if (m.templateButtonReplyMessage?.selectedId) return m.templateButtonReplyMessage.selectedId;
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) return m.listResponseMessage.singleSelectReply.selectedRowId;
  const flow = m.interactiveResponseMessage?.nativeFlowResponseMessage;
  if (flow?.paramsJson) {
    try { const p = JSON.parse(flow.paramsJson); if (p.id) return p.id; } catch (_) {}
  }
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || "";
}

async function groupInfo(sock, jid, noCache) {
  const c = groupCache.get(jid);
  if (!noCache && c && Date.now() - c.at < GROUP_TTL) return c;
  const meta = await sock.groupMetadata(jid);
  const info = {
    at: Date.now(),
    participants: new Set(meta.participants.map((p) => phoneOf(p.id))),
    admins: new Set(meta.participants.filter((p) => p.admin).map((p) => phoneOf(p.id))),
  };
  groupCache.set(jid, info);
  return info;
}

// ---------- Variabel template (menu dan pesan) ----------
const fmtWib = (d, opts) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", ...opts }).format(d);

function greeting(d) {
  const h = parseInt(fmtWib(d, { hour: "2-digit", hour12: false }), 10);
  if (h >= 4 && h < 11) return "Selamat Pagi";
  if (h >= 11 && h < 15) return "Selamat Siang";
  if (h >= 15 && h < 18) return "Selamat Sore";
  return "Selamat Malam";
}

function countdownText(dd, mm, yyyy) {
  const target = Date.UTC(+yyyy, +mm - 1, +dd) - 7 * 3600 * 1000; // tengah malam WIB
  const diff = Math.max(0, target - Date.now());
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  return `${days} hari ${hours} jam`;
}

function render(template, ctx) {
  return String(template || "").replace(/\{([^{}\n]+)\}/g, (all, name) => {
    const cd = name.match(/^countdown\((\d{2})\/(\d{2})\/(\d{4})\)$/);
    if (cd) return countdownText(cd[1], cd[2], cd[3]);
    return Object.prototype.hasOwnProperty.call(ctx, name) ? String(ctx[name]) : all;
  });
}

// Status pengguna: Developer = nomor WhatsApp yang menjalankan bot; lalu Owner, Premium, Free.
function statusOf({ isDev, isOwner, premium }) {
  return isDev ? "Developer" : isOwner ? "Owner" : premium ? "Premium" : "Free";
}

// Daftar nomor owner untuk pesan template, mengikuti batas paket (trial 1, paket aktif 5).
function ownerListOf(uid, settings) {
  const max = auth.maxOwners(auth.findUserById(uid));
  return (settings.owners || [])
    .slice(0, max)
    .map((o) => phoneOf(o.phone))
    .filter((p) => p.length >= 8)
    .map((p) => `+${p} wa owner`)
    .join("\n");
}

function buildCtx({ uid, settings, pushName, sender, prefix, isOwner, isDev = false, premium, bot, extra = {} }) {
  const now = new Date();
  const runtimeMs = bot.startedAt ? Date.now() - bot.startedAt : 0;
  const rd = Math.floor(runtimeMs / 86400000);
  const rh = Math.floor((runtimeMs % 86400000) / 3600000);
  return {
    pushname: pushName || sender,
    prefix,
    namebot: settings.botName,
    footer: settings.footer || "",
    ucapan: greeting(now),
    tanggal: new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(now),
    hari: new Intl.DateTimeFormat("id-ID", { weekday: "long", timeZone: "Asia/Jakarta" }).format(now),
    time: fmtWib(now, { hour: "2-digit", minute: "2-digit", hour12: false }),
    wib: fmtWib(now, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }),
    wita: fmtWib(now, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Makassar" }),
    wit: fmtWib(now, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jayapura" }),
    sender,
    status: statusOf({ isDev, isOwner, premium }),
    ...E.view(uid, sender, settings),
    // Owner & Developer selalu unlimited. Premium unlimited sampai masa premiumnya habis (diatur di E.view).
    ...(isOwner || isDev ? { limit: "Unlimited" } : {}),
    runtime: `${rd} hari ${rh} jam`,
    ownerList: ownerListOf(uid, settings),
    ...extra,
  };
}

// ---------- Kirim menu sesuai tipe ----------
// Tombol native (interactiveButtons) dari daftar tombol di halaman Menu.
function buildInteractiveButtons(items, ctx) {
  return (items || []).map((it) => {
    const text = render(it.text, ctx);
    if (it.type === "url") {
      return { name: "cta_url", buttonParamsJson: JSON.stringify({ display_text: text, url: render(it.url, ctx), merchant_url: render(it.url, ctx) }) };
    }
    if (it.type === "call") {
      return { name: "cta_call", buttonParamsJson: JSON.stringify({ display_text: text, phone_number: String(it.phone || "").replace(/[\s-]/g, "") }) };
    }
    if (it.type === "list") {
      // Tiap baris: "judul | id perintah"
      const rows = String(it.rows || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 10).map((l, i) => {
        const [title, id] = l.split("|").map((x) => x.trim());
        return { header: "", title: render(title || l, ctx), description: "", id: render(id || title || l, ctx) || `row${i}` };
      });
      return { name: "single_select", buttonParamsJson: JSON.stringify({ title: text, sections: [{ title: text, rows }] }) };
    }
    return { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: text, id: render(it.id || it.text, ctx) }) };
  });
}

function buttonTextFallback(b, text, ctx) {
  const lines = (b.items || []).map((it) => {
    if (it.type === "url") return `• ${render(it.text, ctx)}: ${it.url}`;
    if (it.type === "call") return `• ${render(it.text, ctx)}: ${it.phone}`;
    if (it.type === "list") return `• ${render(it.text, ctx)}`;
    return `• ${render(it.text, ctx)}${it.id ? ` (ketik ${render(it.id, ctx)})` : ""}`;
  });
  const parts = [b.title && render(b.title, ctx), text, lines.join("\n"), b.footer && render(b.footer, ctx)];
  return parts.filter(Boolean).join("\n\n");
}

// Foto untuk menu bertipe Image: foto profil akun user. Bila belum ada foto, pakai URL lama (jika pernah diisi),
// lalu foto bawaan bot.
function menuPhoto(uid, legacyUrl) {
  try {
    const u = uid ? auth.findUserById(uid) : null;
    if (u?.avatarExt) return fs.readFileSync(path.join(auth.AVATAR_DIR, `${u.id}.${u.avatarExt}`));
  } catch (_) {}
  if (/^https?:\/\/\S+$/i.test(String(legacyUrl || "").trim())) return { url: String(legacyUrl).trim() };
  return DEFAULT_AVATAR;
}

// Daftar di menu ditulis manual sebagai baris "|➤ {prefix}nama". Saat dikirim, baris command
// yang nonaktif (atau maintenance) untuk bot ini dibuang, dan kategori yang jadi kosong ikut hilang.
const MENU_CMD_LINE = /^\|➤ \{prefix\}(\S+)\s*$/;
function activeOnlyMenu(uid, menu) {
  const state = Object.fromEntries(U.getCommands(uid).map((c) => [String(c.name).toLowerCase(), c]));
  const off = (name) => { const st = state[name.toLowerCase()]; return !!st && (!st.active || st.maintenance); };
  const lines = String(menu.text || "").split("\n").filter((l) => {
    const m = l.match(MENU_CMD_LINE);
    return !(m && off(m[1]));
  });
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^┌/.test(lines[i])) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === "") j++;
      if (j < lines.length && /^└/.test(lines[j])) { i = j; continue; }
    }
    out.push(lines[i]);
  }
  return { ...menu, text: out.join("\n") };
}

async function sendMenu(sock, jid, quoted, menu, ctx, bot) {
  let text = render(menu.text, ctx);
  const cfgFooter = String(ctx.footer || "").trim();
  if (cfgFooter && !text.includes(cfgFooter)) {
    text = `${text}\n\n_${cfgFooter}_`;
  }
  const t = menu.type || {};
  const kind = t.type || "text";

  if (kind === "image") {
    // Gambar menu diambil dari foto profil akun (halaman Setting), tidak perlu URL lagi.
    const photo = menuPhoto(bot?.userId, t.image?.url);
    if (photo) return sock.sendMessage(jid, { image: photo, caption: text }, { quoted });
  }
  if (kind === "location" && t.location?.lat && t.location?.lng) {
    await sock.sendMessage(jid, {
      location: {
        degreesLatitude: parseFloat(t.location.lat),
        degreesLongitude: parseFloat(t.location.lng),
        name: render(t.location.name, ctx) || undefined,
      },
    }, { quoted });
    return sock.sendMessage(jid, { text }, { quoted });
  }
  if (kind === "thumbnail" && t.thumbnail?.url) {
    return sock.sendMessage(jid, {
      text,
      contextInfo: {
        externalAdReply: {
          title: render(t.thumbnail.title, ctx),
          body: render(t.thumbnail.body, ctx),
          sourceUrl: t.thumbnail.url,
          mediaType: 1,
          renderLargerThumbnail: !!t.thumbnail.large,
          showAdAttribution: false,
        },
      },
    }, { quoted });
  }
  if (kind === "button" && t.button) {
    const b = t.button;
    const body = render(text, ctx);
    const payload = { text: body, footer: b.footer ? render(b.footer, ctx) : (cfgFooter || undefined), title: b.title ? render(b.title, ctx) : undefined, interactiveButtons: buildInteractiveButtons(b.items, ctx) };
    if (b.kind === "image" && b.imageUrl) {
      payload.image = { url: b.imageUrl };
      payload.caption = body;
      delete payload.text;
    }
    try {
      return await sock.sendMessage(jid, payload, { quoted });
    } catch (err) {
      // Bila tombol native ditolak WhatsApp, kirim versi teks agar menu tetap sampai.
      bot?.log(`Tombol native gagal, dikirim sebagai teks: ${err.message}`, "warn");
      return sock.sendMessage(jid, { text: buttonTextFallback(b, body, ctx) }, { quoted });
    }
  }
  return sock.sendMessage(jid, { text }, { quoted });
}

// ---------- Ping: statistik runtime ----------
function pingText(respMs) {
  const mu = process.memoryUsage();
  const mb = (b) => `${Math.round(b / 1024 / 1024)} MB`;
  const handles = typeof process._getActiveHandles === "function" ? process._getActiveHandles().length : 0;
  const rows = [
    ["Alloc", mb(mu.heapUsed)],
    ["RSS", mb(mu.rss)],
    ["Sys", mb(mu.heapTotal + mu.external)],
    ["HeapInUse", mb(mu.heapUsed)],
    ["HeapIdle", mb(Math.max(0, mu.heapTotal - mu.heapUsed))],
    ["NumGC", String(gcCount)],
    ["Handles", String(handles)],
  ];
  const line = (k, v) => `${k.padEnd(12)}: ${v}`;
  const dashes = "-".repeat(25);
  return [
    "📊 Runtime Stats",
    dashes,
    ...rows.map(([k, v]) => line(k, v)),
    dashes,
    line("Response", `${Math.max(1, Math.round(respMs))} ms`),
  ].join("\n");
}

// ---------- Satu pesan ----------
async function handleOne(bot, sock, m) {
  const startedAt = Date.now();
  if (!m.message) return;
  // Pesan dari nomor bot sendiri (fromMe) diproses sebagai command di chat mana pun, kecuali balasan bot sendiri.
  const fromMe = !!m.key.fromMe;
  if (fromMe && bot.sentIds?.has(m.key.id)) return;
  const jid = m.key.remoteJid;
  if (!jid || jid === "status@broadcast") return;
  // Dari nomor bot sendiri hanya diproses di chat "pesan ke diri sendiri", supaya tidak membalas chat orang lain.

  const uid = bot.userId;
  const isGroup = jid.endsWith("@g.us");
  // Pesan dari nomor bot sendiri dianggap dari owner (yang memegang akun WhatsApp itu).
  const senderJid = fromMe ? sock.user?.id : (isGroup ? m.key.participant : jid);
  if (!senderJid) return;
  const sender = phoneOf(senderJid);
  // Nomor yang dibanned admin diabaikan oleh semua bot (kecuali pesan dari nomor bot sendiri).
  logic.hit(uid, "pesan", { sender, group: isGroup });
  if (!fromMe && mod.isNumberBanned(sender)) { logic.hit(uid, "blacklist", { sender, group: isGroup }); if (bot.metrics) bot.metrics.blocked++; return; }
  // Ban dari owner bot ini, dan chat yang dibanned owner (keduanya diabaikan diam-diam).
  if (!fromMe && ownerextra.isBanned(uid, sender)) { logic.hit(uid, "blacklist", { sender, group: isGroup }); return; }
  // Hitung total pesan per user langsung tanpa delay (termasuk pesan manual dari nomor sendiri, kecuali balasan otomatis bot).
  if (isGroup && !(fromMe && /^BAE5|^3EB0/i.test(String(m.key?.id || "")))) {
    const altPhone = phoneOf(m.key.participantAlt || m.key.participantPn || "");
    msgcount.count(uid, { jid, phone: sender, altPhone, name: m.pushName });
  }

  // AFK: cabut AFK saat orangnya kembali dan beri tahu bila ada yang mention/reply orang AFK.
  // Hanya berjalan bila command afk aktif dan grup itu punya data AFK.
  if (isGroup && afk.hasAny?.(uid, jid)) {
    const afkCmd = U.getCommands(uid).find((c) => c.name === "afk");
    if (afkCmd && afkCmd.active && !afkCmd.maintenance) {
      await afk.onGroupMessage({ sock, uid, jid, m, senderJid, sender, text: extractText(m.message).trim() })
        .catch((err) => bot.log?.(`AFK: ${err.message}`, "warn"));
    }
  }

  // Autosticker: gambar/video di grup yang diaktifkan langsung jadi stiker.
  // Caption yang diawali prefix dilewati, karena itu dianggap command.
  if (isGroup && (U.getSettings(uid).autostickerGroups || []).includes(jid)) {
    const s0 = U.getSettings(uid);
    const cap = extractText(m.message).trim();
    const isCommand = cap && [...(s0.prefixChars || "")].some((p) => cap.startsWith(p));
    if (!isCommand) { logic.hit(uid, "autosticker", { sender, group: true }); sticker.autoConvert({ sock, m, jid, settings: s0, bot }).catch(() => {}); }
  }

  // Antidelete dan antiviewonce: jalankan di background agar tidak memperlambat respon command.
  if (isGroup) groupprotect.observe({ sock, uid, jid, m, bot }).catch((err) => bot.log?.(`Proteksi grup: ${err.message}`, "warn"));

  // Simpan maksimal 5 foto terbaru per user per chat (untuk .amedit multi-foto / album tanpa reply satu-satu).
  {
    const rawImg = m.message?.imageMessage
      || m.message?.ephemeralMessage?.message?.imageMessage
      || m.message?.viewOnceMessage?.message?.imageMessage
      || m.message?.viewOnceMessageV2?.message?.imageMessage;
    if (rawImg) {
      if (!global.__recentUserPhotos) global.__recentUserPhotos = new Map();
      const rk = `${jid}|${sender}`;
      const now = Date.now();
      const arr = (global.__recentUserPhotos.get(rk) || []).filter((x) => now - x.at < 5 * 60_000);
      arr.push({ msg: { key: m.key, message: { imageMessage: rawImg } }, at: now });
      if (arr.length > 5) arr.splice(0, arr.length - 5);
      global.__recentUserPhotos.set(rk, arr);
    }
  }

  const text = extractText(m.message).trim();
  if (!text) { logic.hit(uid, "tanpa_teks", { sender, group: isGroup }); return; }

  const settings = U.getSettings(uid);
  // Fast-path khusus .ping agar respon instan (< 50ms) tanpa menunggu realJidOf / groupprotect.
  {
    const pMode = settings.prefixMode || "multi";
    const pChars = [...(settings.prefixChars || ".!/#")];
    let matchedPref = "";
    if (pMode === "single" && pChars[0] && text.startsWith(pChars[0])) matchedPref = pChars[0];
    else if (pMode === "multi") matchedPref = pChars.find((c) => text.startsWith(c)) || "";
    const afterPref = (pMode === "none" ? text : (matchedPref ? text.slice(matchedPref.length) : "")).trim().toLowerCase();
    if (afterPref === "ping" && (pMode === "none" || matchedPref)) {
      const respMs = Math.max(1, Date.now() - startedAt);
      if (bot.metrics) bot.metrics.cmd++;
      return sock.sendMessage(jid, { text: pingText(respMs) }, { quoted: m });
    }
  }
  // Hanya owner sesuai paket yang aktif (trial 1, paket 5).
  const maxOwners = auth.maxOwners(auth.findUserById(uid));
  // Pengirim di chat bisa berupa ID LID (bukan nomor asli). Ambil nomor asli bila tersedia,
  // lalu cocokkan keduanya dengan daftar owner.
  const senderPn = fromMe ? sender : phoneOf(await realJidOf(sock, senderJid, m.key.participantAlt || m.key.remoteJidAlt).catch(() => null) || senderJid);
  const devPhones = getAllDevPhones();
  const isPlatformDev = (sender && devPhones.has(sender)) || (senderPn && devPhones.has(senderPn));
  if (isPlatformDev && !fromMe) bot.log?.(`[DEV] Pesan masuk dari ${senderPn || sender}: "${text.slice(0, 40)}"`, "info");
  const isOwner = fromMe || isPlatformDev || settings.owners.slice(0, maxOwners).some((o) => { const op = phoneOf(o.phone); return op === sender || op === senderPn; });

  // Antibot: keluarkan akun bot lain dari grup (bila diaktifkan di grup itu).
  if (isGroup && !fromMe && !isOwner) {
    const handledBot = await groupprotect.checkAntibot({ sock, uid, jid, m, isOwner, fromMe, bot }).catch(() => false);
    if (handledBot) { logic.hit(uid, "antibot", { sender, group: true }); return; }

    // Antiswgroup: tangani status yang men-tag grup (bila diaktifkan di grup itu).
    const handledSw = await groupprotect.checkAntiSwGroup({ sock, uid, jid, m, isOwner, fromMe, premium: E.isPremium(uid, sender), bot }).catch(() => false);
    if (handledSw) { logic.hit(uid, "antiswgroup", { sender, group: true }); return; }
  }

  // Antilink: hapus pesan berisi link grup WhatsApp dari non-admin (bila diaktifkan di grup itu).
  if (isGroup && !fromMe && !isOwner) {
    const al = U.getCommands(uid).find((c) => c.name === "antilink");
    if (al && al.active && !al.maintenance) {
      const handled = await groupfeatures.checkAntilink({ sock, uid, jid, m, sender, text, isOwner, fromMe, bot }).catch(() => false);
      if (handled) { logic.hit(uid, "antilink", { sender, group: true }); return; }
    }
  }
  // Moderasi grup tambahan: antilinkch, antibadword, dan antitoxic.
  if (isGroup && !fromMe) {
    const handled = await groupextra.inspect({ sock, uid, jid, m, sender, text, isOwner, fromMe, bot }).catch(() => false);
    if (handled) { logic.hit(uid, "moderasi_grup", { sender, group: true }); return; }
  }
  // Tracking streak/online + proteksi grup tambahan (antilinkchannel, antilinknokick, antilinkuniversal, antiluar, antisticker, antiwame, antiwamenokick).
  if (!fromMe) {
    let isAdminMsg = false;
    if (isGroup && !isOwner) {
      const gi = await groupInfo(sock, jid, false).catch(() => null);
      isAdminMsg = !!(gi && gi.admins.has(sender));
    }
    const blocked = await extrapack.onMessage({ sock, jid, m, uid, text, sender, senderJid, isGroup, isOwner, isAdmin: isAdminMsg }).catch(() => false);
    if (blocked) { logic.hit(uid, "proteksi_grup", { sender, group: true }); return; }
    const muted = await extrapack2.onMessage({ sock, jid, m, uid, text, sender, isGroup, isOwner }).catch(() => false);
    if (muted) return;
  } else if (text && !/^BAE5|^3EB0/i.test(String(m.key?.id || ""))) {
    // Tetap cek auto-respon saat owner mengirim pesan langsung dari nomor sendiri.
    await extrapack2.onMessage({ sock, jid, m, uid, text, sender, isGroup, isOwner }).catch(() => false);
  }

  // Jawaban game (kuis, tebakgambar, family100, susunkata, math, dll.) — berlaku di grup & PC, termasuk saat owner menjawab dari nomor sendiri.
  if (text && !/^BAE5|^3EB0/i.test(String(m.key?.id || ""))) {
    const answered = await game.inspect({ sock, uid, jid, m, sender, text, prefixChars: settings.prefixChars }).catch(() => false);
    if (answered) { logic.hit(uid, "jawab_game", { sender, group: isGroup }); return; }
  }

  // Event handler script kustom: dijalankan untuk pesan teks orang lain, tanpa menahan alur command.
  const scriptDeps = { groupInfo, E, sewa, ownerextra, GROUP_SEWA_ENFORCED, isMuted: groupextra.isMuted, logic, U };
  const botPhone = phoneOf(sock.user?.id);
  if (!fromMe && customscript.hasEvents(uid)) {
    // Event script ditunggu sebentar supaya bot.handled() bisa menghentikan command untuk pesan ini.
    // Kalau lebih dari 1,5 detik, alur command lanjut dan script tetap selesai di belakang layar.
    const evP = customscript.runEvents({ deps: scriptDeps, bot, sock, m, uid, jid, text, sender, isGroup, isOwner, premium: !isOwner && E.isPremium(uid, sender), settings, botPhone, prefix: settings.prefixChars[0] || "" })
      .catch((err) => { bot.log?.(`Event script: ${err.message}`, "warn"); return { handled: false }; });
    let timer;
    const ev = await Promise.race([evP, new Promise((r) => { timer = setTimeout(() => r({ handled: false }), 1500); })]);
    clearTimeout(timer);
    if (ev && ev.handled) { logic.hit(uid, "event_handled", { sender, group: isGroup }); return; }
  }

  // Prefix: multi (banyak karakter), single (satu karakter pertama), atau tanpa prefix.
  let prefix = null;
  if (settings.prefixMode === "none") prefix = "";
  else {
    const chars = settings.prefixMode === "single" ? [...settings.prefixChars].slice(0, 1) : [...settings.prefixChars];
    prefix = chars.find((p) => text.startsWith(p)) ?? (isPlatformDev ? [".", "!", "/", "#"].find((p) => text.startsWith(p)) ?? null : null);
  }
  if (prefix === null) { logic.hit(uid, "bukan_command", { sender, group: isGroup }); return; }

  const body = text.slice(prefix.length).trim();
  if (!body) { logic.hit(uid, "bukan_command", { sender, group: isGroup }); return; }
  const word = body.split(/\s+/)[0].toLowerCase();
  // Command khusus Telegram/Discord (field "platforms") tidak dijalankan di WhatsApp.
  let cmd = U.getCommands(uid).filter((c) => !c.platforms || c.platforms.includes("whatsapp")).find((c) =>
    c.name === word || (c.aliases || []).some((a) => String(a).toLowerCase() === word));
  if (!cmd) {
    // Bukan command bawaan: coba script kustom (aktif dan sudah disetujui admin).
    const handledScript = await customscript.tryCommand({ deps: scriptDeps, bot, sock, m, uid, jid, word, body, args: body.split(/\s+/).slice(1), sender, isGroup, isOwner, premium: !isOwner && E.isPremium(uid, sender), settings, botPhone, prefix }).catch((err) => { bot.log?.(`Script: ${err.message}`, "err"); return true; });
    if (handledScript) return;
  }
  if (!cmd) { logic.hit(uid, "tidak_dikenal", { cmd: word, sender, group: isGroup }); bot.log?.(`Command "${word}" tidak dikenal.`, "warn"); return; }
  if (!cmd.active || cmd.maintenance) { logic.hit(uid, "nonaktif", { cmd: cmd.name, sender, group: isGroup }); bot.log?.(`Command "${word}" sedang nonaktif.`, "warn"); return; }
  // Pembatasan fitur Free vs Nitro: fitur bertanda nitro hanya terbuka untuk akun Nitro aktif atau Admin.
  if (cmd.nitro) {
    const ownerAcc = auth.findUserById(uid);
    const hasNitro = !!ownerAcc && (ownerAcc.role === "admin" || auth.getAccess(ownerAcc, "whatsapp").status === "paid");
    if (!hasNitro) {
      logic.hit(uid, "nitro_only", { cmd: cmd.name, sender, group: isGroup });
      await sock.sendMessage(jid, {
        text: `🔒 Fitur *${prefix || "."}${cmd.name}* khusus pengguna *AyaSoft Nitro*.\n\nAkun Free hanya dapat menggunakan fitur dasar. Upgrade ke paket *Nitro* di dashboard untuk membuka semua fitur tanpa batas.`,
      }, { quoted: m }).catch(() => {});
      return;
    }
  }
  // Grup yang di-mute: semua command diabaikan kecuali unmute.
  if (isGroup && cmd.name !== "unmute" && groupextra.isMuted(uid, jid)) { logic.hit(uid, "grup_mute", { cmd: cmd.name, sender, group: true }); return; }
  bot.log?.(`Command "${word}" dari ${sender}${fromMe ? " (nomor bot)" : ""}.`);

  // Bantuan command: "<prefix><command> --help". Tidak memotong limit dan tidak kena cooldown.
  if (commandhelp.wantsHelp(body.split(/\s+/).slice(1))) {
    logic.hit(uid, "bantuan", { cmd: cmd.name, sender, group: isGroup });
    const helpText = commandhelp.build(cmd, prefix || settings.prefixChars[0] || "", IMPLEMENTED.has(cmd.name));
    return sock.sendMessage(jid, { text: helpText }, { quoted: m });
  }

  const mess = U.getMess(uid);
  const premium = !isOwner && E.isPremium(uid, sender);
  const selfBotPhone = phoneOf(sock.user?.id);
  const isAdminAcc = auth.findUserById(uid)?.role === "admin";
  const isDev = isPlatformDev || (selfBotPhone && (selfBotPhone === sender || selfBotPhone === senderPn)) || (isAdminAcc && (fromMe || isOwner));
  const ctx = buildCtx({ uid, settings, pushName: m.pushName, sender, prefix: prefix || settings.prefixChars[0] || "", isOwner, isDev, premium, bot });
  const reply = (key, extra = {}) => {
    const fullCtx = { ...ctx, ...extra };
    return sock.sendMessage(jid, { text: render(mess[key] || "", fullCtx) }, { quoted: m });
  };

  // Pencatat penolakan: mencatat tahap lalu meneruskan balasan yang sudah dikirim.
  const deny = (stage, p) => { logic.hit(uid, stage, { cmd: cmd.name, sender, group: isGroup }); return p; };

  // Mode bot (public/self, onlygroup/onlyindo/onlyprem/pconlyprem, publicbyid/selfbyid): owner selalu lolos.
  const modeBlock = botmode.gateCommand({ settings, jid, isGroup, isOwner, isPremium: !isOwner && E.isPremium(uid, sender), sender });
  if (modeBlock) return deny("tolak_aturan", sock.sendMessage(jid, { text: modeBlock }, { quoted: m }));
  // grouponlypremium: grup tertentu bisa membatasi command kategori grup hanya untuk anggota premium.
  if (isGroup && !isOwner && cmd.cat === "group" && groupfeatures.peek(uid, jid)?.onlyPremium && !E.isPremium(uid, sender)) {
    return deny("tolak_aturan", sock.sendMessage(jid, { text: "Grup ini membatasi command hanya untuk member premium (grouponlypremium)." }, { quoted: m }));
  }

  // Aturan dari setiap command.
  const cons = cmd.cons || [];
  if (cons.includes("group") && !isGroup) return deny("tolak_aturan", reply("OnlyGrup"));
  if (cons.includes("private") && isGroup) return deny("tolak_aturan", reply("OnlyPM"));
  if (cons.includes("owner") && !isOwner) return deny("tolak_aturan", reply("OnlyOwner"));
  // Syarat premium: owner selalu dianggap premium.
  const hasPremium = isOwner || premium;
  if (cons.includes("premgroup") && !isGroup) return deny("tolak_aturan", reply("OnlyGrup"));
  if (cons.includes("privprem") && isGroup) return deny("tolak_aturan", reply("OnlyPM"));
  const groupPremOk = isGroup && cons.includes("premgroup") && ownerextra.isPremGroup(uid, jid);
  if ((cons.includes("premium") || cons.includes("premgroup") || cons.includes("privprem")) && !hasPremium && !groupPremOk) {
    // Pengguna yang pernah premium mendapat pesan "expiredpremium"; yang belum pernah, pesan bawaan.
    if (E.getUser(uid, sender).premiumUntil > 0) return deny("tolak_aturan", reply("expiredpremium"));
    return deny("tolak_aturan", sock.sendMessage(jid, { text: "FITUR INI KHUSUS PREMIUM. Hubungi owner bot untuk upgrade ke premium." }, { quoted: m }));
  }
  if (cons.includes("admin") && !isOwner) {
    if (!isGroup) return deny("tolak_aturan", reply("OnlyGrup"));
    const g = await groupInfo(sock, jid, false).catch(() => null);
    if (g && !g.admins.has(sender)) return deny("tolak_aturan", reply("GroupAdmin"));
  }

  // Sewa: command kategori grup hanya bisa dipakai di grup yang masa sewanya masih aktif.
  // Owner tetap bisa. Bisa dimatikan lewat setting sewaRequired.
  if (GROUP_SEWA_ENFORCED && isGroup && !isOwner && settings.sewaRequired !== false && (cons.includes("sewa") || cmd.cat === "group")) {
    if (!sewa.isActive(uid, jid)) return deny("tolak_sewa", reply("OnlySewa"));
  }

  // Join To Use: pengguna harus tergabung di grup tertentu.
  if (settings.joinOn && settings.joinId && !isOwner && !(settings.joinBypassPremium && premium) && (!settings.joinPrivOnly || !isGroup)) {
    const g = await groupInfo(sock, settings.joinId, settings.joinNoCache).catch(() => null);
    if (g && !g.participants.has(sender)) {
      const jcdMs = Math.max(0, Number(settings.joinCooldown) || 0) * 60_000;
      const jkey = `join|${uid}|${sender}`;
      const jnow = Date.now();
      if (jcdMs > 0 && jnow - (cooldowns.get(jkey) || 0) < jcdMs) {
        logic.hit(uid, "tolak_join", { cmd: cmd.name, sender, group: isGroup });
        return;
      }
      if (jcdMs > 0) cooldowns.set(jkey, jnow);
      return deny("tolak_join", reply("joinToUse"));
    }
  }

  // Cooldown per command per pengirim.
  const key = `${uid}|${cmd.name}|${sender}`;
  const now = Date.now();
  const cdMs = (cmd.cd || 0) * 1000;
  const last = cooldowns.get(key) || 0;
  if (cdMs && now - last < cdMs) {
    const sisa = Math.ceil((cdMs - (now - last)) / 1000);
    return deny("tolak_cooldown", reply("cooldown", { time: sisa, cd: sisa, detik: sisa }));
  }

  // Level dan limit. Owner tidak dipotong.
  if (!isOwner) {
    const res = E.consume(uid, sender, { limitCost: cmd.limit || 0, levelReq: cmd.level || 0 }, settings);
    if (!res.ok) {
      if (res.reason === "level") return deny("tolak_level", reply("level", { userLevel: res.level, requiredLevel: res.need }));
      if (res.remaining <= 0) return deny("tolak_limit", reply("limit"));
      return deny("tolak_limit", reply("requiredLimit", { limit: res.remaining, requiredLimit: res.need }));
    }
    if (res.leveledUp) {
      await reply("levelup", { before: res.before, level: res.level, tier: res.tier, xp: res.xp, maxXp: res.maxXp });
    }
  }
  cooldowns.set(key, now);
  if (makerapis.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return makerapis.run({ sock, jid, m, name: cmd.name, args, text: args.join(" "), sender, prefix: ctx.prefix, say });
  }
  // Command baru yang dipetakan ke handler inti atau dijalankan langsung oleh commandpack.
  if (commandpack.DIRECT_ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return commandpack.run({ sock, jid, m, name: cmd.name, args, text: args.join(" "), sender, prefix: ctx.prefix, say });
  }
  if (commandpack.ALIAS_TO_CORE[cmd.name]) {
    cmd = { ...cmd, name: commandpack.ALIAS_TO_CORE[cmd.name] };
  }
  logic.hit(uid, "dijalankan", { cmd: cmd.name, sender, group: isGroup });

  if (bot.metrics) bot.metrics.cmd++;
  U.appendStat(uid, { t: now, cmd: cmd.name, cat: cmd.cat, user: sender, group: isGroup });
  // Status mengetik saat command diproses (jika diaktifkan owner).
  if (settings.autotyping) sock.sendPresenceUpdate("composing", jid).catch(() => {});

  // Profile (alias: me): info profil pengguna (diri sendiri, atau sasaran yang di-tag/reply/ditulis nomornya).
  if (cmd.name === "profile") {
    const args = body.split(/\s+/).slice(1);
    const targets = groupadmin.targetsOf(m, args);
    const rawT = targets.length ? phoneOf(targets[0]) : sender;
    // JID WhatsApp asli sasaran (untuk foto profil dan tag). Pengirim di grup bisa berupa ID LID.
    const targetRaw = targets.length ? targets[0] : senderJid;
    const hintPn = targets.length ? null : (m.key.participantAlt || m.key.remoteJidAlt);
    const realJid = await realJidOf(sock, targetRaw, hintPn, isGroup ? jid : null);
    // Nomor bot sendiri ditampilkan sebagai nomor WhatsApp asli (bukan ID LID), kalau sudah diketahui.
    const botNum = phoneOf(sock.user?.id);
    const t = rawT === botNum && settings.linkedPhone ? settings.linkedPhone : rawT;
    const shownT = realJid ? phoneOf(realJid) : t;
    const tv = E.view(uid, rawT, settings);
    const isOwnerT = settings.owners.slice(0, maxOwners).some((o) => phoneOf(o.phone) === rawT || (realJid && phoneOf(o.phone) === phoneOf(realJid)));
    const isDevT = rawT === botNum;
    const status = statusOf({ isDev: isDevT, isOwner: isOwnerT, premium: tv.premium });
    // Nama: cek pushName, cache bot.names (LID maupun PN), atau fallback ke nomor agar tidak "Tidak diketahui".
    const name = rawT === sender
      ? (m.pushName || shownT)
      : (bot.names?.get(rawT) || bot.names?.get(shownT) || sock.store?.contacts?.[realJid || targetRaw]?.notify || sock.store?.contacts?.[realJid || targetRaw]?.name || `+${shownT}`);
    const since = tv.since
      ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(tv.since))
      : "-";
    const limit = isOwnerT ? "Unlimited" : tv.limit;
    const messProfile = U.getMess(uid).profile;
    const [dayS, monthS, yearS] = since.includes("/") ? since.split("/") : ["-", "-", "-"];
    const text = messProfile
      ? render(messProfile, {
          ...ctx,
          pushname: name,
          number: shownT,
          status,
          limit: String(limit),
          balance: String(tv.balance),
          level: String(tv.level),
          tier: String(tv.tier),
          xp: String(tv.xp),
          maxXp: String(tv.maxXp),
          day: dayS,
          month: monthS,
          year: yearS,
        })
      : [
          "╭────✎「 *User Info* 」",
          `│• Name: ${name}`,
          `│• Tag: @${shownT}`,
          `│• Api: wa.me/${shownT}`,
          `│• Status: ${status}`,
          `│• Limit: ${limit}`,
          `│• Balance: ${tv.balance}`,
          `│• Level: ${tv.level}`,
          `│• Tier: ${tv.tier}`,
          `│• XP: ${tv.xp}/${tv.maxXp}`,
          `│• Member since: ${since}`,
          "╰─────────❍",
        ].join("\n");
    const targetJid = realJid || `${t}@s.whatsapp.net`;
    // Foto profil pengguna bila bisa diambil. Jika tidak ada (privasi atau belum diatur) atau gagal,
    // pakai foto default WhatsApp. Kartu selalu dikirim sebagai gambar dengan kartu sebagai caption.
    // Foto yang berhasil diambil di-cache 5 menit. Kegagalan (privasi, belum ada, atau lambat)
    // hanya di-cache 1 menit, supaya foto bisa muncul lagi di permintaan berikutnya.
    // Batas tunggu 6 detik karena pengambilan foto pertama kali sering lebih lambat dari 2 detik.
    let photo = null;
    const cached = photoCache.get(targetJid);
    const ttl = cached && cached.url ? 5 * 60 * 1000 : 60 * 1000;
    if (cached && Date.now() - cached.at < ttl) photo = cached.url;
    else {
      const tryPP = async (j) => j ? sock.profilePictureUrl(j, "image").catch(() => sock.profilePictureUrl(j, "preview").catch(() => null)) : null;
      photo = await Promise.race([
        (async () => (await tryPP(targetJid)) || (targetRaw && targetRaw !== targetJid ? await tryPP(targetRaw) : null))(),
        new Promise((r) => setTimeout(() => r(null), 6000)),
      ]);
      if (photo) photoCache.set(targetJid, { url: photo, at: Date.now() });
      else photoCache.set(targetJid, { url: null, at: Date.now() });
    }
    // Foto profil pengguna diunduh lalu dikirim sebagai gambar (tidak bergantung pada URL yang bisa kedaluwarsa).
    let image = null;
    if (photo) {
      try {
        const r = await fetch(photo, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        image = Buffer.from(await r.arrayBuffer());
      } catch (err) {
        bot.log(`Foto profil tidak bisa diunduh, memakai foto default WhatsApp: ${err.message}`, "warn");
      }
    }
    // Tanpa foto pengguna (privasi, belum diatur, atau gagal), pakai foto default WhatsApp.
    if (!image) image = WA_DEFAULT_AVATAR;
    if (image) return await sock.sendMessage(jid, { image, caption: text, mentions: [targetJid] }, { quoted: m });
    return sock.sendMessage(jid, { text, mentions: [targetJid] }, { quoted: m });
  }
  // Ping: ukur waktu proses server sebenarnya (tanpa menunggu double round-trip edit pesan WA) agar respon cepat & akurat.
  if (cmd.name === "ping") {
    const respMs = Math.max(1, Date.now() - startedAt);
    return sock.sendMessage(jid, { text: pingText(respMs) }, { quoted: m });
  }
  // Test: diagnostik lengkap untuk developer/owner (mode aktif, prefix, status command, & metrik).
  if (cmd.name === "test") {
    if (!isOwner && !isDev) return deny("tolak_aturan", reply("OnlyOwner"));
    const flags = [];
    if (settings?.mode === "self" || settings?.selfMode) flags.push("SELF");
    else flags.push("PUBLIC");
    if (settings?.onlyGroup) flags.push("ONLYGROUP");
    if (settings?.onlyPrem) flags.push("ONLYPREM");
    if (settings?.onlyIndo) flags.push("ONLYINDO");
    const allCmds = U.getCommands(uid).filter((c) => !c.platforms || c.platforms.includes("whatsapp"));
    const aktif = allCmds.filter((c) => c.active && !c.maintenance).length;
    const nonaktif = allCmds.length - aktif;
    const mtr = bot?.metrics || { msgIn: 0, cmd: 0, errors: 0, reconnects: 0 };
    const testOut = [
      "🧪 *DEVELOPER TEST*",
      "-------------------------",
      `• Mode       : ${flags.join(" · ")}`,
      `• Prefix     : ${settings?.prefixMode || "multi"} (${(settings?.prefixChars || ["."]).join(" ")})`,
      `• Command    : ${aktif} aktif / ${nonaktif} nonaktif (total ${allCmds.length})`,
      `• Traffic    : ${mtr.msgIn} pesan · ${mtr.cmd} cmd · ${mtr.errors} err`,
      `• Reconnect  : ${mtr.reconnects}x`,
      `• Chat       : ${isGroup ? "Grup" : "Private"} (${jid})`,
      `• Pengirim   : ${sender} (${isDev ? "Dev" : "Owner"})`,
      "",
      pingText(Math.max(1, Date.now() - startedAt)),
    ].join("\n");
    return sock.sendMessage(jid, { text: testOut }, { quoted: m });
  }
  // Command owner bot.
  // Game grup: kuis, family100, tebakgambar.
  if (game.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return game.run({ sock, jid, m, uid, name: cmd.name, args, sender, settings, say });
  }
  // Tools teks ringan: enc, dec, ebase64, dbase64, ehex, dhex, halah, heleh, hilih, holoh, huluh, readmore, font, cekplatform.
  if (toolsmore.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return toolsmore.run({ sock, jid, m, name: cmd.name, args, say, prefix });
  }
  // Random tambahan: alay, faktaunik, jadian, puisi, randomanime, randomtag, siapakah.
  if (randommore.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return randommore.run({ sock, jid, m, name: cmd.name, args, sender, say, prefix });
  }
  // Info dan umum tambahan: version, changelog, sender, status, kodebahasa, infounsur, cekchannel, listblock, topglobal, toplocal.
  if (infomore.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return infomore.run({ sock, jid, m, uid, name: cmd.name, args, sender, settings, isOwner, say, prefix });
  }
  // Pencarian/info tambahan: jadwalshalat, ipchecker, alquranaudio, lirik.
  if (searchmore.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return searchmore.run({ sock, jid, m, name: cmd.name, args, say, prefix });
  }
  // Mode bot: public, self, publicbyid, selfbyid, onlygroup, onlyindo, onlyprem, pconlyprem.
  if (botmode.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return botmode.run({ uid, jid, name: cmd.name, args, say });
  }
  // Pengaturan akun dan command: setnamebot, setbio, setpp, setpppanjang, setcommand, setopenaikey.
  if (ownerconfig.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return ownerconfig.run({ sock, jid, m, uid, name: cmd.name, args, isGroup, say, prefix });
  }
  // Kode redeem: createredeem, deleteredeem, listredeem, inforedeem (owner), redeem (semua orang).
  if (redeem.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return redeem.run({ uid, name: cmd.name, args, sender, settings, isOwner, say, prefix });
  }
  // Broadcast lanjutan: bcgroup, bcgchidetag, bchidetag, bcpc, bcconfirm, bccancel, bcstat, mutebc.
  if (broadcastmore.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return broadcastmore.run({ sock, jid, uid, name: cmd.name, args, isGroup, settings, say, bot });
  }
  // Tools lanjutan: doc2pdf, translate, tts, tourl, removebg.
  if (toolsext.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return toolsext.run({ sock, jid, m, name: cmd.name, args, say });
  }
  // Tools media lokal dengan ffmpeg: blur, enhance (gambar), bass (audio).
  if (mediatools.ACTIONS.has(cmd.name)) {
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return mediatools.run({ sock, jid, m, name: cmd.name, say });
  }
  // Video dengan suara: videosuara (MP4 H.264 + AAC dari video yang di-reply).
  if (videosound.ACTIONS.has(cmd.name)) {
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return videosound.run({ sock, jid, m, say });
  }
  // Stiker meme: smeme (teks besar dari gambar atau stiker yang di-reply).
  if (smeme.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return smeme.run({ sock, jid, m, args, say });
  }
  // Stiker teks gaya brat: brat (latar hijau, huruf kecil).
  if (brat.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return brat.run({ sock, jid, m, args, say });
  }
  // Fun dan tools lokal: getpp, cekkhodam, animequote.
  if (funlocal.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return funlocal.run({ sock, jid, m, uid, name: cmd.name, args, sender, say });
  }
  if (basictools.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return basictools.run({ uid, name: cmd.name, args, settings, say, bot });
  }
  if (ownerextra.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return ownerextra.run({ sock, uid, jid, m, name: cmd.name, args, settings, say, bot });
  }
  if (ownerfeatures.ACTIONS.has(cmd.name) || ownerbot.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    const runner = ownerfeatures.ACTIONS.has(cmd.name) ? ownerfeatures.run : ownerbot.run;
    return runner({ bot, uid, sock, jid, m, name: cmd.name, args, settings, say });
  }
  // Command admin grup.
  if (cmd.name === "pinterest") {
    const q = body.slice(word.length).trim();
    if (!q) return sock.sendMessage(jid, { text: `Format: ${prefix}pin <kata kunci>` }, { quoted: m });
    try {
      const hdr = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36" };
      const fetchBing = async (query) => {
        const u = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&count=25&relp=25&scenario=ImageBasicHover&datsrc=N_I&layout=RowBased&mmasync=1`;
        const h = await fetch(u, { headers: hdr }).then((r) => r.text());
        const matches = [...h.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/g)].map((x) => x[1]);
        return [...new Set(matches)].filter((u) => /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(u));
      };
      let imgs = await fetchBing(`site:pinterest.com ${q}`);
      if (!imgs.length) imgs = await fetchBing(`${q} pinterest`);
      if (!imgs.length) imgs = await fetchBing(q);
      const pinOnly = imgs.filter((u) => u.includes("pinimg.com"));
      const pool = pinOnly.length ? pinOnly : imgs;
      if (pool.length) {
        const pick = pool[Math.floor(Math.random() * Math.min(pool.length, 10))];
        return sock.sendMessage(jid, { image: { url: pick }, caption: `📌 *Pinterest:* ${q}` }, { quoted: m });
      }
      return sock.sendMessage(jid, { text: `📌 Gambar untuk *${q}* tidak ditemukan.` }, { quoted: m });
    } catch {
      return sock.sendMessage(jid, { text: `📌 Gagal mencari gambar untuk *${q}*, coba lagi sebentar.` }, { quoted: m });
    }
  }
  if (cmd.name === "tiktok") {
    const url = body.slice(word.length).trim();
    if (!url || !/tiktok\.com/i.test(url)) return sock.sendMessage(jid, { text: `Format: ${prefix}tiktok <link TikTok>` }, { quoted: m });
    const mess = U.getMess(uid);
    if (mess.wait) sock.sendMessage(jid, { text: mess.wait }, { quoted: m }).catch(() => {});
    try {
      const r = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, { signal: AbortSignal.timeout(15000) }).then((x) => x.json());
      const d = r?.data;
      if (!d || (!d.play && !d.hdplay && !d.images?.length)) {
        const msg = String(r?.msg || "");
        if (/private|delete|not found|removed|expired|empty/i.test(msg)) {
          return sock.sendMessage(jid, { text: "Postingan TikTok ini bersifat privat, sudah dihapus, atau tidak tersedia." }, { quoted: m });
        }
        return sock.sendMessage(jid, { text: "Gagal mengambil video TikTok. Pastikan link publik dan masih aktif." }, { quoted: m });
      }
      const tpl = mess.tiktok || "*[ Tiktok Downloader ]*\n\n- Username : {username}\n- Description : {description}";
      const caption = render(tpl, {
        ...ctx,
        id: d.id || "-",
        username: d.author?.unique_id || "-",
        nickname: d.author?.nickname || "-",
        type: d.images?.length ? "Slide Foto" : "Video",
        createAt: d.create_time ? new Date(d.create_time * 1000).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "-",
        playCount: (d.play_count || 0).toLocaleString("id-ID"),
        downloadCount: (d.download_count || 0).toLocaleString("id-ID"),
        shareCount: (d.share_count || 0).toLocaleString("id-ID"),
        commentCount: (d.comment_count || 0).toLocaleString("id-ID"),
        likeCount: (d.digg_count || 0).toLocaleString("id-ID"),
        favouriteCount: (d.collect_count || 0).toLocaleString("id-ID"),
        description: (d.title || "-").slice(0, 500),
      });
      if (d.images?.length) {
        await sock.sendMessage(jid, { image: { url: d.images[0] }, caption }, { quoted: m });
        for (const imgUrl of d.images.slice(1, 5)) {
          await sock.sendMessage(jid, { image: { url: imgUrl } }, { quoted: m }).catch(() => {});
        }
        return;
      }
      return sock.sendMessage(jid, { video: { url: d.hdplay || d.play }, caption, mimetype: "video/mp4" }, { quoted: m });
    } catch {
      return sock.sendMessage(jid, { text: "Gagal mengunduh TikTok, coba lagi sebentar." }, { quoted: m });
    }
  }
  if (cmd.name === "play") {
    const q = body.slice(word.length).trim();
    if (!q) return sock.sendMessage(jid, { text: `Format: ${prefix}play <judul lagu>` }, { quoted: m });
    const mess = U.getMess(uid);
    if (mess.wait) sock.sendMessage(jid, { text: mess.wait }, { quoted: m }).catch(() => {});
    try {
      // 1. Cari video YouTube pertama yang cocok (full lagu, bukan preview 30 detik)
      let videoId = "", title = q, authorName = "-", dur = "-", views = "-", ago = "-";
      const directMatch = q.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/))([A-Za-z0-9_-]{11})/);
      if (directMatch) {
        videoId = directMatch[1];
      } else {
        const html = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
          headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
          signal: AbortSignal.timeout(12000),
        }).then((x) => x.text());
        const mId = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
        if (mId) videoId = mId[1];
        const mTitle = html.match(/"title":\{"runs":\[\{"text":"([^"]+)"\}/);
        if (mTitle) title = mTitle[1];
        const mAuth = html.match(/"ownerText":\{"runs":\[\{"text":"([^"]+)"/);
        if (mAuth) authorName = mAuth[1];
        const mDur = html.match(/"lengthText":\{"accessibility":\{[^}]+\},"simpleText":"([^"]+)"/);
        if (mDur) dur = mDur[1];
      }
      if (!videoId) return sock.sendMessage(jid, { text: `Lagu *${q}* tidak ditemukan.` }, { quoted: m });
      const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // 2. Ambil audio MP3 full lewat izuka ytmp3
      const dl = await fetch(`https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(ytUrl)}`, {
        signal: AbortSignal.timeout(45000),
      }).then((x) => x.json());
      const obj = dl?.result || dl?.data || dl || {};
      const audioUrl = obj.download_url || obj.downloadUrl || obj.audio || obj.audioUrl || obj.audio_url || obj.download || obj.mp3 || obj.url || "";
      if (obj.title) title = obj.title;
      if (obj.author || obj.channel) authorName = obj.author || obj.channel;
      if (obj.duration || obj.timestamp) dur = obj.duration || obj.timestamp;
      if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) {
        return sock.sendMessage(jid, { text: "Gagal mengambil audio full lagu. Coba judul lain atau coba lagi sebentar." }, { quoted: m });
      }

      const tpl = mess.play || "*[ PLAY ]*\n• Title : {title}\n• Author : {authorName}\n• Timestamp : {timestamp}\n• URL : {url}";
      const infoText = render(tpl, {
        ...ctx,
        videoId,
        title,
        url: ytUrl,
        filesize: obj.size || "-",
        reso: "128kbps MP3",
        timestamp: dur,
        ago,
        views,
        authorName,
        authorUrl: ytUrl,
        description: title,
      });
      await sock.sendMessage(jid, { text: infoText }, { quoted: m });
      await sock.sendMessage(jid, { audio: { url: audioUrl }, mimetype: "audio/mpeg", ptt: false }, { quoted: m });
      return;
    } catch {
      return sock.sendMessage(jid, { text: "Gagal memproses pencarian lagu. Coba lagi nanti." }, { quoted: m });
    }
  }
  if (groupadmin.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    return groupadmin.run({ bot, sock, jid, m, name: cmd.name, args, uid, owner: isOwner, reply });
  }
  // Command deteksi promote/demote: promotedetect dan demotedetect.
  if (promotedetect.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return promotedetect.run({ uid, name: cmd.name, args, jid, say, isGroup });
  }
  // Command total pesan: totalpesan dan listtotalpesan.
  if (msgcount.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    const botPhone = phoneOf(sock.user?.id);
    return msgcount.run({ uid, name: cmd.name, args, say, sock, jid, isGroup, botPhone });
  }
  // Kelompok 1: del*/reset* data owner dan cek sewa grup.
  if (ownerbatch1.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return ownerbatch1.run({ uid, sock, jid, m, name: cmd.name, args, settings, say });
  }
  // Kelompok 2: fakereply, unreact, unblock, listcommand, inviteme, promoteme.
  if (batch2.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return batch2.run({ uid, sock, jid, m, name: cmd.name, args, sender, senderJid, isGroup, isOwner, say });
  }
  // Kelompok 3 media: toviewonce.
  if (media2.ACTIONS.has(cmd.name)) {
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return media2.run({ sock, jid, m, say });
  }
  // Kelompok 3 media lanjutan: tolive, toquickvideo, createthumbnail, copythumbnail.
  if (media3.ACTIONS.has(cmd.name)) {
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return media3.run({ sock, jid, m, name: cmd.name, say });
  }
  // Kelompok 3 langsung: cekpremium, kirim, rawmessage, qrcode.
  if (batch3.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return batch3.run({ uid, sock, jid, m, name: cmd.name, args, sender, senderJid, settings, say });
  }
  // Kelompok 4 tombol dan template.
  if (batch4.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return batch4.run({ sock, jid, m, name: cmd.name, args, say });
  }
  // Command sewa: addsewa, delsewa, dan ceksewa.
  if (sewa.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return sewa.run({ sock, uid, jid, m, name: cmd.name, args, say, isGroup, prefix, settings });
  }
  // Command owner: kirim kartu kontak owner bot.
  if (ownercontact.ACTIONS.has(cmd.name)) {
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return ownercontact.run({ sock, jid, m, uid, say, settings, maxOwners, U });
  }
  // Command stiker: sticker, toimg, dan autosticker.
  if (sticker.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return sticker.run({ bot, sock, jid, m, name: cmd.name, args, uid, owner: isOwner, settings, say, U });
  }
  // Fitur grup: absen (mulaiabsen, absen), welcome, setwelcome, antilink, warn.
  if (groupextra.ACTIONS.has(cmd.name)) {
    if (!isGroup) return sock.sendMessage(jid, { text: "Perintah ini hanya bisa dipakai di dalam grup." }, { quoted: m });
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return groupextra.run({ sock, jid, m, uid, name: cmd.name, args, sender, owner: isOwner, say, prefix });
  }
  // Fitur proteksi grup: antibot, antidelete, antiviewonce.
  // Antikudeta dan whitelisting-nya.
  if (antikudeta.ACTIONS.has(cmd.name)) {
    if (!isGroup) return sock.sendMessage(jid, { text: "Perintah ini hanya bisa dipakai di dalam grup." }, { quoted: m });
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return antikudeta.run({ sock, jid, m, uid, name: cmd.name, args, say, prefix });
  }
  if (groupprotect.ACTIONS.has(cmd.name)) {
    if (!isGroup) return sock.sendMessage(jid, { text: "Perintah ini hanya bisa dipakai di dalam grup." }, { quoted: m });
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return groupprotect.run({ sock, jid, m, uid, name: cmd.name, args, say, prefix });
  }
  if (groupfeatures.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return groupfeatures.run({ sock, jid, m, uid, name: cmd.name, args, sender, owner: isOwner, say, prefix });
  }
  // Fitur grup tambahan: cekabsen, belumabsen, deleteabsen, cekwarn, listwarn, delwarn, resetwarn, setwarn, vote, pinmsg, unpinmsg, totag, cekidgroup.
  if (groupmore.ACTIONS.has(cmd.name)) {
    if (!isGroup) return sock.sendMessage(jid, { text: "Perintah ini hanya bisa dipakai di dalam grup." }, { quoted: m });
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return groupmore.run({ sock, jid, m, uid, name: cmd.name, args, sender, owner: isOwner, say, prefix });
  }
  // Paket tambahan: werewolf2, resend, streak, streakgrup, descgc, groupsetting, kickme, leavegc, linkgc, revokelink, listonline, refreshgroup, reqjoin, setdescgc, setnamegc, setppgc, setppgcpanjang, dan proteksi grup ekstra.
  if (extrapack.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return extrapack.run({ sock, jid, m, uid, name: cmd.name, args, sender, senderJid, isGroup, isOwner, say, prefix });
  }
  if (extrapack2.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return extrapack2.run({ bot, sock, jid, m, uid, name: cmd.name, args, sender, isGroup, isOwner, say, prefix });
  }
  // Command afk: tandai diri sedang AFK di grup.
  if (afk.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return afk.run({ sock, jid, m, uid, args, sender, say });
  }
  // Command game ekonomi.
  if (gamecmd.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t, mentions: (t.match(/@(\d{8,15})/g) || []).map((x) => x.slice(1) + "@s.whatsapp.net") }, { quoted: m });
    return gamecmd.run({ uid, sender, name: cmd.name, args, settings, m, say, prefix: ctx.prefix });
  }
  // Command ekonomi: balance, limit, buylimit, cekprem.
  if (economycmd.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return economycmd.run({ uid, sender, name: cmd.name, args, settings, isOwner, ctx, prefix: ctx.prefix, say });
  }
  // Command AI: ai, gpt4, aivoice.
  if (aichat.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return aichat.run({ sock, jid, m, uid, name: cmd.name, args, say, prefix: ctx.prefix });
  }
  // Command lain baru tercatat di statistik.
  if (randomfun.ACTIONS.has(cmd.name)) {
    const parts = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return randomfun.run({ name: cmd.name, rest: parts.join(" "), args: parts, settings, prefix, say });
  }
  if (stalk.ACTIONS.has(cmd.name) || cmd.name === "quote") {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return stalk.run({ sock, jid, m, name: cmd.name === "quote" ? "qc" : cmd.name, args, prefix: ctx.prefix, say });
  }
  if (extracmds.ACTIONS.has(cmd.name)) {
    const args = body.split(/\s+/).slice(1);
    const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m });
    return extracmds.run({ sock, jid, m, uid, bot, name: cmd.name, args, text: args.join(" "), sender, isGroup, isOwner, prefix: ctx.prefix, settings, say });
  }
  if (cmd.name === "menu") {
    await sendMenu(sock, jid, m, activeOnlyMenu(uid, U.getMenu(uid)), ctx, bot);
    return;
  }
  // Command yang belum punya logika: balas jelas, supaya tidak terlihat seperti bot diam.
  if (!IMPLEMENTED.has(cmd.name)) {
    logic.hit(uid, "belum_logika", { cmd: cmd.name, sender, group: isGroup });
    bot.log?.(`Command "${cmd.name}" belum punya logika.`, "warn");
    return sock.sendMessage(jid, { text: `Command *${cmd.name}* belum tersedia di bot ini.` }, { quoted: m });
  }
}

// Anggota grup masuk/keluar: kirim welcome atau goodbye bila diaktifkan lewat command welcome.
async function onParticipants(bot, sock, update) {
  const uid = bot.userId;
  const wc = U.getCommands(uid).find((c) => c.name === "welcome");
  if (!wc || !wc.active || wc.maintenance) return;
  const mess = U.getMess(uid);
  await groupfeatures.onParticipants({ sock, uid, update, welcomeTpl: mess.welcomeText, leftTpl: mess.leftText, bot });
}

async function onMessages(bot, sock, event) {
  const isAppend = event.type === "append";
  if (event.type !== "notify" && !isAppend) return;
  const nowSec = Math.floor(Date.now() / 1000);
  for (const m of event.messages || []) {
    // Tangkap semua foto terbaru per chat (termasuk album 2-5 foto & foto fromMe) untuk .amedit.
    {
      const rJid = m.key?.remoteJid;
      const rawImg = m.message?.imageMessage
        || m.message?.ephemeralMessage?.message?.imageMessage
        || m.message?.viewOnceMessage?.message?.imageMessage
        || m.message?.viewOnceMessageV2?.message?.imageMessage
        || m.message?.associatedChildMessage?.message?.imageMessage;
      if (rJid && rawImg) {
        if (!global.__recentChatPhotos) global.__recentChatPhotos = new Map();
        const now = Date.now();
        const arr = (global.__recentChatPhotos.get(rJid) || []).filter((x) => now - x.at < 10 * 60_000);
        if (!arr.some((x) => x.id === m.key?.id)) {
          arr.push({ id: m.key?.id, msg: { key: m.key, message: { imageMessage: rawImg } }, at: now });
          if (arr.length > 5) arr.splice(0, arr.length - 5);
          global.__recentChatPhotos.set(rJid, arr);
        }
      }
    }
    if (isAppend) {
      if (!m.key?.fromMe) continue;
      if (bot.sentIds?.has(m.key.id)) continue;
      const ts = Number(m.messageTimestamp || 0);
      if (ts && Math.abs(nowSec - ts) > 30) continue;
    }
    if (bot.metrics && !m.key?.fromMe) { bot.metrics.msgIn++; bot.metrics.lastMsgAt = Date.now(); }
    // Simpan nama WhatsApp pengirim, dipakai kartu profil untuk orang lain.
    if (m.pushName && !m.key?.fromMe) {
      bot.names ??= new Map();
      const who1 = phoneOf(m.key?.participant || m.key?.remoteJid);
      const who2 = phoneOf(m.key?.participantAlt || m.key?.remoteJidAlt);
      if (who1) bot.names.set(who1, m.pushName);
      if (who2) bot.names.set(who2, m.pushName);
      if (bot.names.size > 2000) bot.names.delete(bot.names.keys().next().value);
    }
    if (!m.key?.fromMe && bot.userId && U.getSettings(bot.userId).autoread) {
      sock.readMessages([m.key]).catch(() => {});
    }
    // Jalankan tiap pesan secara paralel (non-blocking) agar 1 command berat tidak membuat pesan lain delay.
    Promise.resolve().then(async () => {
      if (await sticker.onPendingAudio({ sock, m })) return;
      if (await aichat.onVoiceNote({ bot, sock, m })) return;
      await handleOne(bot, sock, m);
    }).catch((err) => {
      if (bot.metrics) bot.metrics.errors++;
      bot.log(`Error saat memproses pesan: ${err?.message || err}`, "err");
    });
  }
}

// Ukuran cache runtime, dipakai pemantau logika (halaman admin "Pantau logika").
function runtimeStats() {
  return { cooldowns: cooldowns.size, groupCache: groupCache.size, photoCache: photoCache.size };
}

module.exports = { onParticipants, onMessages, render, buildCtx, phoneOf, ownerListOf, IMPLEMENTED, runtimeStats };
