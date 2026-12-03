// Kelompok 4 command tombol dan template.
// Format:
//   !createbutton teks | label1 | label2 | label3        (maks. 3 tombol balas cepat)
//   !createfullbutton teks | footer | label1 | label2     (dengan footer)
//   !createlist judul | teks | item1 | item2 ...          (daftar pilihan, maks. 10)
//   !createtemplate teks | footer | label | https://url  (tombol tautan)
//   !testbutton                                            (contoh tombol)
// Catatan: WhatsApp membatasi tampilan tombol untuk sebagian akun. Jika tidak tampil, itu batasan dari WhatsApp.
const ACTIONS = new Set(["createbutton", "createfullbutton", "createlist", "createtemplate", "testbutton"]);

const parts = (args) => args.join(" ").split("|").map((s) => s.trim());

async function run({ sock, jid, m, name, args, say }) {
  if (name === "testbutton") {
    return sock.sendMessage(jid, {
      text: "Contoh tombol",
      footer: "AyaSoft",
      buttons: [{ buttonId: "test-1", buttonText: { displayText: "Tombol 1" }, type: 1 }, { buttonId: "test-2", buttonText: { displayText: "Tombol 2" }, type: 1 }],
      headerType: 1,
    }, { quoted: m });
  }

  if (name === "createbutton" || name === "createfullbutton") {
    const p = parts(args);
    const full = name === "createfullbutton";
    const text = p[0];
    const footer = full ? p[1] : undefined;
    const labels = (full ? p.slice(2) : p.slice(1)).filter(Boolean).slice(0, 3);
    if (!text || !labels.length) return say(`Format: !${name} teks ${full ? "| footer " : ""}| label1 | label2`);
    const buttons = labels.map((l, i) => ({ buttonId: `btn-${i + 1}-${l.slice(0, 20)}`, buttonText: { displayText: l.slice(0, 25) }, type: 1 }));
    return sock.sendMessage(jid, { text, footer, buttons, headerType: 1 }, { quoted: m });
  }

  if (name === "createlist") {
    const p = parts(args);
    const [title, text, ...items] = p;
    const rows = items.filter(Boolean).slice(0, 10).map((t, i) => ({ title: t.slice(0, 24), rowId: `list-${i + 1}`, description: "" }));
    if (!title || !text || !rows.length) return say("Format: !createlist judul | teks | item1 | item2");
    return sock.sendMessage(jid, {
      text,
      title,
      buttonText: "Pilih",
      sections: [{ title: "Pilihan", rows }],
      listType: 1,
    }, { quoted: m });
  }

  if (name === "createtemplate") {
    const p = parts(args);
    const [text, footer, label, url] = p;
    if (!text || !label || !url || !/^https?:\/\//i.test(url)) return say("Format: !createtemplate teks | footer | label | https://url");
    return sock.sendMessage(jid, {
      text,
      footer: footer || undefined,
      templateButtons: [{ index: 1, urlButton: { displayText: label.slice(0, 25), url } }],
    }, { quoted: m });
  }
}

module.exports = { ACTIONS, run };
