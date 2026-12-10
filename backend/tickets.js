// Tiket support: user membuat tiket & membalas, admin membalas dari panel admin.
// Data disimpan di data/tickets.json. Status: open (menunggu admin), answered (sudah dibalas admin), closed.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const CATEGORIES = { bug: "Bug", fitur: "Fitur", lainnya: "Lainnya" };
// Nama kategori lama tetap dikenali supaya tiket lama tidak rusak.
const LEGACY_CATEGORIES = { umum: "Umum", pembayaran: "Pembayaran", bot: "Bot / Teknis", akun: "Akun", saran: "Saran" };
const PRIORITIES = { rendah: "Rendah", sedang: "Sedang", tinggi: "Tinggi" };
const MAX_OPEN_PER_USER = 3;
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_MESSAGES = 200;
const SUBJECT_MAX = 100;
const TEXT_MAX = 2000;

module.exports = function mountTickets(app, admin, { auth, DATA_DIR, audit }) {
  const FILE = path.join(DATA_DIR, "tickets.json");
  let db;
  try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { db = {}; }
  if (!Array.isArray(db.tickets)) db.tickets = [];
  const FILES_DIR = path.join(DATA_DIR, "ticket-files");
  try { fs.mkdirSync(FILES_DIR, { recursive: true }); } catch {}
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES, fields: 10 } });
  // Terima multipart (dengan gambar) maupun JSON biasa; error multer jadi pesan yang ramah.
  const uploadImages = (req, res, next) => upload.array("images", MAX_IMAGES)(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === "LIMIT_FILE_SIZE" ? "Ukuran gambar maksimal 5 MB per file."
      : (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") ? `Maksimal ${MAX_IMAGES} gambar.` : "Gagal mengunggah lampiran.";
    res.status(400).json({ error: msg });
  });
  // Cek isi file (magic bytes), bukan hanya ekstensi/mimetype dari klien.
  const sniff = (b) => {
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
    return "";
  };
  const saveImages = (files) => {
    const out = [];
    for (const f of files || []) {
      const ext = sniff(f.buffer);
      if (!ext) throw new Error("Lampiran harus berupa gambar JPG atau PNG.");
      const id = crypto.randomBytes(12).toString("hex") + "." + ext;
      fs.writeFileSync(path.join(FILES_DIR, id), f.buffer);
      out.push({ id, name: clip(path.basename(f.originalname || "gambar." + ext), 80), size: f.size });
    }
    return out;
  };
  const dropImages = (list) => { for (const i of list || []) { try { fs.unlinkSync(path.join(FILES_DIR, i.id)); } catch {} } };
  const sendImage = (res, name) => {
    if (!/^[a-f0-9]{24}\.(png|jpg)$/.test(name)) return res.status(404).end();
    const fp = path.join(FILES_DIR, name);
    if (!fs.existsSync(fp)) return res.status(404).end();
    res.set({ "Content-Type": name.endsWith(".png") ? "image/png" : "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400" });
    res.sendFile(fp);
  };
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error("[tickets] gagal simpan:", e.message); } };
  const newId = () => "TKT-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();
  const clip = (s, n) => String(s == null ? "" : s).replace(/\r\n/g, "\n").trim().slice(0, n);

  const summary = (t) => {
    const last = t.messages[t.messages.length - 1] || {};
    return {
      id: t.id, subject: t.subject, category: t.category, categoryName: CATEGORIES[t.category] || LEGACY_CATEGORIES[t.category] || t.category,
      priority: t.priority || "sedang", priorityName: PRIORITIES[t.priority] || PRIORITIES.sedang, status: t.status,
      email: t.email, name: t.name, createdAt: t.createdAt, updatedAt: t.updatedAt, count: t.messages.length,
      lastBy: last.by || "", preview: clip(last.text, 90), userUnread: !!t.userUnread, adminUnread: !!t.adminUnread,
    };
  };
  const full = (t) => ({ ...summary(t), messages: t.messages });
  const mine = (req) => db.tickets.find((t) => t.id === req.params.id && t.userId === req.userId);

  // ----- User -----
  app.get("/api/tickets", auth.requireAuth, (req, res) => {
    const list = db.tickets.filter((t) => t.userId === req.userId).sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ tickets: list.map(summary), categories: CATEGORIES, priorities: PRIORITIES, maxOpen: MAX_OPEN_PER_USER, openCount: list.filter((t) => t.status !== "closed").length });
  });

  // Notifikasi: tiket yang dibalas admin dan belum dibuka user.
  app.get("/api/tickets/unread", auth.requireAuth, (req, res) => {
    const items = db.tickets.filter((t) => t.userId === req.userId && t.userUnread && t.status !== "closed")
      .sort((a, b) => b.updatedAt - a.updatedAt).map((t) => ({ id: t.id, subject: t.subject, at: t.updatedAt }));
    res.json({ count: items.length, items: items.slice(0, 10) });
  });

  // Gambar lampiran (hanya pemilik tiket yang boleh melihat).
  app.get("/api/tickets/file/:name", auth.requireAuth, (req, res) => {
    const name = String(req.params.name || "");
    const owns = db.tickets.some((t) => t.userId === req.userId && t.messages.some((m) => (m.images || []).some((i) => i.id === name)));
    if (!owns) return res.status(404).end();
    sendImage(res, name);
  });

  app.post("/api/tickets", auth.requireAuth, uploadImages, (req, res) => {
    const subject = clip(req.body?.subject, SUBJECT_MAX);
    const text = clip(req.body?.message, TEXT_MAX);
    const category = CATEGORIES[req.body?.category] ? req.body.category : "lainnya";
    const priority = PRIORITIES[req.body?.priority] ? req.body.priority : "sedang";
    if (subject.length < 3) return res.status(400).json({ error: "Judul tiket minimal 3 karakter." });
    if (text.length < 5) return res.status(400).json({ error: "Isi pesan minimal 5 karakter." });
    const open = db.tickets.filter((t) => t.userId === req.userId && t.status !== "closed").length;
    if (open >= MAX_OPEN_PER_USER) return res.status(429).json({ error: `Maksimal ${MAX_OPEN_PER_USER} tiket aktif. Tutup tiket yang sudah selesai dulu.` });
    let images;
    try { images = saveImages(req.files); } catch (e) { return res.status(400).json({ error: e.message }); }
    const u = auth.findUserById(req.userId);
    const now = Date.now();
    const t = {
      id: newId(), userId: req.userId, email: u?.email || "", name: u?.name || "", subject, category, priority, status: "open",
      createdAt: now, updatedAt: now, userUnread: false, adminUnread: true, messages: [{ by: "user", name: u?.name || "Kamu", text, at: now, ...(images.length ? { images } : {}) }],
    };
    db.tickets.push(t);
    save();
    try {
      require("./wanotif").sendWaNotif(
        `*[Tiket Baru]*\n• ID: ${t.id}\n• User: ${t.name || t.email}\n• Subjek: ${t.subject}\n• Kategori: ${t.category}`
      );
    } catch {}
    res.json({ ticket: full(t) });
  });

  app.get("/api/tickets/:id", auth.requireAuth, (req, res) => {
    const t = mine(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    if (t.userUnread) { t.userUnread = false; save(); }
    res.json({ ticket: full(t) });
  });

  app.post("/api/tickets/:id/reply", auth.requireAuth, (req, res) => {
    const t = mine(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    if (t.status === "closed") return res.status(400).json({ error: "Tiket sudah ditutup." });
    const text = clip(req.body?.message, TEXT_MAX);
    if (text.length < 2) return res.status(400).json({ error: "Pesan terlalu pendek." });
    if (t.messages.length >= MAX_MESSAGES) return res.status(400).json({ error: "Percakapan terlalu panjang. Buat tiket baru." });
    const u = auth.findUserById(req.userId);
    t.messages.push({ by: "user", name: u?.name || "Kamu", text, at: Date.now() });
    t.status = "open";
    t.adminUnread = true;
    t.userUnread = false;
    t.updatedAt = Date.now();
    save();
    res.json({ ticket: full(t) });
  });

  app.post("/api/tickets/:id/close", auth.requireAuth, (req, res) => {
    const t = mine(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    t.status = "closed";
    t.updatedAt = Date.now();
    save();
    res.json({ ticket: full(t) });
  });

  // ----- Admin -----
  const find = (req) => db.tickets.find((t) => t.id === req.params.id);
  admin.get("/tickets", (req, res) => {
    const st = String(req.query.status || "");
    let list = db.tickets.slice().sort((a, b) => b.updatedAt - a.updatedAt);
    if (st) list = list.filter((t) => t.status === st);
    res.json({
      tickets: list.slice(0, 300).map(summary),
      counts: {
        open: db.tickets.filter((t) => t.status === "open").length,
        answered: db.tickets.filter((t) => t.status === "answered").length,
        closed: db.tickets.filter((t) => t.status === "closed").length,
        total: db.tickets.length,
        unread: db.tickets.filter((t) => t.adminUnread && t.status !== "closed").length,
      },
    });
  });
  admin.get("/tickets/file/:name", (req, res) => sendImage(res, String(req.params.name || "")));
  admin.get("/tickets/unread", (_req, res) => {
    const items = db.tickets.filter((t) => t.adminUnread && t.status !== "closed")
      .sort((a, b) => b.updatedAt - a.updatedAt).map((t) => ({ id: t.id, subject: t.subject, email: t.email, at: t.updatedAt }));
    res.json({ count: items.length, items: items.slice(0, 10) });
  });
  admin.get("/tickets/:id", (req, res) => {
    const t = find(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    if (t.adminUnread) { t.adminUnread = false; save(); }
    res.json({ ticket: full(t) });
  });
  admin.post("/tickets/:id/reply", (req, res) => {
    const t = find(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    const text = clip(req.body?.message, TEXT_MAX);
    if (text.length < 2) return res.status(400).json({ error: "Balasan terlalu pendek." });
    if (t.messages.length >= MAX_MESSAGES) return res.status(400).json({ error: "Percakapan terlalu panjang." });
    t.messages.push({ by: "admin", name: auth.findUserById(req.userId)?.name || "Admin", text, at: Date.now() });
    t.status = "answered";
    t.userUnread = true;
    t.adminUnread = false;
    t.updatedAt = Date.now();
    save();
    audit(req, "balas-tiket", `${t.id} ${t.email}`);
    res.json({ ticket: full(t) });
  });
  admin.post("/tickets/:id/status", (req, res) => {
    const t = find(req);
    if (!t) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    const st = String(req.body?.status || "");
    if (!["open", "answered", "closed"].includes(st)) return res.status(400).json({ error: "Status tidak valid." });
    t.status = st;
    t.updatedAt = Date.now();
    save();
    audit(req, st === "closed" ? "tutup-tiket" : "ubah-status-tiket", `${t.id} -> ${st}`);
    res.json({ ticket: full(t) });
  });
  admin.delete("/tickets/:id", (req, res) => {
    const i = db.tickets.findIndex((t) => t.id === req.params.id);
    if (i < 0) return res.status(404).json({ error: "Tiket tidak ditemukan." });
    const [t] = db.tickets.splice(i, 1);
    t.messages.forEach((m) => dropImages(m.images));
    save();
    audit(req, "hapus-tiket", `${t.id} ${t.email}`);
    res.json({ ok: true });
  });
};
