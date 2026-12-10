const fs = require("fs");
const path = require("path");
const { sendWaNotif } = require("./wanotif");

const DATA_FILE = path.join(__dirname, "livechat-data.json");

function loadAll() {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}

function saveAll(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch {}
}

function addReplyFromWa(sid, text) {
  const id = String(sid || "").trim().toUpperCase();
  const msg = String(text || "").trim();
  if (!id || !msg) return false;
  const data = loadAll();
  if (!data[id]) return false;
  data[id].messages.push({ by: "admin", text: msg, at: Date.now() });
  saveAll(data);
  return true;
}

function mount(app) {
  app.post("/api/livechat/send", async (req, res) => {
    try {
      const { sid, name, text } = req.body || {};
      const cleanText = String(text || "").trim();
      if (!cleanText) return res.status(400).json({ error: "Pesan tidak boleh kosong." });
      const cleanName = String(name || "Pengunjung").trim().slice(0, 40);
      const id = String(sid || ("LC-" + Math.random().toString(36).slice(2, 6).toUpperCase())).toUpperCase();

      const data = loadAll();
      if (!data[id]) data[id] = { id, name: cleanName, messages: [] };
      data[id].name = cleanName;
      data[id].messages.push({ by: "user", text: cleanText, at: Date.now() });
      saveAll(data);

      sendWaNotif(
        `*[LiveChat CS]*\n• ID: ${id}\n• Nama: ${cleanName}\n• Pesan: ${cleanText}\n\nBalas dari WA:\n.balascs ${id} <pesan balasan>`
      ).catch(() => {});

      res.json({ ok: true, sid: id, messages: data[id].messages });
    } catch {
      res.status(500).json({ error: "Gagal mengirim pesan." });
    }
  });

  app.get("/api/livechat/messages", (req, res) => {
    const id = String(req.query.sid || "").trim().toUpperCase();
    if (!id) return res.json({ messages: [] });
    const data = loadAll();
    res.json({ messages: data[id]?.messages || [] });
  });
}

module.exports = { mount, addReplyFromWa };
