const fb = require("./feedback");
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const KHODAM = [
  "Macan Putih", "Naga Langit", "Kucing Oren", "Harimau Sumatra", "Elang Hitam",
  "Kulkas 2 Pintu", "Kipas Angin Cosmos", "Sapu Lidi Sakti", "Tutup Panci", "Raja Tuyul",
  "Kura-Kura Ninja", "Buaya Darat", "Garuda Emas", "Serigala Malam", "Bebek Karet",
  "Pecel Lele", "Kompor Gas", "Sendal Jepit", "Batu Akik", "Hantu WiFi Lemot"
];

const FAKTA = [
  "Madu alami tidak pernah basi meskipun disimpan ribuan tahun.",
  "Gurita memiliki tiga jantung dan darah berwarna biru.",
  "Pisang secara botani termasuk buah beri, sedangkan stroberi bukan.",
  "Satu hari di planet Venus lebih lama daripada satu tahunnya.",
  "Sidik jari koala sangat mirip dengan sidik jari manusia.",
  "Hiu sudah ada di Bumi lebih lama daripada pohon.",
  "Otak manusia menghasilkan listrik cukup untuk menyalakan lampu LED kecil.",
  "Suara bebek tidak memantul gema di ruang terbuka biasa karena karakteristik akustiknya."
];

const BIJAK = [
  "Mulai saja dulu. Kesempurnaan datang dari proses, bukan dari menunggu.",
  "Konsistensi kecil setiap hari mengalahkan semangat besar yang cuma sesekali.",
  "Jangan bandingkan bab 1 hidupmu dengan bab 20 orang lain.",
  "Fokus pada hal yang bisa kamu kendalikan, lepaskan sisanya.",
  "Kesalahan adalah data, bukan vonis akhir.",
  "Waktu terbaik menanam pohon adalah 10 tahun lalu; waktu terbaik kedua adalah hari ini."
];

const PANTUN = [
  "Jalan-jalan ke kota Blitar,\nJangan lupa membeli sukun.\nKalau ingin jadi pintar,\nBelajarlah dengan tekun.",
  "Beli mangga di pasar baru,\nDimakan enak bersama ketan.\nJangan suka menunda waktu,\nNanti menyesal di kemudian.",
  "Pagi-pagi minum jamu,\nDitemani roti dan selai.\nKalau kerja jangan ragu,\nSupaya cepat selesai.",
  "Ke kebun memetik melati,\nHarum baunya sampai ke taman.\nJaga lisan dan juga hati,\nSupaya hidup terasa nyaman."
];

const PUISI = [
  "*Senja yang Singkat*\n\nLangit jingga tak pernah berjanji lama,\nIa hanya singgah, menenangkan mata,\nLalu memberi ruang bagi malam\nAgar esok kita belajar percaya lagi pada cahaya.",
  "*Langkah Kecil*\n\nTak perlu berlari jika napas belum sampai,\nSatu langkah hari ini tetap lebih jauh\nDari seribu rencana yang hanya diam di kepala."
];

const APAKAH = ["Ya, tentu saja.", "Bisa jadi.", "Kemungkinan besar iya.", "Sepertinya tidak.", "Coba tanya lagi nanti.", "Sangat mungkin."];
const KAPANKAH = ["Hari ini juga.", "Besok.", "Minggu depan.", "Bulan depan.", "Tahun ini.", "Sebentar lagi.", "Masih lama."];

function toAlay(str) {
  const map = { a: "4", e: "3", i: "1", o: "0", s: "5", g: "9", t: "7" };
  return str.split("").map((ch, idx) => {
    const low = ch.toLowerCase();
    if (map[low] && Math.random() < 0.45) return map[low];
    return idx % 2 === 0 ? ch.toUpperCase() : ch.toLowerCase();
  }).join("");
}

async function handleRandomCommands(sock, msg, command, args, ctxInfo) {
  const { jid } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const q = args.join(" ").trim();

  switch (command) {
    case "alay": {
      if (!q) return reply("Masukkan teks. Contoh: `alay halo semua`");
      return reply(toAlay(q));
    }
    case "apakah": {
      if (!q) return reply("Masukkan pertanyaan. Contoh: `apakah hari ini hujan?`");
      return reply(`*Pertanyaan:* ${q}\n*Jawaban:* ${pick(APAKAH)}`);
    }
    case "kapankah": {
      if (!q) return reply("Masukkan pertanyaan. Contoh: `kapankah aku kaya?`");
      return reply(`*Pertanyaan:* ${q}\n*Jawaban:* ${pick(KAPANKAH)}`);
    }
    case "cekkhodam": {
      const name = q || msg.pushName || "Kamu";
      return reply(`*Cek Khodam*\n• Nama   : ${name}\n• Khodam : *${pick(KHODAM)}*`);
    }
    case "faktaunik": return reply(`*Fakta Unik*\n${pick(FAKTA)}`);
    case "katabijak": return reply(`*Kata Bijak*\n"${pick(BIJAK)}"`);
    case "pantun": return reply(pick(PANTUN));
    case "puisi": return reply(pick(PUISI));
    case "randomnumber": {
      const max = parseInt(args[0], 10) || 100;
      const n = Math.floor(Math.random() * Math.max(1, max)) + 1;
      return reply(`Angka acak (1–${max}): *${n}*`);
    }
    case "rate": {
      if (!q) return reply("Masukkan sesuatu untuk dinilai. Contoh: `rate kegantenganku`");
      const score = Math.floor(Math.random() * 101);
      return reply(`*Rating*\n• Target : ${q}\n• Nilai  : *${score}/100*`);
    }
    case "randomanime": {
      try {
        const res = await fetch("https://api.waifu.pics/sfw/waifu");
        const data = await res.json();
        if (!data?.url) throw new Error("No image");
        await sock.sendMessage(jid, { image: { url: data.url }, caption: "Random Anime" }, { quoted: msg });
      } catch {
        await reply(fb.error);
      }
      return true;
    }
    case "jadian":
    case "randomtag":
    case "siapakah": {
      if (!jid.endsWith("@g.us")) return reply(fb.groupOnly);
      const meta = await sock.groupMetadata(jid);
      const ids = meta.participants.map((p) => p.id);
      if (command === "jadian") {
        if (ids.length < 2) return reply("Anggota grup minimal 2 orang.");
        const a = pick(ids);
        let b = pick(ids);
        while (b === a) b = pick(ids);
        return reply(`Pasangan acak hari ini:\n@${a.split("@")[0]} ❤️ @${b.split("@")[0]}`, { mentions: [a, b] });
      }
      const chosen = pick(ids);
      if (command === "siapakah") {
        const ask = q ? `*${q}*\n→ ` : "";
        return reply(`${ask}@${chosen.split("@")[0]}`, { mentions: [chosen] });
      }
      return reply(`Terpilih secara acak: @${chosen.split("@")[0]}`, { mentions: [chosen] });
    }
    default:
      return false;
  }
}

const RANDOM_COMMANDS = new Set([
  "alay", "apakah", "cekkhodam", "faktaunik", "jadian", "kapankah", "katabijak",
  "pantun", "puisi", "randomanime", "randomnumber", "randomtag", "rate", "siapakah"
]);

module.exports = { RANDOM_COMMANDS, handleRandomCommands };
