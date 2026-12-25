const { db, saveDB } = require("./db");
const fb = require("./feedback");

const FISHIT_COMMANDS = new Set([
  "fishinfo", "fishit", "mancing", "rod", "rodshop", "rodlist",
  "umpan", "umpanshop", "enchant", "tas", "sell", "trade",
  "addkoinfish", "addxpfish", "mission", "galery", "gallery",
  "fishklaim", "fishafk", "mutasifish", "boost", "booster", "shopfish"
]);

const duyungImageUrl = "https://raw.githubusercontent.com/Raflyrap/putri-duyung/main/mhwJpBSz-fond-decran-Sirene-29.png";

const rods = {
  "kayu":     { nama: "Rod Kayu",     maxKg: 200,  harga: 0,      desc: "Max 200 Kg.",  luck: 0,   mutasi: 0,  berat: 0  },
  "ghostfin": { nama: "Ghostfin Rod", maxKg: 800,  harga: 5000,   desc: "Max 800 Kg.",  luck: 10,  mutasi: 5,  berat: 5  },
  "element":  { nama: "Element Rod",  maxKg: 1500, harga: 20000,  desc: "Max 1.5 TON.", luck: 20,  mutasi: 10, berat: 10 },
  "diamond":  { nama: "Diamond Rod",  maxKg: 3000, harga: 150000, desc: "Max 3 TON.",   luck: 50,  mutasi: 15, berat: 20 },
  "fly":      { nama: "Fly Rod",      maxKg: 5000, harga: 0,      desc: "Max 5 TON.",   luck: 100, mutasi: 20, berat: 30 }
};

const umpans = {
  "burik":       { nama: "Umpan Burik",       harga: 0,       desc: "Umpan biasa.",                                            luck: 0,   mutasi: 0  },
  "b aja":       { nama: "Umpan B Aja",       harga: 3000,    desc: "3% dapet 2 ikan. Luck +5%.",                              luck: 5,   mutasi: 0  },
  "singularity": { nama: "Umpan Singularity", harga: 150000,  desc: "50% dapet 2 ikan. Luck +25%.",                            luck: 25,  mutasi: 0  },
  "dewa":        { nama: "Umpan Dewa",        harga: 1000000, desc: "100% dapet 3 ikan. Luck +50%.",                           luck: 50,  mutasi: 0  },
  "king fly":    { nama: "Umpan King Fly",    harga: 0,       desc: "Eksklusif Misi 2! Dijamin 5 ikan. Luck +220%, Mutasi +60%.", luck: 220, mutasi: 60 }
};

const enchantsData = [
  { id: "zonk",           nama: "Zonk",             weight: 70, desc: "Coba lagi, tidak ada efek pasif." },
  { id: "pemburu_ton",    nama: "Pemburu Ikan TON", weight: 25, desc: "60% peluang mendapat ikan berukuran MAX TON." },
  { id: "peluang_3",      nama: "Peluang 3 Ikan",   weight: 60, desc: "60% peluang mendapat 3 ikan tiap memancing." },
  { id: "pemburu_duyung", nama: "Pemburu Duyung",   weight: 70, desc: "Luck +100% untuk mencari Secret (Duyung)." },
  { id: "double_koin",    nama: "Double Koin",      weight: 85, desc: "85% peluang double koin." },
  { id: "raja_secret",    nama: "Raja Secret",      weight: 10, desc: "Luck +150% & bonus 25% Auto Secret." }
];

const rarityStats = {
  "Common": { xp: 5,    koin: 100,  minKg: 1,   maxKg: 200  },
  "Rare":   { xp: 10,   koin: 200,  minKg: 10,  maxKg: 300  },
  "Epic":   { xp: 50,   koin: 500,  minKg: 50,  maxKg: 500  },
  "Legend": { xp: 100,  koin: 750,  minKg: 150, maxKg: 800  },
  "Mitos":  { xp: 500,  koin: 800,  minKg: 500, maxKg: 800  },
  "Secret": { xp: 1000, koin: 2000, minKg: 800, maxKg: 5000 }
};

const fishNames = {
  adjectives: ["Biasa", "Kecil", "Berlumpur", "Liar", "Pasir", "Batu", "Sungai", "Rawa", "Laut", "Jumbo"],
  Common: ["Lele", "Nila", "Mujair", "Teri", "Gabus", "Wader", "Sepat", "Bawal", "Tawes", "Patin"],
  Rare: ["Kerapu", "Kakap Merah", "Baramundi", "Tenggiri", "Cakalang", "Pari", "Bandeng Laut", "Belut Moray", "Bawal Bintang", "Kembung"],
  Epic: ["Tuna Sirip Biru", "Marlin", "Hiu Banteng", "Paus Orca Kecil", "Pari Manta", "Hiu Martil", "Cumi Raksasa", "Mola Mola", "Goliath Grouper", "Arapaima"],
  Legend: ["Hiu Megalodon", "Paus Biru", "Kraken Remaja", "Naga Laut", "Paus Sperma", "Hiu Paus", "Mosasaurus", "Plesiosaurus", "Hiu Putih Besar", "Coelacanth"],
  Mitos: ["Leviathan Fragment", "Hiu Hantu", "Paus Kosmik", "Duyung Emas", "Raja Kraken Laut Dalam"],
  Secret: ["ARA", "ELMAJA", "MEGALODON", "ARWANA", "TITANIC WHALE", "OCEANUS ANCIENT", "JORMUNGANDR", "ABYSSAL WORM", "KRAKEN PRIMORDIAL", "LEVIATHAN SEJATI", "CHARYBDIS", "SCYLLA ABYSSAL", "HYDRA LAUT", "COLOSSUS DEEP", "POSEIDON BEAST"]
};

const mutasiList = [
  { nama: "COLOR BURN", weight: 10, cat: "Ultra Rare (1%)" },
  { nama: "FLY GOD", weight: 10, cat: "Ultra Rare (1%)" },
  { nama: "BANASPATI", weight: 10, cat: "Ultra Rare (1%)" },
  { nama: "AURORA", weight: 30, cat: "Epic (3%)" },
  { nama: "KOSMIK", weight: 30, cat: "Epic (3%)" },
  { nama: "SUPERNOVA", weight: 30, cat: "Epic (3%)" },
  { nama: "GLITCH", weight: 30, cat: "Epic (3%)" },
  { nama: "OBSIDIAN", weight: 30, cat: "Epic (3%)" },
  { nama: "EMAS", weight: 50, cat: "Rare (5%)" },
  { nama: "BERLIAN", weight: 50, cat: "Rare (5%)" },
  { nama: "KRISTAL", weight: 50, cat: "Rare (5%)" },
  { nama: "RUBY", weight: 50, cat: "Rare (5%)" },
  { nama: "SAFIR", weight: 50, cat: "Rare (5%)" },
  { nama: "AMETHYST", weight: 50, cat: "Rare (5%)" },
  { nama: "ZAMRUD", weight: 50, cat: "Rare (5%)" },
  { nama: "ALBINO", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "MELANISTIK", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "TRANSPARAN", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "GIGA", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "MINI", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "BERACUN", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "RADIOAKTIF", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "HANTU", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "ZOMBIE", weight: 47, cat: "Biasa (4.7%)" },
  { nama: "FOSIL", weight: 47, cat: "Biasa (4.7%)" }
];

function ensureFishitDB() {
  if (!db.fishit || typeof db.fishit !== "object") {
    db.fishit = { users: {}, settings: { boostActive: false, boostMultiplier: 1 } };
  }
  if (!db.fishit.users || typeof db.fishit.users !== "object") db.fishit.users = {};
  if (!db.fishit.settings || typeof db.fishit.settings !== "object") {
    db.fishit.settings = { boostActive: false, boostMultiplier: 1 };
  }
  return db.fishit;
}

