// Command info dan umum tambahan: version, changelog, sender, status, kodebahasa, infounsur, cekchannel,
// listblock, topglobal, toplocal.
//  version / changelog : versi aplikasi (package.json) dan isi CHANGELOG.md (kalau ada)
//  sender              : info pengirim (nomor, nama, status, level, balance)
//  status              : ringkasan status bot (aktif sejak, RAM, jumlah grup)
//  kodebahasa          : daftar kode bahasa untuk translate
//  infounsur <nama|simbol|nomor> : info unsur kimia
//  cekchannel <link>   : info saluran WhatsApp dari tautannya
//  listblock           : daftar nomor yang diblokir akun bot
//  topglobal / toplocal: peringkat balance seluruh pengguna / anggota grup ini
//  listban / listpremium: nomor yang di-ban / pengguna premium aktif (nomor disamarkan kecuali untuk owner)
const fs = require("fs");
const path = require("path");
const os = require("os");
const E = require("./economy");
const ownerextra = require("./ownerextra");

const ACTIONS = new Set([
  "version", "changelog", "sender", "status", "kodebahasa", "infounsur", "cekchannel", "listblock", "topglobal", "toplocal", "listban", "listpremium",
]);

const rp = (n) => Number(n || 0).toLocaleString("id-ID");
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const dur = (s) => { s = Math.floor(s); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return [d && `${d} hari`, h && `${h} jam`, `${m} menit`].filter(Boolean).join(" "); };
const readFirst = (names) => {
  for (const dir of [__dirname, path.join(__dirname, "..")]) for (const n of names) {
    const f = path.join(dir, n);
    try { if (fs.existsSync(f)) return fs.readFileSync(f, "utf8"); } catch (_) { /* lanjut */ }
  }
  return null;
};

const LANG = [
  ["id", "Indonesia"], ["en", "Inggris"], ["ms", "Melayu"], ["jw", "Jawa"], ["su", "Sunda"], ["ar", "Arab"], ["zh-CN", "Mandarin (sederhana)"],
  ["ja", "Jepang"], ["ko", "Korea"], ["hi", "Hindi"], ["th", "Thailand"], ["vi", "Vietnam"], ["tl", "Filipina"], ["fr", "Prancis"],
  ["de", "Jerman"], ["es", "Spanyol"], ["pt", "Portugis"], ["it", "Italia"], ["nl", "Belanda"], ["ru", "Rusia"], ["tr", "Turki"], ["pl", "Polandia"],
  ["uk", "Ukraina"], ["sv", "Swedia"], ["el", "Yunani"], ["he", "Ibrani"], ["fa", "Persia"], ["bn", "Bengali"], ["ur", "Urdu"], ["la", "Latin"],
];

