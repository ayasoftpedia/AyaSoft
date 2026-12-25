const fb = require("./feedback");
async function handleSearchCommands(sock, msg, command, args, ctxInfo) {
  const { jid } = ctxInfo;
  const reply = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, { quoted: msg });
  const q = args.join(" ").trim();

  switch (command) {
    case "google": {
      const q = args.join(" ").trim();
      if (!q) return reply("Masukkan kata kunci pencarian. Contoh: .google sejarah Indonesia");
      try {
        const [ddgRes, wikiRes] = await Promise.all([
          fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`).then((r) => r.json()).catch(() => null),
          fetch(`https://id.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=5&format=json`).then((r) => r.json()).catch(() => null)
        ]);
        const results = [];
        if (ddgRes?.Abstract) {
          results.push(`*${ddgRes.Heading || q}*\n${ddgRes.Abstract.slice(0, 300)}\n${ddgRes.AbstractURL || ""}`.trim());
        }
        if (Array.isArray(ddgRes?.RelatedTopics)) {
          for (const t of ddgRes.RelatedTopics.slice(0, 4)) {
            if (t?.Text && t?.FirstURL) {
              results.push(`• ${t.Text.slice(0, 140)}\n  ${t.FirstURL}`);
            }
          }
        }
        if (Array.isArray(wikiRes) && Array.isArray(wikiRes[1])) {
          for (let i = 0; i < wikiRes[1].length && results.length < 6; i++) {
            const title = wikiRes[1][i];
            const link = wikiRes[3]?.[i] || "";
            if (title && link) results.push(`• *${title}*\n  ${link}`);
          }
        }
        if (!results.length) {
          return reply(`Tidak ditemukan hasil untuk *${q}*.\nhttps://www.google.com/search?q=${encodeURIComponent(q)}`);
        }
        return reply(`*Hasil Pencarian: ${q}*\n\n${results.slice(0, 6).join("\n\n")}`);
      } catch (err) {
        console.error("[GOOGLE]", err.message);
        return reply(fb.error);
      }
    }

    case "alkitab": {
      if (!q) return reply("Masukkan kitab & pasal. Contoh: alkitab John 3:16");
      try {
        const res = await fetch(`https://bible-api.com/${encodeURIComponent(q)}`);
        const d = await res.json();
        if (!d?.text) return reply("Ayat tidak ditemukan. Gunakan format seperti John 3:16.");
        return reply(`*${d.reference}*\n\n${d.text.trim()}`);
      } catch {
        return reply(fb.error);
      }
    }

    case "alquranaudio": {
      const no = parseInt(args[0], 10);
      if (!no || no < 1 || no > 114) {
        return reply("Masukkan nomor surah (1–114). Contoh: alquranaudio 1 (Al-Fatihah)");
      }
      try {
        const res = await fetch(`https://equran.id/api/v2/surat/${no}`);
        const d = (await res.json())?.data;
        if (!d) return reply("Surah tidak ditemukan.");
        const audioUrl = d.audioFull?.["05"] || d.audioFull?.["01"] || Object.values(d.audioFull || {})[0];
        await reply(
          `*QS. ${d.namaLatin} (${d.nama})*\n` +
          `• Arti  : ${d.arti}\n` +
          `• Ayat  : ${d.jumlahAyat}\n` +
          `• Turun : ${d.tempatTurun}`
        );
        if (audioUrl) {
          await sock.sendMessage(
            jid,
            { audio: { url: audioUrl }, mimetype: "audio/mpeg", fileName: `${d.namaLatin}.mp3` },
            { quoted: msg }
          );
        }
      } catch {
        return reply(fb.error);
      }
      return true;
    }

    case "artinama": {
      if (!q) return reply("Masukkan nama. Contoh: artinama Satya");
      const traits = [
        "cerdas, tegas, dan dapat dipercaya",
        "kreatif, ramah, dan mudah bergaul",
        "tenang, bijaksana, dan punya jiwa pemimpin",
        "pekerja keras, setia, dan penuh semangat",
        "berwawasan luas, jujur, dan peduli sesama"
      ];
      const idx = q.split("").reduce((a, c) => a + c.charCodeAt(0), 0) % traits.length;
      return reply(`*Arti Nama: ${q}*\nMelambangkan pribadi yang ${traits[idx]}.`);
    }

    case "brainly": {
      if (!q) return reply("Masukkan pertanyaan atau topik. Contoh: brainly fotosintesis");
      try {
        const res = await fetch(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`);
        const d = await res.json();
        if (!d?.extract) return reply(`Penjelasan untuk "${q}" tidak ditemukan. Coba kata kunci yang lebih singkat.`);
        return reply(`*${d.title}*\n\n${d.extract}`);
      } catch {
        return reply(fb.error);
      }
    }

    case "ipchecker": {
      if (!q) return reply("Masukkan IP atau domain. Contoh: ipchecker 8.8.8.8");
      try {
        const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(q)}`);
        const d = await res.json();
        if (d.status !== "success") return reply("IP atau domain tidak valid.");
        return reply(
          `*IP Checker*\n` +
          `• Query    : ${d.query}\n` +
          `• Negara   : ${d.country} (${d.countryCode})\n` +
          `• Wilayah  : ${d.regionName}, ${d.city}\n` +
          `• ISP      : ${d.isp}\n` +
          `• Timezone : ${d.timezone}`
        );
      } catch {
        return reply(fb.error);
      }
    }

    case "jadwalshalat": {
      const city = q || "Jakarta";
      try {
        const url = `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=Indonesia&method=20`;
        const res = await fetch(url);
        const d = (await res.json())?.data;
        if (!d?.timings) return reply(`Jadwal shalat untuk kota "${city}" tidak ditemukan.`);
        const t = d.timings;
        return reply(
          `*Jadwal Shalat — ${city}*\n` +
          `_${d.date?.readable || ""}_\n\n` +
          `• Subuh   : ${t.Fajr}\n` +
          `• Dzuhur  : ${t.Dhuhr}\n` +
          `• Ashar   : ${t.Asr}\n` +
          `• Maghrib : ${t.Maghrib}\n` +
          `• Isya    : ${t.Isha}`
        );
      } catch {
        return reply(fb.error);
      }
    }

    case "lirik": {
      if (!q) return reply("Masukkan judul lagu. Contoh: lirik Nina Feast");
      try {
        const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
        const list = await res.json();
        const best = Array.isArray(list) ? list.find((x) => x.plainLyrics) : null;
        if (!best) return reply(`Lirik untuk "${q}" tidak ditemukan.`);
        const lyrics = best.plainLyrics.slice(0, 3500);
        return reply(`*${best.trackName}* — ${best.artistName}\n\n${lyrics}`);
      } catch {
        return reply(fb.error);
      }
    }

    default:
      return false;
  }
}

const SEARCH_COMMANDS = new Set([
  "alkitab", "google", "alquranaudio", "artinama", "brainly", "ipchecker", "jadwalshalat", "lirik"
]);

module.exports = { SEARCH_COMMANDS, handleSearchCommands };