function patchProfile(p, pushName, senderNum) {
  if (!p.rod || !rods[p.rod]) p.rod = "kayu";
  if (!p.umpan || !umpans[p.umpan]) p.umpan = "burik";
  if (!p.enchant) p.enchant = "Belum punya";
  if (!Array.isArray(p.tas)) p.tas = [];
  if (!Array.isArray(p.galeri)) p.galeri = [];

  if (!p.misi || typeof p.misi !== "object") {
    p.misi = { koinTerjual: 0, duyungTertangkap: 0, duyungTerkirim: 0, klaimReward: false };
  }
  if (!Object.prototype.hasOwnProperty.call(p.misi, "rubyGemstoneTertangkap")) p.misi.rubyGemstoneTertangkap = 0;
  if (!Object.prototype.hasOwnProperty.call(p.misi, "klaimReward2")) p.misi.klaimReward2 = false;

  if (!Array.isArray(p.owned_rods)) p.owned_rods = ["kayu"];
  if (!Array.isArray(p.owned_umpans)) p.owned_umpans = ["burik"];

  if (typeof p.koin !== "number" || isNaN(p.koin)) p.koin = 0;
  if (typeof p.xp !== "number" || isNaN(p.xp)) p.xp = 0;
  if (typeof p.level !== "number" || isNaN(p.level)) p.level = 1;
  if (typeof p.mancingCount !== "number" || isNaN(p.mancingCount)) p.mancingCount = 0;
  if (typeof p.maxKgCaught !== "number" || isNaN(p.maxKgCaught)) p.maxKgCaught = 0;

  if (typeof p.perm_luck !== "number" || isNaN(p.perm_luck)) p.perm_luck = 0;
  if (typeof p.perm_mutasi !== "number" || isNaN(p.perm_mutasi)) p.perm_mutasi = 0;
  if (typeof p.perm_berat !== "number" || isNaN(p.perm_berat)) p.perm_berat = 0;
  if (!p.boost_active) p.boost_active = false;
  if (typeof p.boost_multi !== "number" || isNaN(p.boost_multi)) p.boost_multi = 1;
  if (typeof p.boost_charges !== "number" || isNaN(p.boost_charges)) p.boost_charges = 0;

  if (p.owned_rods.indexOf("fly") !== -1) p.misi.klaimReward = true;
  if (p.owned_umpans.indexOf("king fly") !== -1) p.misi.klaimReward2 = true;

  if (pushName) p.namaUser = pushName;
  else if (!p.namaUser) p.namaUser = senderNum;

  return p;
}

function rollMutasi(fishName, totalMutasi) {
  if (Math.random() * 100 < 0.001) return fishName + " (*MUTASI GEMSTONE*)";
  if ((Math.random() * 100) > totalMutasi) return fishName;

  let rng = Math.random() * 1000;
  let selectedMutasi = mutasiList[0].nama;
  for (let i = 0; i < mutasiList.length; i++) {
    if (rng < mutasiList[i].weight) {
      selectedMutasi = mutasiList[i].nama;
      break;
    }
    rng -= mutasiList[i].weight;
  }
  return fishName + " (*MUTASI " + selectedMutasi + "*)";
}

function getPlayerStats(p) {
  let eLuck = 0, eMutasi = 0, eBerat = 0;
  if (p.enchant === "Pemburu Duyung") eLuck = 100;
  if (p.enchant === "Raja Secret") eLuck = 150;
  if (p.enchant === "Pemburu Ikan TON") eBerat = 60;

  const baseLuck = (rods[p.rod].luck || 0) + (umpans[p.umpan].luck || 0) + eLuck + p.perm_luck;
  const totalMutasi = 20 + (rods[p.rod].mutasi || 0) + (umpans[p.umpan].mutasi || 0) + eMutasi + p.perm_mutasi;
  const totalBerat = (rods[p.rod].berat || 0) + eBerat + p.perm_berat;

  let totalLuck = baseLuck;
  if (p.boost_active && p.boost_charges > 0) {
    totalLuck = baseLuck * p.boost_multi;
  } else if (p.boost_charges <= 0) {
    p.boost_active = false;
    p.boost_multi = 1;
  }

  return { totalLuck, totalMutasi, totalBerat, baseLuck };
}

function extractTarget(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo || {};
  if (Array.isArray(ctx.mentionedJid) && ctx.mentionedJid.length > 0) {
    return ctx.mentionedJid[0];
  }
  if (ctx.participant) return ctx.participant;
  return null;
}