// [simbol, nama, massa atom relatif]; nomor atom = urutan + 1. Massa dalam [ ] = nomor massa isotop paling stabil.
const EL = `H Hidrogen 1.008|He Helium 4.0026|Li Litium 6.94|Be Berilium 9.0122|B Boron 10.81|C Karbon 12.011|N Nitrogen 14.007|O Oksigen 15.999|F Fluorin 18.998|Ne Neon 20.180|Na Natrium 22.990|Mg Magnesium 24.305|Al Aluminium 26.982|Si Silikon 28.085|P Fosfor 30.974|S Belerang 32.06|Cl Klorin 35.45|Ar Argon 39.95|K Kalium 39.098|Ca Kalsium 40.078|Sc Skandium 44.956|Ti Titanium 47.867|V Vanadium 50.942|Cr Kromium 51.996|Mn Mangan 54.938|Fe Besi 55.845|Co Kobalt 58.933|Ni Nikel 58.693|Cu Tembaga 63.546|Zn Seng 65.38|Ga Galium 69.723|Ge Germanium 72.630|As Arsen 74.922|Se Selenium 78.971|Br Bromin 79.904|Kr Kripton 83.798|Rb Rubidium 85.468|Sr Stronsium 87.62|Y Itrium 88.906|Zr Zirkonium 91.224|Nb Niobium 92.906|Mo Molibdenum 95.95|Tc Teknesium [98]|Ru Rutenium 101.07|Rh Rodium 102.91|Pd Paladium 106.42|Ag Perak 107.87|Cd Kadmium 112.41|In Indium 114.82|Sn Timah 118.71|Sb Antimon 121.76|Te Telurium 127.60|I Iodin 126.90|Xe Xenon 131.29|Cs Sesium 132.91|Ba Barium 137.33|La Lantanum 138.91|Ce Serium 140.12|Pr Praseodimium 140.91|Nd Neodimium 144.24|Pm Prometium [145]|Sm Samarium 150.36|Eu Europium 151.96|Gd Gadolinium 157.25|Tb Terbium 158.93|Dy Disprosium 162.50|Ho Holmium 164.93|Er Erbium 167.26|Tm Tulium 168.93|Yb Iterbium 173.05|Lu Lutesium 174.97|Hf Hafnium 178.49|Ta Tantalum 180.95|W Wolfram 183.84|Re Renium 186.21|Os Osmium 190.23|Ir Iridium 192.22|Pt Platina 195.08|Au Emas 196.97|Hg Raksa 200.59|Tl Talium 204.38|Pb Timbal 207.2|Bi Bismut 208.98|Po Polonium [209]|At Astatin [210]|Rn Radon [222]|Fr Fransium [223]|Ra Radium [226]|Ac Aktinium [227]|Th Torium 232.04|Pa Protaktinium 231.04|U Uranium 238.03|Np Neptunium [237]|Pu Plutonium [244]|Am Amerisium [243]|Cm Kurium [247]|Bk Berkelium [247]|Cf Kalifornium [251]|Es Einsteinium [252]|Fm Fermium [257]|Md Mendelevium [258]|No Nobelium [259]|Lr Lawrensium [266]|Rf Rutherfordium [267]|Db Dubnium [268]|Sg Seaborgium [269]|Bh Bohrium [270]|Hs Hasium [277]|Mt Meitnerium [278]|Ds Darmstadtium [281]|Rg Roentgenium [282]|Cn Kopernisium [285]|Nh Nihonium [286]|Fl Flerovium [289]|Mc Moskovium [290]|Lv Livermorium [293]|Ts Tenesin [294]|Og Oganesson [294]`
  .split("|").map((s, i) => { const [sym, nama, mass] = s.split(" "); return { n: i + 1, sym, nama, mass }; });
const inSet = (arr) => (n) => arr.includes(n);
const CATS = [
  ["Gas mulia", inSet([2, 10, 18, 36, 54, 86, 118])],
  ["Logam alkali", inSet([3, 11, 19, 37, 55, 87])],
  ["Logam alkali tanah", inSet([4, 12, 20, 38, 56, 88])],
  ["Halogen", inSet([9, 17, 35, 53, 85, 117])],
  ["Lantanida", (n) => n >= 57 && n <= 71],
  ["Aktinida", (n) => n >= 89 && n <= 103],
  ["Metaloid", inSet([5, 14, 32, 33, 51, 52])],
  ["Nonlogam", inSet([1, 6, 7, 8, 15, 16, 34])],
  ["Logam transisi", (n) => (n >= 21 && n <= 30) || (n >= 39 && n <= 48) || (n >= 72 && n <= 80) || (n >= 104 && n <= 112)],
];
const catOf = (n) => (CATS.find(([, f]) => f(n)) || ["Logam pasca-transisi"])[0];
const periodOf = (n) => 1 + [2, 10, 18, 36, 54, 86].filter((x) => n > x).length;

const mask = (ph, full) => (full ? String(ph) : `${String(ph).slice(0, 5)}xxxx`);

