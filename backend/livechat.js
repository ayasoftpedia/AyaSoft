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
  data[id].unansweredCount = 0;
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
      if (!data[id]) data[id] = { id, name: cleanName, unansweredCount: 0, messages: [] };
      const count = Number(data[id].unansweredCount || 0);
      if (count >= 2) {
        return res.status(429).json({
          error: "Batas maksimal 2 pesan tercapai. Mohon tunggu balasan admin terlebih dahulu.",
          sid: id,
          messages: data[id].messages,
        });
      }

      data[id].name = cleanName;
      data[id].unansweredCount = count + 1;
      data[id].messages.push({ by: "user", text: cleanText, at: Date.now() });
      saveAll(data);

      sendWaNotif(
        `💬 LIVE CHAT WEB\nID: ${id}\nNama: ${cleanName}\nPesan: ${cleanText}\n\n_Reply pesan ini di WhatsApp untuk membalas pengunjung._`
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