async function handleFishitCommands(sock, msg, command, args, { jid, senderJid, senderNum, isOwner }) {
  const cmd = String(command || "").toLowerCase();
  const arg = (args || []).join(" ").trim();
  const fishitDB = ensureFishitDB();

  const reply = (text, mentions = []) =>
    sock.sendMessage(jid, mentions.length ? { text, mentions } : { text }, { quoted: msg });

  const targetJid = extractTarget(msg);
  const targetNum = targetJid ? targetJid.split("@")[0].split(":")[0] : null;
  const senderKey = String(senderNum || senderJid.split("@")[0].split(":")[0]);

  if (!fishitDB.users[senderKey]) {
    if (cmd !== "fishit" && cmd !== "mancing") {
      return reply("Ketik .fishit dulu untuk membuat profil pemancing!");
    }
    fishitDB.users[senderKey] = {};
  }

  const p = patchProfile(fishitDB.users[senderKey], msg.pushName || "", senderKey);

  if (cmd === "fishit" && p.mancingCount === 0 && p.xp === 0 && !p._welcomed) {
    p._welcomed = true;
    saveDB(db);
    return reply("Selamat datang di FISHIT! Profil pemancingmu telah dibuat.\nKetik .fishinfo untuk membaca panduan.");
  }

  if (cmd === "fishinfo") {
    return reply(
      "--- PANDUAN FISHIT ---\n\n" +
      "[ MENU UTAMA ]\n" +
      ".fishit - Buat cek profil & statistik Luck\n" +
      ".mancing - Buat mancing\n" +
      ".tas - Buat cek isi tas\n" +
      ".galery - Buat cek koleksi ikan\n" +
      ".mutasifish - Buat cek daftar mutasi\n" +
      ".mission - Buat cek misi rahasia\n\n" +
      "[ EKONOMI & TRADE ]\n" +
      ".sell - Buat jual ikan\n" +
      ".trade - Buat kirim ikan ke teman\n\n" +
      "[ TOKO & ALAT ]\n" +
      ".shopfish - Buat beli Luck, Mutasi & Boost\n" +
      ".rodshop - Buat cek daftar pancingan\n" +
      ".rodlist - Buat cek pancingan yang dimiliki\n" +
      ".rod - Buat pasang pancingan\n" +
      ".umpanshop - Buat cek daftar umpan\n" +
      ".umpan - Buat pasang umpan\n" +
      ".enchant - Buat gacha skill pasif\n\n" +
      "[ KHUSUS OWNER ]\n" +
      ".fishklaim - Buat klaim item ke target\n" +
      ".fishafk - Buat auto mancing target\n" +
      ".boost - Buat event Global Rate-Up"
    );
  }

  if (cmd === "shopfish") {
    const idBeli = parseInt(args[0], 10);
    if (isNaN(idBeli) || idBeli < 1 || idBeli > 11) {
      let menu = "--- TOKO UPGRADE & BOOST FISHIT ---\n";
      menu += "Ketik .shopfish [ID] untuk membeli.\nContoh: .shopfish 1\n\n";
      menu += "[ PERMANENT LUCK (Menambah Rate Secret) ]\n";
      menu += "1. Luck +20% (Harga: 10.000 Koin)\n";
      menu += "2. Luck +50% (Harga: 50.000 Koin)\n";
      menu += "3. Luck +100% (Harga: 150.000 Koin)\n";
      menu += "4. Luck +500% (Harga: 1.000.000 Koin)\n\n";
      menu += "[ PERMANENT MUTASI (Rate Ikan Bermutasi) ]\n";
      menu += "5. Mutasi +10% (Harga: 50.000 Koin)\n";
      menu += "6. Mutasi +25% (Harga: 200.000 Koin)\n\n";
      menu += "[ PERMANENT MAX TON (Rate Ikan Berat MAX) ]\n";
      menu += "7. Max TON +10% (Harga: 50.000 Koin)\n";
      menu += "8. Max TON +25% (Harga: 200.000 Koin)\n\n";
      menu += "[ CONSUMABLE BOOST LUCK (Aktif 100x Mancing) ]\n";
      menu += "9. Boost Luck x2 (Harga: 10.000 Koin)\n";
      menu += "10. Boost Luck x5 (Harga: 25.000 Koin)\n";
      menu += "11. Boost Luck x8 (Harga: 50.000 Koin)\n\n";
      menu += "Sisa Koinmu: " + p.koin;
      return reply(menu);
    }

    let harga = 0, tipe = "", val = 0;
    if (idBeli === 1) { harga = 10000; tipe = "Luck Permanen"; val = 20; }
    else if (idBeli === 2) { harga = 50000; tipe = "Luck Permanen"; val = 50; }
    else if (idBeli === 3) { harga = 150000; tipe = "Luck Permanen"; val = 100; }
    else if (idBeli === 4) { harga = 1000000; tipe = "Luck Permanen"; val = 500; }
    else if (idBeli === 5) { harga = 50000; tipe = "Mutasi Permanen"; val = 10; }
    else if (idBeli === 6) { harga = 200000; tipe = "Mutasi Permanen"; val = 25; }
    else if (idBeli === 7) { harga = 50000; tipe = "Max TON Permanen"; val = 10; }
    else if (idBeli === 8) { harga = 200000; tipe = "Max TON Permanen"; val = 25; }
    else if (idBeli === 9) { harga = 10000; tipe = "Boost Luck x2"; val = 2; }
    else if (idBeli === 10) { harga = 25000; tipe = "Boost Luck x5"; val = 5; }
    else if (idBeli === 11) { harga = 50000; tipe = "Boost Luck x8"; val = 8; }

    if (p.koin < harga) {
      return reply("Koin tidak cukup! Harga item ini adalah " + harga + " Koin. Koinmu: " + p.koin);
    }

    p.koin -= harga;
    if (idBeli >= 1 && idBeli <= 4) {
      p.perm_luck += val;
      saveDB(db);
      return reply("Berhasil membeli Upgrade " + tipe + " +" + val + "%!\nLuck kamu akan ditumpuk secara permanen.");
    } else if (idBeli >= 5 && idBeli <= 6) {
      p.perm_mutasi += val;
      saveDB(db);
      return reply("Berhasil membeli Upgrade " + tipe + " +" + val + "%!\nPeluang Mutasi kamu makin tinggi permanen.");
    } else if (idBeli >= 7 && idBeli <= 8) {
      p.perm_berat += val;
      saveDB(db);
      return reply("Berhasil membeli Upgrade " + tipe + " +" + val + "%!\nPeluang dapat ikan mentok TON makin gede permanen.");
    } else {
      p.boost_active = true;
      p.boost_multi = val;
      p.boost_charges = 100;
      saveDB(db);
      return reply("Berhasil membeli " + tipe + "!\nTotal Luck kamu akan dikali " + val + " selama 100x mancing ke depan. Cek stat di .fishit");
    }
  }

  if (cmd === "rodlist") {
    let txt = "--- PANCINGAN DIMILIKI ---\n\n";
    for (let i = 0; i < p.owned_rods.length; i++) {
      const key = p.owned_rods[i];
      if (!rods[key]) continue;
      const r = rods[key];
      txt += (p.rod === key ? "[ TERPASANG ] " : "- ") + r.nama + " (" + r.desc + ")\n";
    }
    txt += "\nKetik .rod [kode] untuk ganti pancingan.\nContoh: .rod ghostfin";
    return reply(txt);
  }

  if (cmd === "rod") {
    if (!arg) {
      let txt = "Pancingan terpasang saat ini: " + rods[p.rod].nama + "\n";
      txt += "Ketik .rod [kode] untuk ganti. Cek .rodlist untuk lihat pancingan yang kamu punya.\n";
      txt += "Kode yang ada: " + Object.keys(rods).join(", ");
      return reply(txt);
    }
    const key = arg.toLowerCase();
    if (!rods[key]) return reply("Pancingan '" + arg + "' tidak dikenal. Kode yang tersedia: " + Object.keys(rods).join(", "));
    if (p.owned_rods.indexOf(key) === -1) return reply("Kamu belum memiliki " + rods[key].nama + "! Beli dulu di .rodshop.");
    p.rod = key;
    saveDB(db);
    return reply("Berhasil memasang " + rods[key].nama + "! (" + rods[key].desc + ")");
  }

  if (cmd === "rodshop") {
    if (!arg) {
      let txt = "--- TOKO PANCINGAN FISHIT ---\n";
      txt += "Ketik .rodshop [kode] untuk membeli.\nContoh: .rodshop ghostfin\n\n";
      for (const key in rods) {
        const r = rods[key];
        const status = p.owned_rods.indexOf(key) !== -1 ? " (SUDAH DIMILIKI)" : "";
        const hargaTxt = r.harga > 0 ? r.harga + " Koin" : (key === "kayu" ? "Gratis (Default)" : "Khusus Misi, tidak dijual");
        txt += "[" + key + "] " + r.nama + status + "\n- " + r.desc + "\n- Harga: " + hargaTxt + "\n\n";
      }
      txt += "Sisa Koinmu: " + p.koin;
      return reply(txt.trim());
    }

    const key = arg.toLowerCase();
    if (!rods[key]) return reply("Pancingan '" + arg + "' tidak dikenal. Ketik .rodshop untuk lihat daftar.");
    if (key === "kayu") return reply("Rod Kayu sudah kamu miliki sejak awal!");
    if (key === "fly") return reply("Fly Rod tidak dijual di toko! Selesaikan Misi 1 (.mission) untuk mendapatkannya.");
    if (p.owned_rods.indexOf(key) !== -1) return reply("Kamu sudah memiliki " + rods[key].nama + "!");

    const harga = rods[key].harga;
    if (p.koin < harga) return reply("Koin tidak cukup! Harga " + rods[key].nama + " adalah " + harga + " Koin. Koinmu: " + p.koin);

    p.koin -= harga;
    p.owned_rods.push(key);
    p.rod = key;
    saveDB(db);
    return reply("Berhasil membeli dan memasang " + rods[key].nama + "! (" + rods[key].desc + ")\nSisa Koin: " + p.koin);
  }

  if (cmd === "umpan") {
    if (!arg) {
      let txt = "Umpan terpasang saat ini: " + umpans[p.umpan].nama + "\n";
      txt += "Ketik .umpan [kode] untuk ganti. Cek .umpanshop untuk lihat daftar & beli umpan.\n";
      txt += "Kode yang ada: " + Object.keys(umpans).join(", ");
      return reply(txt);
    }
    const key = arg.toLowerCase();
    if (!umpans[key]) return reply("Umpan '" + arg + "' tidak dikenal. Kode yang tersedia: " + Object.keys(umpans).join(", "));
    if (p.owned_umpans.indexOf(key) === -1) return reply("Kamu belum memiliki " + umpans[key].nama + "! Beli dulu di .umpanshop.");
    p.umpan = key;
    saveDB(db);
    return reply("Berhasil memasang " + umpans[key].nama + "! (" + umpans[key].desc + ")");
  }

  if (cmd === "umpanshop") {
    if (!arg) {
      let txt = "--- TOKO UMPAN FISHIT ---\n";
      txt += "Ketik .umpanshop [kode] untuk membeli.\nContoh: .umpanshop singularity\n\n";
      for (const key in umpans) {
        const u = umpans[key];
        const status = p.owned_umpans.indexOf(key) !== -1 ? " (SUDAH DIMILIKI)" : "";
        const hargaTxt = u.harga > 0 ? u.harga + " Koin" : (key === "burik" ? "Gratis (Default)" : "Khusus Misi, tidak dijual");
        txt += "[" + key + "] " + u.nama + status + "\n- " + u.desc + "\n- Harga: " + hargaTxt + "\n\n";
      }
      txt += "Sisa Koinmu: " + p.koin;
      return reply(txt.trim());
    }

    const key = arg.toLowerCase();
    if (!umpans[key]) return reply("Umpan '" + arg + "' tidak dikenal. Ketik .umpanshop untuk lihat daftar.");
    if (key === "burik") return reply("Umpan Burik sudah kamu miliki sejak awal!");
    if (key === "king fly") return reply("Umpan King Fly tidak dijual di toko! Selesaikan Misi 2 (.mission) untuk mendapatkannya.");
    if (p.owned_umpans.indexOf(key) !== -1) return reply("Kamu sudah memiliki " + umpans[key].nama + "!");

    const harga = umpans[key].harga;
    if (p.koin < harga) return reply("Koin tidak cukup! Harga " + umpans[key].nama + " adalah " + harga + " Koin. Koinmu: " + p.koin);

    p.koin -= harga;
    p.owned_umpans.push(key);
    p.umpan = key;
    saveDB(db);
    return reply("Berhasil membeli dan memasang " + umpans[key].nama + "! (" + umpans[key].desc + ")\nSisa Koin: " + p.koin);
  }

  if (cmd === "enchant") {
    const hargaGacha = 20000;
    if (arg.toLowerCase() === "info") {
      let txt = "--- DAFTAR ENCHANT PASIF ---\n\n";
      for (let i = 0; i < enchantsData.length; i++) {
        const e = enchantsData[i];
        txt += "- " + e.nama + " (" + e.weight + "%)\n  " + e.desc + "\n";
      }
      txt += "\nBiaya sekali gacha: " + hargaGacha + " Koin.\nKetik .enchant untuk gacha.";
      return reply(txt);
    }

    if (p.koin < hargaGacha) {
      return reply("Koin tidak cukup untuk gacha Enchant! Harga: " + hargaGacha + " Koin. Koinmu: " + p.koin + "\nKetik .enchant info untuk lihat daftar enchant.");
    }

    p.koin -= hargaGacha;
    let totalWeight = 0;
    for (let i = 0; i < enchantsData.length; i++) totalWeight += enchantsData[i].weight;
    let rng = Math.random() * totalWeight;
    let selected = enchantsData[0];
    for (let i = 0; i < enchantsData.length; i++) {
      if (rng < enchantsData[i].weight) { selected = enchantsData[i]; break; }
      rng -= enchantsData[i].weight;
    }

    let txt = "--- HASIL GACHA ENCHANT ---\n\nKamu mendapat: " + selected.nama + "\n" + selected.desc + "\n\n";
    if (selected.id === "zonk") {
      txt += "Zonk! Enchant pasifmu tidak berubah (tetap: " + (p.enchant === "Belum punya" ? "Tidak ada" : p.enchant) + ").";
    } else {
      p.enchant = selected.nama;
      txt += "Enchant pasifmu sekarang: " + selected.nama + "!";
    }
    saveDB(db);
    return reply(txt);
  }

  if (cmd === "fishit") {
    const maxKgStr = p.maxKgCaught >= 1000 ? (p.maxKgCaught / 1000).toFixed(2) + " TON" : p.maxKgCaught + " Kg";
    const stats = getPlayerStats(p);
    const boostText = p.boost_active && p.boost_charges > 0
      ? "Aktif (x" + p.boost_multi + ") - Sisa " + p.boost_charges + "x Mancing"
      : "Tidak Aktif";

    return reply(
      "--- PROFIL FISHIT ---\n" +
      "Level: " + p.level + "\n" +
      "XP: " + p.xp + " / " + (p.level * 100) + "\n" +
      "Koin: " + p.koin + "\n\n" +
      "*EQUIPMENT*\n" +
      "Pancingan: " + rods[p.rod].nama + "\n" +
      "Umpan: " + umpans[p.umpan].nama + "\n" +
      "Enchant Pasif: " + (p.enchant === "Belum punya" ? "Tidak ada" : p.enchant) + "\n\n" +
      "*STATISTIK PEMAIN*\n" +
      "Total LUCK: " + stats.totalLuck + "% (Base: " + stats.baseLuck + "%)\n" +
      "Peluang MUTASI: " + stats.totalMutasi + "%\n" +
      "Peluang MAX TON: " + stats.totalBerat + "%\n" +
      "Boost Luck: " + boostText + "\n\n" +
      "*REKOR*\n" +
      "Total Mancing: " + p.mancingCount + "x\n" +
      "Tangkapan Terbesar: " + maxKgStr
    );
  }

  if (cmd === "mission") {
    const m = p.misi;
    const prog1 = m.koinTerjual > 100000 ? 100000 : m.koinTerjual;
    const prog2 = m.duyungTertangkap > 10 ? 10 : m.duyungTertangkap;
    const prog3 = m.duyungTerkirim > 5 ? 5 : m.duyungTerkirim;

    let txt = "--- MISI RAHASIA FISHIT ---\n\n";
    txt += "[ MISI 1: FLY ROD ]\n";
    txt += "1. Jual ikan raih 100.000 Koin (" + prog1 + "/100000)\n";
    txt += "2. Tarik 10 Putri Duyung (" + prog2 + "/10)\n";
    txt += "3. Gift 5 Putri Duyung ke teman (" + prog3 + "/5)\n";

    if (m.klaimReward) {
      txt += "Status: SELESAI (Fly Rod Dimiliki)\n\n";
    } else if (prog1 >= 100000 && prog2 >= 10 && prog3 >= 5) {
      m.klaimReward = true;
      if (p.owned_rods.indexOf("fly") === -1) p.owned_rods.push("fly");
      p.rod = "fly";
      saveDB(db);
      txt += "Status: BARU SAJA SELESAI! Fly Rod didapatkan.\n\n";
    } else {
      txt += "Status: BELUM SELESAI\n\n";
    }

    const progRuby = m.rubyGemstoneTertangkap > 1 ? 1 : m.rubyGemstoneTertangkap;
    txt += "[ MISI 2: UMPAN KING FLY ]\n";
    txt += "Syarat: Harus memiliki Fly Rod.\n";
    txt += "- Tarik 1 Ruby (*MUTASI GEMSTONE*) (" + progRuby + "/1)\n";

    if (m.klaimReward2) {
      txt += "Status: SELESAI (Umpan King Fly Dimiliki)\n";
    } else if (!m.klaimReward) {
      txt += "Status: TERKUNCI (Selesaikan Misi 1 dulu)\n";
    } else if (progRuby >= 1) {
      m.klaimReward2 = true;
      if (p.owned_umpans.indexOf("king fly") === -1) p.owned_umpans.push("king fly");
      p.umpan = "king fly";
      saveDB(db);
      txt += "Status: BARU SAJA SELESAI! Umpan King Fly didapatkan.\n";
    } else {
      txt += "Status: BELUM SELESAI (Murni Tarikan .mancing / .fishafk)\n";
    }

    return reply(txt);
  }

  if (cmd === "galery" || cmd === "gallery") {
    let txt = "--- GALERI KOLEKSI IKAN ---\n\n";
    let caughtBases = 0;
    let totalBases = 0;

    for (const r in rarityStats) {
      txt += "[ " + r.toUpperCase() + " ]\n";
      let bases = fishNames[r];
      if (r === "Secret") bases = bases.concat(["Putri Duyung", "THE KING BIG FLY"]);
      if (r === "Legend") bases = bases.concat(["Ruby"]);

      for (let i = 0; i < bases.length; i++) {
        const b = bases[i];
        totalBases++;
        const isCaught = p.galeri.indexOf(b) !== -1;
        if (isCaught) caughtBases++;
        txt += (isCaught ? "[ V ]" : "[ X ]") + " " + b + "\n";
      }
      txt += "\n";
    }
    txt += "Total Koleksi Spesies: " + caughtBases + " / " + totalBases;
    return reply(txt.trim());
  }

  if (cmd === "mutasifish") {
    let txt = "--- DAFTAR MUTASI IKAN ---\n\n";
    const grouped = {};
    const order = [];
    for (let i = 0; i < mutasiList.length; i++) {
      const m = mutasiList[i];
      if (!grouped[m.cat]) { grouped[m.cat] = []; order.push(m.cat); }
      grouped[m.cat].push(m.nama);
    }
    for (let i = 0; i < order.length; i++) {
      const cat = order[i];
      txt += "[ " + cat + " ]\n";
      txt += grouped[cat].join(", ") + "\n\n";
    }
    txt += "*MUTASI GEMSTONE*: peluang 0.001% independen setiap tarikan (di luar kategori di atas).\n";
    txt += "Semakin tinggi stat Peluang Mutasi di .fishit, semakin besar kemungkinan ikanmu bermutasi.";
    return reply(txt.trim());
  }

  if (cmd === "mancing") {
    try {
      const gSettings = fishitDB.settings;
      if (p.tas.length >= 200) {
        return reply("Tas pancingmu sudah penuh (Maksimal 200 ikan)! @" + senderKey + " silakan jual ikanmu terlebih dahulu menggunakan perintah .sell.", [senderJid]);
      }

      p.mancingCount += 1;
      const stats = getPlayerStats(p);
      let numCatches = 1;

      if (p.umpan === "king fly") numCatches = 5;
      else if (p.umpan === "dewa") numCatches = 3;
      else if (p.umpan === "singularity" && Math.random() < 0.50) numCatches = 2;
      else if (p.umpan === "b aja" && Math.random() < 0.03) numCatches = 2;

      if (p.umpan !== "king fly") {
        if (p.enchant === "Peluang 3 Ikan" && Math.random() < 0.60) numCatches = 3;
        if (p.rod === "fly" && Math.random() < 0.20) numCatches = 5;
      }

      if (p.boost_active && p.boost_charges > 0) {
        p.boost_charges -= 1;
        if (p.boost_charges <= 0) {
          p.boost_active = false;
          p.boost_multi = 1;
        }
      }

      let resultText = "HASIL TANGKAPAN:\n\n";
      let totalXp = 0;
      let totalKoin = 0;
      const rodLimit = rods[p.rod].maxKg;
      let duyungCaughtThisPull = false;

      for (let i = 0; i < numCatches; i++) {
        if (p.tas.length >= 200) {
          resultText += "Tas pancingmu penuh di tengah tarikan! @" + senderKey + " segera jual ikanmu.\n";
          break;
        }

        let r = "Common";
        let rStats = null;
        let randKg = 0;
        let fishFullName = "";
        let fishBaseName = "";
        let isRubySpecific = false;

        if (p.rod === "kayu") {
          r = "Common";
          rStats = rarityStats["Common"];
          randKg = (Math.random() * 199) + 1;
          const bases = fishNames[r];
          fishBaseName = bases[Math.floor(Math.random() * bases.length)];
          const adj = fishNames.adjectives[Math.floor(Math.random() * fishNames.adjectives.length)];
          fishFullName = fishBaseName + " " + adj;
        } else {
          if (Math.random() * 100 < 5) {
            r = "Legend";
            rStats = rarityStats["Legend"];
            fishBaseName = "Ruby";
            fishFullName = "Ruby";
            randKg = (Math.random() * (100 - 56)) + 56;
            isRubySpecific = true;
          }

          if (!isRubySpecific) {
            let chanceSecret = 0.1;
            let chanceMitos = 2;
            let chanceLegend = 10;
            let chanceEpic = 30;
            let chanceRare = 60;

            if (p.rod === "ghostfin") { chanceRare = 70; chanceEpic = 40; chanceLegend = 15; chanceMitos = 3; chanceSecret = 0.2; }
            else if (p.rod === "element") { chanceRare = 80; chanceEpic = 50; chanceLegend = 20; chanceMitos = 5; chanceSecret = 0.4; }
            else if (p.rod === "diamond") { chanceRare = 90; chanceEpic = 60; chanceLegend = 25; chanceMitos = 8; chanceSecret = 0.8; }
            else if (p.rod === "fly") { chanceRare = 100; chanceEpic = 70; chanceLegend = 30; chanceMitos = 10; chanceSecret = 1.5; }

            const luckMultiplier = 1 + (stats.totalLuck / 100);
            chanceSecret = chanceSecret * luckMultiplier;
            chanceMitos = chanceMitos * (1 + (stats.totalLuck / 300));

            if (gSettings.boostActive) {
              chanceSecret = chanceSecret * gSettings.boostMultiplier;
            }

            const rngRoll = Math.random() * 100;
            if (p.enchant === "Raja Secret" && Math.random() < 0.25) {
              r = "Secret";
            } else if (rngRoll < chanceSecret) r = "Secret";
            else if (rngRoll < chanceMitos) r = "Mitos";
            else if (rngRoll < chanceLegend) r = "Legend";
            else if (rngRoll < chanceEpic) r = "Epic";
            else if (rngRoll < chanceRare) r = "Rare";
            else r = "Common";

            rStats = rarityStats[r];

            if ((Math.random() * 100) < stats.totalBerat) {
              randKg = rodLimit;
              if (rodLimit >= 1500) { r = "Mitos"; rStats = rarityStats[r]; }
              else if (rodLimit >= 800) { r = "Legend"; rStats = rarityStats[r]; }
              else if (rodLimit >= 500) { r = "Epic"; rStats = rarityStats[r]; }
            } else {
              randKg = (Math.random() * (rStats.maxKg - rStats.minKg)) + rStats.minKg;
            }

            if (r === "Secret") {
              let isDuyung = false;
              let isKingFly = false;
              const peluangDuyung = (p.enchant === "Pemburu Duyung") ? 0.50 : 0.05;
              const peluangKingFly = (p.rod === "fly") ? 0.25 : 0;

              const rngInnerSecret = Math.random();
              if (rngInnerSecret < peluangKingFly) {
                isKingFly = true;
                randKg = (Math.random() * 2000) + 3000;
              } else if (rngInnerSecret < (peluangKingFly + peluangDuyung) && !duyungCaughtThisPull) {
                isDuyung = true;
                randKg = 3000;
                duyungCaughtThisPull = true;
              }

              if (isKingFly) {
                fishFullName = "THE KING BIG FLY";
                fishBaseName = "THE KING BIG FLY";
              } else if (isDuyung) {
                fishFullName = "Putri Duyung";
                fishBaseName = "Putri Duyung";
              } else {
                fishBaseName = fishNames.Secret[Math.floor(Math.random() * fishNames.Secret.length)];
                fishFullName = fishBaseName;
              }
            } else if (r === "Mitos") {
              fishBaseName = fishNames.Mitos[Math.floor(Math.random() * fishNames.Mitos.length)];
              fishFullName = fishBaseName;
            } else {
              const bases = fishNames[r];
              fishBaseName = bases[Math.floor(Math.random() * bases.length)];
              const adj = fishNames.adjectives[Math.floor(Math.random() * fishNames.adjectives.length)];
              fishFullName = fishBaseName + " " + adj;
            }
          }
        }

        randKg = parseFloat(randKg.toFixed(2));
        if (randKg > rodLimit) {
          resultText += "Tarikan ke-" + (i + 1) + ": Pancingan putus! Ikan terlalu besar (" + randKg + " Kg), maksimal pancinganmu hanya " + rodLimit + " Kg.\n";
          continue;
        }

        if (randKg > p.maxKgCaught) p.maxKgCaught = randKg;
        if (fishBaseName === "Putri Duyung") p.misi.duyungTertangkap++;
        if (p.galeri.indexOf(fishBaseName) === -1) p.galeri.push(fishBaseName);

        fishFullName = rollMutasi(fishFullName, stats.totalMutasi);
        if (fishFullName.indexOf("Ruby (*MUTASI GEMSTONE*)") !== -1) {
          p.misi.rubyGemstoneTertangkap++;
        }

        let earnedKoin = rStats.koin;
        if (p.enchant === "Double Koin" && Math.random() < 0.85) earnedKoin *= 2;

        totalXp += rStats.xp;
        totalKoin += earnedKoin;
        p.tas.push(fishFullName + " | Rarity: " + r + " | " + randKg + " Kg");

        if (fishBaseName === "Putri Duyung") {
          try {
            await sock.sendMessage(jid, {
              image: { url: duyungImageUrl },
              caption: "SELAMAT @" + senderKey + "! Kamu berhasil menarik " + fishFullName + " seberat " + randKg + " Kg!",
              mentions: [senderJid]
            }, { quoted: msg });
          } catch (_) {
            resultText += "Tarikan ke-" + (i + 1) + ": Dapet " + fishFullName + "!\n- Rarity: " + r + "\n- Berat: " + randKg + " Kg\n";
          }
        } else {
          resultText += "Tarikan ke-" + (i + 1) + ": Dapet " + fishFullName + "!\n- Rarity: " + r + "\n- Berat: " + randKg + " Kg\n";
        }
      }

      if (duyungCaughtThisPull) {
        p.xp += totalXp;
        p.koin += totalKoin;
        while (p.xp >= (p.level * 100)) {
          p.xp -= (p.level * 100);
          p.level++;
        }
        saveDB(db);
        return;
      }

      if (totalXp === 0 && totalKoin === 0) {
        saveDB(db);
        return reply(resultText + "\nZonk! Pancingan tidak kuat atau gagal mendapat ikan. Upgrade Rod kamu!");
      }

      p.xp += totalXp;
      p.koin += totalKoin;

      let msgLevel = "";
      while (p.xp >= (p.level * 100)) {
        p.xp -= (p.level * 100);
        p.level++;
        msgLevel = "\nLEVEL UP! Kamu sekarang Level " + p.level + ".";
      }

      const mentions = [];
      if (p.tas.length >= 200) {
        msgLevel += "\n\nPerhatian @" + senderKey + " tas pancingmu sudah penuh (200 ikan)! Kamu tidak bisa mancing lagi sebelum ikan dijual.";
        mentions.push(senderJid);
      }

      saveDB(db);
      return reply(resultText + "\nTotal Hadiah:\n+ " + totalKoin + " Koin\n+ " + totalXp + " XP" + msgLevel, mentions);
    } catch (err) {
      return reply("Terjadi kesalahan pada sistem mancing: " + err.message);
    }
  }

  if (cmd === "fishafk") {
    if (!isOwner) return reply(fb.ownerOnly);
    if (!targetJid || !targetNum) return reply("Harap tag user yang mau di-AFK-kan! Contoh: .fishafk @tag");
    if (!fishitDB.users[targetNum]) return reply("User tersebut belum punya profil Fishit.");

    const tp = patchProfile(fishitDB.users[targetNum], "", targetNum);
    const gSettings = fishitDB.settings;

    if (tp.tas.length >= 200) {
      return reply("Tas @" + targetNum + " sudah penuh (200 Ikan). Tidak bisa memulai AFK, harap jual ikan dulu!", [targetJid]);
    }

    let totalMancing = 0, totalXp = 0, totalKoin = 0, totalIkan = 0, secretCount = 0, mutasiCount = 0, iterLimit = 0;
    const rodLimit = rods[tp.rod].maxKg;

    while (tp.tas.length < 200) {
      iterLimit++;
      if (iterLimit > 5000) break;

      tp.mancingCount += 1;
      totalMancing++;
      const stats = getPlayerStats(tp);

      let numCatches = 1;
      if (tp.umpan === "king fly") numCatches = 5;
      else if (tp.umpan === "dewa") numCatches = 3;
      else if (tp.umpan === "singularity" && Math.random() < 0.50) numCatches = 2;
      else if (tp.umpan === "b aja" && Math.random() < 0.03) numCatches = 2;

      if (tp.umpan !== "king fly") {
        if (tp.enchant === "Peluang 3 Ikan" && Math.random() < 0.60) numCatches = 3;
        if (tp.rod === "fly" && Math.random() < 0.20) numCatches = 5;
      }

      if (tp.boost_active && tp.boost_charges > 0) {
        tp.boost_charges -= 1;
        if (tp.boost_charges <= 0) { tp.boost_active = false; tp.boost_multi = 1; }
      }

      let duyungCaughtThisPull = false;
      for (let i = 0; i < numCatches; i++) {
        if (tp.tas.length >= 200) break;

        let r = "Common", rStats = null, randKg = 0, fishFullName = "", fishBaseName = "", isRubySpecific = false;

        if (tp.rod === "kayu") {
          r = "Common";
          rStats = rarityStats["Common"];
          randKg = (Math.random() * 199) + 1;
          const bases = fishNames[r];
          fishBaseName = bases[Math.floor(Math.random() * bases.length)];
          const adj = fishNames.adjectives[Math.floor(Math.random() * fishNames.adjectives.length)];
          fishFullName = fishBaseName + " " + adj;
        } else {
          if (Math.random() * 100 < 5) {
            r = "Legend";
            rStats = rarityStats["Legend"];
            fishBaseName = "Ruby";
            fishFullName = "Ruby";
            randKg = (Math.random() * (100 - 56)) + 56;
            isRubySpecific = true;
          }

          if (!isRubySpecific) {
            let chanceSecret = 0.1, chanceMitos = 2, chanceLegend = 10, chanceEpic = 30, chanceRare = 60;
            if (tp.rod === "ghostfin") { chanceRare = 70; chanceEpic = 40; chanceLegend = 15; chanceMitos = 3; chanceSecret = 0.2; }
            else if (tp.rod === "element") { chanceRare = 80; chanceEpic = 50; chanceLegend = 20; chanceMitos = 5; chanceSecret = 0.4; }
            else if (tp.rod === "diamond") { chanceRare = 90; chanceEpic = 60; chanceLegend = 25; chanceMitos = 8; chanceSecret = 0.8; }
            else if (tp.rod === "fly") { chanceRare = 100; chanceEpic = 70; chanceLegend = 30; chanceMitos = 10; chanceSecret = 1.5; }

            chanceSecret = chanceSecret * (1 + (stats.totalLuck / 100));
            chanceMitos = chanceMitos * (1 + (stats.totalLuck / 300));
            if (gSettings.boostActive) chanceSecret = chanceSecret * gSettings.boostMultiplier;

            const rngRoll = Math.random() * 100;
            if (tp.enchant === "Raja Secret" && Math.random() < 0.25) r = "Secret";
            else if (rngRoll < chanceSecret) r = "Secret";
            else if (rngRoll < chanceMitos) r = "Mitos";
            else if (rngRoll < chanceLegend) r = "Legend";
            else if (rngRoll < chanceEpic) r = "Epic";
            else if (rngRoll < chanceRare) r = "Rare";
            else r = "Common";

            rStats = rarityStats[r];
            if ((Math.random() * 100) < stats.totalBerat) {
              randKg = rodLimit;
              if (rodLimit >= 1500) { r = "Mitos"; rStats = rarityStats[r]; }
              else if (rodLimit >= 800) { r = "Legend"; rStats = rarityStats[r]; }
              else if (rodLimit >= 500) { r = "Epic"; rStats = rarityStats[r]; }
            } else {
              randKg = (Math.random() * (rStats.maxKg - rStats.minKg)) + rStats.minKg;
            }

            if (r === "Secret") {
              let isDuyung = false, isKingFly = false;
              const peluangDuyung = (tp.enchant === "Pemburu Duyung") ? 0.50 : 0.05;
              const peluangKingFly = (tp.rod === "fly") ? 0.25 : 0;
              const rngInnerSecret = Math.random();
              if (rngInnerSecret < peluangKingFly) {
                isKingFly = true;
                randKg = (Math.random() * 2000) + 3000;
              } else if (rngInnerSecret < (peluangKingFly + peluangDuyung) && !duyungCaughtThisPull) {
                isDuyung = true;
                randKg = 3000;
                duyungCaughtThisPull = true;
              }
              if (isKingFly) { fishFullName = "THE KING BIG FLY"; fishBaseName = "THE KING BIG FLY"; }
              else if (isDuyung) { fishFullName = "Putri Duyung"; fishBaseName = "Putri Duyung"; }
              else { fishBaseName = fishNames.Secret[Math.floor(Math.random() * fishNames.Secret.length)]; fishFullName = fishBaseName; }
            } else if (r === "Mitos") {
              fishBaseName = fishNames.Mitos[Math.floor(Math.random() * fishNames.Mitos.length)];
              fishFullName = fishBaseName;
            } else {
              const bases = fishNames[r];
              fishBaseName = bases[Math.floor(Math.random() * bases.length)];
              const adj = fishNames.adjectives[Math.floor(Math.random() * fishNames.adjectives.length)];
              fishFullName = fishBaseName + " " + adj;
            }
          }
        }

        randKg = parseFloat(randKg.toFixed(2));
        if (randKg > rodLimit) continue;
        if (randKg > tp.maxKgCaught) tp.maxKgCaught = randKg;
        if (fishBaseName === "Putri Duyung") tp.misi.duyungTertangkap++;
        if (tp.galeri.indexOf(fishBaseName) === -1) tp.galeri.push(fishBaseName);

        const sblmMutasi = fishFullName;
        fishFullName = rollMutasi(fishFullName, stats.totalMutasi);
        if (sblmMutasi !== fishFullName) mutasiCount++;
        if (fishFullName.indexOf("Ruby (*MUTASI GEMSTONE*)") !== -1) tp.misi.rubyGemstoneTertangkap++;

        let earnedKoin = rStats.koin;
        if (tp.enchant === "Double Koin" && Math.random() < 0.85) earnedKoin *= 2;

        totalXp += rStats.xp;
        totalKoin += earnedKoin;
        totalIkan++;
        if (r === "Secret") secretCount++;
        tp.tas.push(fishFullName + " | Rarity: " + r + " | " + randKg + " Kg");
      }
    }

    tp.xp += totalXp;
    tp.koin += totalKoin;
    let levelsUp = 0;
    while (tp.xp >= (tp.level * 100)) {
      tp.xp -= (tp.level * 100);
      tp.level++;
      levelsUp++;
    }
    saveDB(db);

    let txt = "--- HASIL AUTO-MANCING (AFK) ---\n\n";
    txt += "Sistem telah memancing otomatis untuk @" + targetNum + ".\n\n";
    txt += "Total Tarikan: " + totalMancing + "x\n";
    txt += "Ikan Didapat: " + totalIkan + "\n";
    txt += "Ikan Secret: " + secretCount + "\n";
    txt += "Ikan Bermutasi: " + mutasiCount + "\n";
    txt += "Koin Didapat: +" + totalKoin + " Koin\n";
    txt += "XP Didapat: +" + totalXp + " XP\n";
    if (levelsUp > 0) txt += "Naik Level: +" + levelsUp + " (Sekarang Lv " + tp.level + ")\n\n";

    if (tp.tas.length >= 200) {
      txt += "Perhatian @" + targetNum + ", tas pancingmu sudah penuh (" + tp.tas.length + " ikan)! AFK otomatis berhenti, silakan jual ikanmu terlebih dahulu dengan .sell";
    } else {
      txt += "AFK berhenti karena mencapai batas maksimal tarikan sistem (" + iterLimit + "x), tas belum penuh (" + tp.tas.length + "/200 ikan). Jalankan .fishafk lagi untuk melanjutkan.";
    }
    return reply(txt, [targetJid]);
  }

  if (cmd === "boost" || cmd === "booster") {
    if (!isOwner) return reply(fb.ownerOnly);
    const sub = (args[0] || "").toLowerCase();
    const gSettings = fishitDB.settings;

    if (sub === "off") {
      gSettings.boostActive = false;
      gSettings.boostMultiplier = 1;
      saveDB(db);
      return reply("Global Boost Rate-Up dimatikan.");
    }

    if (sub === "on") {
      const multi = parseFloat(args[1]);
      if (isNaN(multi) || multi <= 0) return reply("Format salah! Ketik: .boost on [multiplier]\nContoh: .boost on 3");
      gSettings.boostActive = true;
      gSettings.boostMultiplier = multi;
      saveDB(db);
      return reply("Global Boost Rate-Up AKTIF!\nPeluang Secret dikali x" + multi + " untuk SEMUA pemain sampai dimatikan dengan .boost off.");
    }

    return reply("--- GLOBAL BOOST EVENT ---\nStatus saat ini: " + (gSettings.boostActive ? "AKTIF (x" + gSettings.boostMultiplier + ")" : "Tidak Aktif") + "\n\nPerintah:\n.boost on [multiplier] - Nyalakan event\n.boost off - Matikan event");
  }

  if (cmd === "fishklaim") {
    if (!isOwner) return reply(fb.ownerOnly);
    if (!targetJid || !targetNum) return reply("Tag user tujuan! Contoh: .fishklaim @user rod fly");
    if (!fishitDB.users[targetNum]) return reply("User tersebut belum punya profil Fishit.");

    const tp = patchProfile(fishitDB.users[targetNum], "", targetNum);
    const cleanArgs = args.filter((a) => !a.startsWith("@"));
    const tipe = (cleanArgs[0] || "").toLowerCase();
    const namaItem = cleanArgs.slice(1).join(" ").toLowerCase();

    if (tipe === "rod" && rods[namaItem]) {
      if (tp.owned_rods.indexOf(namaItem) === -1) tp.owned_rods.push(namaItem);
      tp.rod = namaItem;
      saveDB(db);
      return reply("Berhasil memberikan " + rods[namaItem].nama + " ke @" + targetNum + "!", [targetJid]);
    } else if (tipe === "umpan" && umpans[namaItem]) {
      if (tp.owned_umpans.indexOf(namaItem) === -1) tp.owned_umpans.push(namaItem);
      tp.umpan = namaItem;
      saveDB(db);
      return reply("Berhasil memberikan " + umpans[namaItem].nama + " ke @" + targetNum + "!", [targetJid]);
    }

    return reply("Format salah! Ketik: .fishklaim @user rod [kode] atau .fishklaim @user umpan [kode]\nContoh: .fishklaim @user rod fly");
  }

  if (cmd === "addkoinfish") {
    if (!isOwner) return reply(fb.ownerOnly);
    if (!targetJid || !targetNum) return reply("Tag user tujuan! Contoh: .addkoinfish @user 10000");
    if (!fishitDB.users[targetNum]) return reply("User tersebut belum punya profil Fishit.");

    const cleanArgs = args.filter((a) => !a.startsWith("@"));
    const jumlah = parseInt(cleanArgs[0], 10);
    if (isNaN(jumlah)) return reply("Format salah! Ketik: .addkoinfish @user [jumlah]");

    const tp = patchProfile(fishitDB.users[targetNum], "", targetNum);
    tp.koin += jumlah;
    saveDB(db);
    return reply("Berhasil menambah " + jumlah + " Koin ke @" + targetNum + "!\nKoin sekarang: " + tp.koin, [targetJid]);
  }

  if (cmd === "addxpfish") {
    if (!isOwner) return reply(fb.ownerOnly);
    if (!targetJid || !targetNum) return reply("Tag user tujuan! Contoh: .addxpfish @user 500");
    if (!fishitDB.users[targetNum]) return reply("User tersebut belum punya profil Fishit.");

    const cleanArgs = args.filter((a) => !a.startsWith("@"));
    const jumlah = parseInt(cleanArgs[0], 10);
    if (isNaN(jumlah)) return reply("Format salah! Ketik: .addxpfish @user [jumlah]");

    const tp = patchProfile(fishitDB.users[targetNum], "", targetNum);
    tp.xp += jumlah;
    let levelsUp = 0;
    while (tp.xp >= (tp.level * 100)) {
      tp.xp -= (tp.level * 100);
      tp.level++;
      levelsUp++;
    }
    saveDB(db);
    let txt = "Berhasil menambah " + jumlah + " XP ke @" + targetNum + "!\nXP sekarang: " + tp.xp + " / " + (tp.level * 100);
    if (levelsUp > 0) txt += "\nNaik Level: +" + levelsUp + " (Sekarang Lv " + tp.level + ")";
    return reply(txt, [targetJid]);
  }

  if (cmd === "tas") {
    if (!p.tas || p.tas.length === 0) return reply("Tas pancingmu kosong. Pergi .mancing dulu!");
    const grouped = { Common: [], Rare: [], Epic: [], Legend: [], Mitos: [], Secret: [] };
    for (let i = 0; i < p.tas.length; i++) {
      const item = p.tas[i];
      const parts = item.split(" | ");
      if (parts.length > 1) {
        const rarityStr = parts[1].replace("Rarity: ", "").trim();
        if (grouped[rarityStr]) grouped[rarityStr].push(item);
      }
    }

    let txt = "--- ISI TAS (" + p.tas.length + " Ikan) ---\n\n";
    const rarityOrder = ["Secret", "Mitos", "Legend", "Epic", "Rare", "Common"];
    for (let x = 0; x < rarityOrder.length; x++) {
      const r = rarityOrder[x];
      if (grouped[r] && grouped[r].length > 0) {
        txt += "[ " + r.toUpperCase() + " ]\n";
        grouped[r].sort((a, b) => {
          const nameA = a.split(" | ")[0].trim();
          const nameB = b.split(" | ")[0].trim();
          if (nameA < nameB) return -1;
          if (nameA > nameB) return 1;
          const kgA = parseFloat(a.split(" | ")[2].replace(" Kg", ""));
          const kgB = parseFloat(b.split(" | ")[2].replace(" Kg", ""));
          return kgB - kgA;
        });

        const maxDisplay = 20;
        const displayed = grouped[r].slice(0, maxDisplay);
        for (let j = 0; j < displayed.length; j++) {
          const parts = displayed[j].split(" | ");
          txt += "- " + parts[0].trim() + " (" + parts[2].trim() + ")\n";
        }
        if (grouped[r].length > maxDisplay) {
          txt += "... dan " + (grouped[r].length - maxDisplay) + " ikan lainnya.\n";
        }
        txt += "\n";
      }
    }
    return reply(txt.trim());
  }

  if (cmd === "sell") {
    if (!arg) return reply("Ketik .sell [rarity] atau .sell all untuk menjual ikan.\nContoh: .sell common, .sell all, .sell secret");

    const targetRarity = arg.toLowerCase();
    const newTas = [];
    let soldCount = 0;
    let earnedKoin = 0;

    for (let i = 0; i < p.tas.length; i++) {
      const item = p.tas[i];
      const parts = item.split(" | ");
      if (parts.length > 1) {
        const fName = parts[0].trim();
        const rStr = parts[1].replace("Rarity:", "").trim();
        let shouldSell = false;

        if (targetRarity === "all") {
          if (rStr !== "Secret" && fName.indexOf("Ruby") === -1) shouldSell = true;
        } else if (targetRarity === "ruby gemstone" || targetRarity === "ruby gamestone") {
          if (fName.indexOf("Ruby") !== -1 && fName.indexOf("MUTASI GEMSTONE") !== -1) shouldSell = true;
        } else if (targetRarity === "ruby") {
          if (fName.indexOf("Ruby") !== -1 && fName.indexOf("MUTASI GEMSTONE") === -1) shouldSell = true;
        } else if (targetRarity === "secret") {
          if (rStr === "Secret") shouldSell = true;
        } else {
          if (rStr.toLowerCase() === targetRarity && fName.indexOf("Ruby") === -1) shouldSell = true;
        }

        if (shouldSell) {
          soldCount++;
          earnedKoin += (rarityStats[rStr] ? rarityStats[rStr].koin : 100);
        } else {
          newTas.push(item);
        }
      } else {
        newTas.push(item);
      }
    }

    if (soldCount === 0) return reply("Tidak ada ikan yang cocok untuk dijual berdasarkan pencarianmu.");

    p.tas = newTas;
    p.koin += earnedKoin;
    p.misi.koinTerjual += earnedKoin;
    saveDB(db);
    return reply("Berhasil menjual " + soldCount + " ikan!\nKamu mendapatkan +" + earnedKoin + " Koin.\nSisa ikan di tas: " + p.tas.length + "\nTotal Koin sekarang: " + p.koin);
  }

  if (cmd === "trade") {
    if (!targetJid || !targetNum) {
      return reply("Tag user tujuan trade! Contoh: .trade @user secret\nBisa juga pakai nama ikan spesifik, contoh: .trade @user Putri Duyung");
    }
    if (targetNum === senderKey) return reply("Tidak bisa trade ke diri sendiri!");
    if (!fishitDB.users[targetNum]) return reply("User tersebut belum punya profil Fishit (belum pernah .fishit).");

    const tp = patchProfile(fishitDB.users[targetNum], "", targetNum);
    if (tp.tas.length >= 200) return reply("Tas @" + targetNum + " sudah penuh, tidak bisa menerima ikan.", [targetJid]);

    const cari = args.filter((a) => !a.startsWith("@")).join(" ").trim();
    if (!cari) return reply("Sebutkan ikan yang mau dikirim! Contoh: .trade @user Putri Duyung");
    const cariLower = cari.toLowerCase();

    let idx = -1;
    for (let i = 0; i < p.tas.length; i++) {
      const itemLower = p.tas[i].toLowerCase();
      const fName = p.tas[i].split(" | ")[0].trim().toLowerCase();
      if (fName.indexOf(cariLower) !== -1 || (cariLower === "secret" && itemLower.indexOf("rarity: secret") !== -1)) {
        idx = i;
        break;
      }
    }

    if (idx === -1) return reply("Ikan '" + cari + "' tidak ditemukan di tasmu. Cek .tas untuk lihat isi tasmu.");

    const item = p.tas.splice(idx, 1)[0];
    tp.tas.push(item);

    const fName = item.split(" | ")[0].trim();
    if (fName === "Putri Duyung") {
      if (typeof p.misi.duyungTerkirim !== "number" || isNaN(p.misi.duyungTerkirim)) p.misi.duyungTerkirim = 0;
      p.misi.duyungTerkirim += 1;
    }

    saveDB(db);
    return reply("Berhasil mengirim " + fName + " ke @" + targetNum + "!\nSisa ikan di tasmu: " + p.tas.length, [targetJid]);
  }
}

module.exports = {
  FISHIT_COMMANDS,
  handleFishitCommands
};