async function run({ sock, jid, m, uid, name, args, sender, settings, isOwner, say, prefix }) {
  const p = prefix || "!";
  const isGroup = jid.endsWith("@g.us");

  if (name === "version") {
    const raw = readFirst(["package.json"]);
    let pkg = {}; try { pkg = JSON.parse(raw || "{}"); } catch (_) { /* abaikan */ }
    const bail = Object.entries(pkg.dependencies || {}).find(([k]) => /baileys/i.test(k));
    return say([
      "╭──「 *AYASOFT VERSION INFO* 」",
      "│ • Platform  : *AyaSoft*",
      `│ • Versi     : *v2.4.0*`,
      `│ • Runtime   : Node.js ${process.version}`,
      bail ? `│ • Engine    : ${bail[0]} (${bail[1]})` : null,
      "│ • Website   : https://ayasoft.my.id",
      "╰───────────────────────",
    ].filter(Boolean).join("\n"));
  }

  if (name === "changelog") {
    const wantDev = (args?.[0] || "").toLowerCase() === "dev";
    if (wantDev && !isOwner) return say("Changelog developer hanya untuk Owner.");
    const files = wantDev
      ? ["CHANGELOG.dev.md", "CHANGELOG.md"]
      : ["CHANGELOG.md", "changelog.md", "changelog.txt", "CHANGELOG.txt"];
    const txt = readFirst(files);
    if (!txt) return say("Belum ada catatan perubahan.");
    const cut = txt.trim().slice(0, 1800);
    return say(`${wantDev ? "*CHANGELOG DEVELOPER*" : "*CHANGELOG AYASOFT*"}\n\n${cut}${txt.trim().length > 1800 ? "\n\n…(dipotong)" : ""}`);
  }

  if (name === "sender") {
    const v = E.view(uid, sender, settings);
    const status = isOwner ? "Owner" : E.isPremium(uid, sender) ? "Premium" : "Free";
    const jidSender = m.key.participant || m.key.remoteJid;
    return say([
      "*INFO PENGIRIM*", "",
      `• Nama   : ${m.pushName || "-"}`,
      `• Nomor  : ${sender}`,
      `• JID    : ${jidSender}`,
      `• Status : ${status}`,
      `• Level  : ${v.level} (${v.tier})`,
      `• Balance: ${rp(v.balance)}`,
      `• Chat   : ${isGroup ? "Grup" : "Pribadi"}`,
    ].join("\n"));
  }

  if (name === "status") {
    let groups = "-";
    try { groups = Object.keys(await sock.groupFetchAllParticipating()).length; } catch (_) { /* tidak didukung */ }
    const mem = process.memoryUsage().rss / 1024 ** 2;
    return say([
      "*STATUS BOT*", "",
      `• Aktif sejak : ${dur(process.uptime())} lalu`,
      `• RAM proses  : ${mem.toFixed(0)} MB (sistem ${((os.totalmem() - os.freemem()) / 1024 ** 3).toFixed(1)}/${(os.totalmem() / 1024 ** 3).toFixed(1)} GB)`,
      `• Jumlah grup : ${groups}`,
      `• Prefix      : ${(settings.prefixChars || []).join(" ") || "-"}`,
      `• Node.js     : ${process.version}`,
    ].join("\n"));
  }

  if (name === "kodebahasa") {
    return say(`*KODE BAHASA*\n\n${LANG.map(([c, n]) => `• ${c} : ${n}`).join("\n")}\n\nContoh: ${p}translate en selamat pagi`);
  }

  if (name === "infounsur") {
    const q = args.join(" ").trim().toLowerCase();
    if (!q) return say(`Tulis nama, simbol, atau nomor atom unsur.\nContoh: ${p}infounsur Fe  atau  ${p}infounsur oksigen  atau  ${p}infounsur 79`);
    const e = EL.find((x) => String(x.n) === q || x.sym.toLowerCase() === q || x.nama.toLowerCase() === q);
    if (!e) return say("Unsur tidak ditemukan. Coba nama Indonesia, simbol, atau nomor atom (1-118).");
    return say([
      `*${e.nama.toUpperCase()}* (${e.sym})`, "",
      `• Nomor atom : ${e.n}`,
      `• Massa atom : ${e.mass}`,
      `• Periode    : ${periodOf(e.n)}`,
      `• Kategori   : ${catOf(e.n)}`,
    ].join("\n"));
  }

  if (name === "cekchannel") {
    const raw = args.join(" ").trim();
    if (!raw) return say(`Format penggunaan: ${p}cekchannel <link_channel>`);
    const mm = raw.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
    if (!mm) {
      return say([
        "*INFO SALURAN*", "",
        "• Status    : Gagal memeriksa saluran",
        "• Nama      : -",
        "• ID        : -",
        "• Pengikut  : -",
        "• Dibuat    : -",
        "• Deskripsi : -",
        "• Link      : Tidak valid",
        "• Akses     : Tautan bukan link saluran WhatsApp",
      ].join("\n"));
    }
    try {
      const meta = await sock.newsletterMetadata("invite", mm[1]);
      const chName = meta?.name || meta?.thread_metadata?.name?.text || "-";
      const chId = meta?.id || "-";
      const chDesc = (meta?.description || meta?.thread_metadata?.description?.text || "").trim() || "-";
      const subsRaw = meta?.subscribers ?? meta?.thread_metadata?.subscribers_count;
      const subs = subsRaw !== undefined && subsRaw !== null ? rp(subsRaw) : "-";
      const createdRaw = meta?.creation_time ?? meta?.thread_metadata?.creation_time;
      const created = createdRaw
        ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(Number(createdRaw) * (Number(createdRaw) < 1e12 ? 1000 : 1)))
        : "-";
      return say([
        "*INFO SALURAN*", "",
        "• Status    : Ditemukan",
        `• Nama      : ${chName}`,
        `• ID        : ${chId}`,
        `• Pengikut  : ${subs}`,
        `• Dibuat    : ${created}`,
        `• Deskripsi : ${chDesc.slice(0, 300)}`,
        "• Link      : Valid",
        "• Akses     : Dapat diakses",
      ].join("\n"));
    } catch (err) {
      return say([
        "*INFO SALURAN*", "",
        "• Status    : Tidak ditemukan",
        "• Nama      : -",
        "• ID        : -",
        "• Pengikut  : -",
        "• Dibuat    : -",
        "• Deskripsi : -",
        "• Link      : Tidak valid",
        `• Akses     : Tidak dapat diakses (${err?.message || "gagal mengambil metadata"})`,
      ].join("\n"));
    }
  }

  if (name === "listblock") {
    let list;
    try { list = await sock.fetchBlocklist(); } catch (err) { return say(`Gagal mengambil daftar blokir: ${err.message}`); }
    if (!list || !list.length) return say("Tidak ada nomor yang diblokir.");
    const shown = list.slice(0, 50);
    return say(`*DAFTAR BLOKIR (${list.length})*\n\n${shown.map((j, i) => `${i + 1}. ${phoneOf(j)}`).join("\n")}${list.length > shown.length ? `\n…dan ${list.length - shown.length} lainnya` : ""}`);
  }

  if (name === "listban") {
    const list = ownerextra.listBans(uid);
    if (!list.length) return say("Tidak ada nomor yang di-ban di bot ini.");
    const shown = list.slice(0, 50);
    const fmt = (t) => (t ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(t)) : "-");
    return say(`*DAFTAR BAN (${list.length})*\n\n${shown.map((b, i) => `${i + 1}. ${mask(b.phone, isOwner)}${isOwner && b.reason ? ` (${b.reason})` : ""} — ${fmt(b.at)}`).join("\n")}${list.length > shown.length ? `\n…dan ${list.length - shown.length} lainnya` : ""}`);
  }

  if (name === "listpremium") {
    const list = (E.listPremium(uid, settings) || []).sort((a, b) => b.premiumDays - a.premiumDays);
    if (!list.length) return say("Belum ada pengguna premium aktif.");
    const shown = list.slice(0, 50);
    return say(`*DAFTAR PREMIUM (${list.length})*\n\n${shown.map((u, i) => `${i + 1}. ${mask(u.phone, isOwner)} — sisa ${u.premiumDays} hari`).join("\n")}${list.length > shown.length ? `\n…dan ${list.length - shown.length} lainnya` : ""}`);
  }

  if (name === "topglobal" || name === "toplocal") {
    let all = E.listAll(uid, settings) || [];
    let title = "TOP GLOBAL";
    if (name === "toplocal") {
      if (!isGroup) return say("Perintah ini hanya bisa dipakai di dalam grup.");
      const meta = await sock.groupMetadata(jid);
      const phones = new Set(meta.participants.flatMap((x) => [phoneOf(x.id), phoneOf(x.phoneNumber)]).filter(Boolean));
      all = all.filter((u) => phones.has(String(u.phone)));
      title = "TOP LOKAL (GRUP INI)";
    }
    const top = [...all].sort((a, b) => (b.balance || 0) - (a.balance || 0)).slice(0, 10);
    if (!top.length) return say("Belum ada data pengguna.");
    const medal = ["🥇", "🥈", "🥉"];
    return say(`🏆 *${title}* (balance)\n\n${top.map((u, i) => `${medal[i] || `${i + 1}.`} ${String(u.phone).slice(0, 5)}xxxx: ${rp(u.balance)} (Lv ${u.level})`).join("\n")}`);
  }
}

module.exports = { ACTIONS, run };
