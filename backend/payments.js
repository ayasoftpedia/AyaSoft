// Paket & pesanan: user membuat pesanan, admin menyetujui -> masa aktif otomatis bertambah.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const DAY = 24 * 60 * 60 * 1000;
const ORDER_TTL = 30 * 60 * 1000; // pesanan berlaku 30 menit untuk auto-approve
// Terimanta API (QRIS charge). Aktif jika TERIMANTA_API_KEY (paysk_...) diisi.
// Kunci paysk_test_... = sandbox (tanpa uang sungguhan), paysk_... = live.
function crc16ccitt(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function toDynamicQris(staticQris, amount) {
  let qris = String(staticQris || "").trim();
  if (!qris || qris.length < 20) return "";
  qris = qris.slice(0, -4).replace("010211", "010212");
  const amtStr = String(Math.max(1, Math.round(Number(amount) || 0)));
  const tag54 = "54" + String(amtStr.length).padStart(2, "0") + amtStr;
  const idx = qris.indexOf("5802ID");
  if (idx === -1) return "";
  const body = qris.slice(0, idx) + tag54 + qris.slice(idx);
  return body + crc16ccitt(body);
}

function getStaticQris(dataDir) {
  try {
    const dir = dataDir || process.env.DATA_DIR || path.join(__dirname, "..", "ayasoft-data");
    const f = path.join(dir, "qris-dinamis.json");
    if (fs.existsSync(f)) {
      const d = JSON.parse(fs.readFileSync(f, "utf8"));
      if (d && d.staticQris) return String(d.staticQris).trim();
    }
  } catch {}
  return "";
}

const TM = { base: "https://terimanta.ashari.tech", key: process.env.TERIMANTA_API_KEY || "", whsec: process.env.TERIMANTA_WEBHOOK_SECRET || "" };
const terimantaOn = () => !!TM.key;
const terimantaSandbox = () => TM.key.startsWith("paysk_test_");

const PLATFORMS = ["whatsapp", "telegram", "discord"];
const PLATFORM_NAME = { whatsapp: "WhatsApp", telegram: "Telegram", discord: "Discord" };
const planSet = (platform, prefix) => [
  { id: `${prefix}nitro-30`, platform, name: `${PLATFORM_NAME[platform]} Nitro 30 days`, desc: `Bot ${PLATFORM_NAME[platform]} aktif 30 hari, lebih hemat!`, price: 85000, unit: "30 hari", days: 30, popular: true, save: 15000 },
  { id: `${prefix}nitro-15`, platform, name: `${PLATFORM_NAME[platform]} Nitro 15 days`, desc: `Bot ${PLATFORM_NAME[platform]} aktif 15 hari`, price: 50000, unit: "15 hari", days: 15, popular: false },
];
const DEFAULTS = {
  // Tiap platform (WhatsApp, Telegram, Discord) dibeli terpisah. ID paket WhatsApp tetap "nitro-30"/"nitro-15" agar pesanan lama valid.
  plans: [...planSet("whatsapp", ""), ...planSet("telegram", "tg-"), ...planSet("discord", "dc-")],
  settings: { wa: "", payInfo: "", qrisUrl: "", webhookToken: "" },
  discount: { enabled: false, label: "Promo Spesial", percent: 0, endsAt: 0 },
  vouchers: [],
  orders: [],
};

// Hemat dihitung otomatis: 2× paket 15 hari dikurangi paket 30 hari (per platform). Tidak bisa diisi manual.
const withSave = (list) => list.map((p) => {
  const half = list.find((x) => x.platform === p.platform && Number(x.days) === 15);
  const save = Number(p.days) === 30 && half ? Math.max(0, 2 * Number(half.price) - Number(p.price)) : 0;
  return { ...p, save };
});

module.exports = function mountPayments(app, admin, { auth, DATA_DIR, audit, adminView }) {
  // Kunci Terimanta: environment variable diutamakan. Kalau tidak ada, dibaca dari data/terimanta.json
  // berisi {"apiKey":"paysk_...","webhookSecret":"whsec_..."}.
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "terimanta.json"), "utf8"));
    if (!TM.key && cfg.apiKey) TM.key = String(cfg.apiKey).trim();
    if (!TM.whsec && cfg.webhookSecret) TM.whsec = String(cfg.webhookSecret).trim();
  } catch (_) {}
  const FILE = path.join(DATA_DIR, "payments.json");
  let db;
  try { db = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch { db = JSON.parse(JSON.stringify(DEFAULTS)); }
  // Migrasi: paket lama tanpa platform = WhatsApp. Platform yang belum punya paket diberi paket bawaan.
  for (const p of db.plans) if (!PLATFORMS.includes(p.platform)) p.platform = "whatsapp";
  // Paket bawaan tiap platform hanya diisi sekali (dicatat di db.seeded). Jika admin menghapus semua paket
  // suatu platform, paket itu tidak kembali saat server restart.
  const seeded = Array.isArray(db.seeded) ? db.seeded : [];
  for (const pf of PLATFORMS) {
    if (seeded.includes(pf)) continue;
    if (!db.plans.some((p) => p.platform === pf)) db.plans.push(...planSet(pf, pf === "whatsapp" ? "" : pf === "telegram" ? "tg-" : "dc-").filter((np) => !db.plans.some((x) => x.id === np.id)));
  }
  db.seeded = PLATFORMS.slice();
  db.plans = withSave(db.plans);
  for (const o of db.orders) if (!PLATFORMS.includes(o.platform)) o.platform = "whatsapp";
  if (db.settings.qrisUrl === undefined) db.settings.qrisUrl = "/qris.jpg";
  if (!db.settings.webhookToken) db.settings.webhookToken = crypto.randomBytes(24).toString("hex");
  if (!db.discount || typeof db.discount !== "object") db.discount = { enabled: false, label: "Promo Spesial", percent: 0, endsAt: 0 };
  if (!Array.isArray(db.vouchers)) db.vouchers = [];
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error("[payments] gagal simpan:", e.message); } };
  save();
  const newId = () => "ORD-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();

  // ----- Diskon promo & kode voucher -----
  function getActiveDiscount(now = Date.now()) {
    const d = db.discount;
    if (!d || !d.enabled) return null;
    const pct = Number(d.percent);
    if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return null;
    if (d.endsAt && Number(d.endsAt) <= now) return null;
    return { enabled: true, label: String(d.label || "Promo Diskon"), percent: pct, endsAt: Number(d.endsAt || 0) };
  }
  function findValidVoucher(code, now = Date.now()) {
    const norm = String(code || "").trim().toUpperCase();
    if (!norm) return { voucher: null };
    const v = db.vouchers.find((x) => String(x.code || "").toUpperCase() === norm);
    if (!v || v.active === false) return { error: "Kode voucher tidak ditemukan atau tidak aktif." };
    if (v.endsAt && Number(v.endsAt) <= now) return { error: "Kode voucher sudah kedaluwarsa." };
    if (v.maxUses && Number(v.used || 0) >= Number(v.maxUses)) return { error: "Kuota kode voucher sudah habis." };
    return { voucher: v };
  }
  function calcPricing(plan, voucherCode, qtyRaw = 1, now = Date.now()) {
    const qty = Math.max(1, Math.min(12, Math.floor(Number(qtyRaw) || 1)));
    const unitOrig = Number(plan.price);
    const orig = unitOrig * qty;
    const disc = getActiveDiscount(now);
    const unitAfterPromo = disc ? Math.max(1000, Math.round(unitOrig * (100 - disc.percent) / 100)) : unitOrig;
    const afterPromo = unitAfterPromo * qty;
    const promoCut = orig - afterPromo;
    let voucher = null, voucherCut = 0;
    if (voucherCode) {
      const vr = findValidVoucher(voucherCode, now);
      if (vr.error) return { error: vr.error };
      voucher = vr.voucher;
      if (voucher) {
        const rawCut = voucher.type === "fixed" ? Number(voucher.value || 0) : Math.round(afterPromo * Number(voucher.value || 0) / 100);
        voucherCut = Math.max(0, Math.min(afterPromo - 1000, rawCut));
      }
    }
    const finalPrice = Math.max(1000, afterPromo - voucherCut);
    return { qty, originalPrice: orig, promoDiscount: disc, promoCut, afterPromo, voucher, voucherCut, finalPrice };
  }

  // Cek status pembayaran langsung ke Terimanta. Dipakai oleh polling user, background sync, webhook, dan sweep.
  async function terimantaPaid(o) {
    if (!terimantaOn() || !o.invoiceId) return false;
    try {
      const r = await fetch(`${TM.base}/api/v1/charges/${encodeURIComponent(o.invoiceId)}/status`, {
        headers: { Authorization: `Bearer ${TM.key}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      const d = await r.json().catch(() => ({}));
      const st = d.data || {};
      const isPaid = st.paid === true || st.status === "succeeded" || st.status === "paid";
      const refOk = !st.reference || st.reference === o.id;
      const amtOk = Number(st.amount) === o.amount || Number(st.buyer_amount) === o.amount;
      return r.ok && isPaid && refOk && amtOk;
    } catch (_) { return false; }
  }
  // Background sync: tiap 15 detik cek pesanan pending yang punya invoice Terimanta.
  // Jadi walau webhook tidak masuk atau user menutup halaman setelah scan QRIS, paket tetap aktif otomatis.
  let syncingPending = false;
  async function syncPendingTerimanta() {
    if (syncingPending || !terimantaOn()) return;
    const now = Date.now();
    const pending = db.orders.filter((o) => o.status === "pending" && o.invoiceId && o.expiresAt > now);
    if (!pending.length) return;
    syncingPending = true;
    try {
      for (const o of pending) {
        if (o.status !== "pending") continue;
        if (await terimantaPaid(o)) {
          approveOrder(o, "terimanta");
          console.log(`[payments] ${o.id} terdeteksi lunas dari Terimanta, otomatis aktif`);
        }
      }
    } catch (e) {
      console.error("[payments] sync pending gagal:", e.message);
    } finally {
      syncingPending = false;
    }
  }
  setInterval(syncPendingTerimanta, 15 * 1000).unref();
  let sweeping = false;
  async function sweepExpired() {
    if (sweeping) return;
    sweeping = true;
    try {
      const now = Date.now();
      const due = db.orders.filter((o) => o.status === "pending" && o.expiresAt <= now);
      for (const o of due) {
        if (await terimantaPaid(o)) {
          approveOrder(o, "sweep");
          console.log(`[payments] ${o.id} ternyata lunas, disetujui`);
          continue;
        }
        o.status = "expired"; o.decidedAt = now; o.decidedBy = "auto";
      }
      if (due.length) save();
    } catch (e) {
      console.error("[payments] sweep gagal:", e.message);
    } finally {
      sweeping = false;
    }
  }
  setInterval(sweepExpired, 60 * 1000).unref();

  // ----- User -----
  app.get("/api/pay/plans", (_req, res) => res.json({
    plans: withSave(db.plans),
    discount: getActiveDiscount(),
    wa: db.settings.wa,
    payInfo: db.settings.payInfo,
    qrisUrl: db.settings.qrisUrl,
    ttlMin: ORDER_TTL / 60000,
    sandbox: terimantaSandbox(),
  }));

  // Cek kode voucher saat user klik Beli di halaman Pricing.
  app.post("/api/pay/voucher/check", auth.requireAuth, (req, res) => {
    const plan = db.plans.find((p) => p.id === req.body?.planId);
    if (!plan) return res.status(400).json({ error: "Paket tidak ditemukan." });
    const code = String(req.body?.code || "").trim().toUpperCase();
    if (!code) return res.status(400).json({ error: "Masukkan kode voucher terlebih dahulu." });
    const pr = calcPricing(plan, code, req.body?.qty || 1);
    if (pr.error) return res.status(400).json({ error: pr.error });
    res.json({
      ok: true,
      code: pr.voucher.code,
      type: pr.voucher.type,
      value: pr.voucher.value,
      endsAt: Number(pr.voucher.endsAt || 0),
      qty: pr.qty,
      originalPrice: pr.originalPrice,
      afterPromo: pr.afterPromo,
      voucherCut: pr.voucherCut,
      finalPrice: pr.finalPrice,
    });
  });

  app.get("/api/pay/orders", auth.requireAuth, async (req, res) => {
    const list = db.orders.filter((o) => o.userId === req.userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
    // Pesanan yang masih menunggu dicek ke Terimanta (kalau sudah lunas langsung disetujui) dan dikirim lengkap dengan QR.
    const out = await Promise.all(list.map(async (o) => {
      if (o.status === "pending" && o.invoiceId && o.expiresAt > Date.now()) {
        if (await terimantaPaid(o)) {
          approveOrder(o, "terimanta");
          return o;
        }
      }
      if (o.status !== "pending" || !o.qrString || o.expiresAt <= Date.now()) return o;
      let qrImage = "";
      try { qrImage = await require("qrcode").toDataURL(o.qrString, { margin: 1, width: 280 }); } catch (_) {}
      return { ...o, qrImage };
    }));
    res.json({ orders: out, sandbox: terimantaSandbox() });
  });

  // Simulasi bayar khusus mode sandbox (paysk_test_...). Tidak aktif di mode live.
  app.post("/api/pay/orders/:id/simulate-pay", auth.requireAuth, (req, res) => {
    if (!terimantaSandbox()) return res.status(403).json({ error: "Simulasi hanya tersedia di mode sandbox." });
    const o = db.orders.find((x) => x.id === req.params.id && x.userId === req.userId);
    if (!o) return res.status(404).json({ error: "Pesanan tidak ditemukan." });
    if (o.status === "approved") return res.json({ ok: true, order: o });
    if (o.status !== "pending") return res.status(400).json({ error: "Pesanan tidak dalam status pending." });
    const u = approveOrder(o, "sandbox-sim");
    if (!u) return res.status(404).json({ error: "User tidak ditemukan." });
    audit(req, "sandbox-sim-pay", `${o.id} ${o.email} ${o.planName} Rp${o.amount || o.price}`);
    res.json({ ok: true, order: o });
  });

  app.post("/api/pay/orders", auth.requireAuth, async (req, res) => {
    const plan = db.plans.find((p) => p.id === req.body?.planId);
    if (!plan) return res.status(400).json({ error: "Paket tidak ditemukan." });
    const mine = db.orders.filter((o) => o.userId === req.userId && o.status === "pending");
    if (mine.length >= 3) return res.status(429).json({ error: "Masih ada 3 pesanan menunggu. Selesaikan dulu atau hubungi admin." });
    const now = Date.now();
    const pr = calcPricing(plan, String(req.body?.voucherCode || "").trim(), req.body?.qty || 1, now);
    if (pr.error) return res.status(400).json({ error: pr.error });
    const basePrice = pr.finalPrice;
    const staticQris = getStaticQris(DATA_DIR) || db.settings.staticQris || "";
    const prefCode = Number(req.body?.adminFee);
    let code = 0;
    if (staticQris) {
      code = (Number.isInteger(prefCode) && prefCode >= 0 && prefCode <= 999) ? prefCode : 0;
    } else {
      const used = new Set(db.orders.filter((o) => o.status === "pending" && o.expiresAt > now).map((o) => o.amount));
      code = (Number.isInteger(prefCode) && prefCode >= 1 && prefCode <= 999 && !used.has(basePrice + prefCode)) ? prefCode : 0;
      for (let i = 0; i < 60 && !code; i++) { const c = 1 + Math.floor(Math.random() * 999); if (!used.has(basePrice + c)) code = c; }
      if (!code) return res.status(503).json({ error: "Sedang ramai, coba lagi sebentar." });
    }
    if (pr.voucher) pr.voucher.used = Number(pr.voucher.used || 0) + 1;
    const u = auth.findUserById(req.userId);
    const totalDays = Number(plan.days || 30) * pr.qty;
    const order = {
      id: newId(), userId: req.userId, email: u?.email || "", planId: plan.id, planName: pr.qty > 1 ? `${plan.name} (x${pr.qty})` : plan.name, platform: plan.platform,
      qty: pr.qty, originalPrice: pr.originalPrice, promoCut: pr.promoCut, voucherCode: pr.voucher ? pr.voucher.code : "", voucherCut: pr.voucherCut,
      price: basePrice, uniqueCode: code, amount: basePrice + code, days: totalDays, note: String(req.body?.note || "").slice(0, 300),
      status: "pending", createdAt: now, expiresAt: now + ORDER_TTL, decidedAt: 0, decidedBy: "",
    };
    if (staticQris) {
      const dyn = toDynamicQris(staticQris, order.amount);
      if (dyn) {
        order.gateway = "qris-dinamis";
        order.qrString = dyn;
        order.paymentUrl = "";
        order.totalPayment = order.amount;
        let qrImage = "";
        try { qrImage = await require("qrcode").toDataURL(dyn, { margin: 1, width: 280 }); } catch (_) {}
        db.orders.push(order);
        save();
        return res.json({ order, qrImage, paymentUrl: "", wa: db.settings.wa, payInfo: db.settings.payInfo, qrisUrl: db.settings.qrisUrl, sandbox: false });
      }
    }
    if (terimantaOn()) {
      try {
        // Idempotency-Key = ID pesanan kita: kirim ulang tidak membuat charge ganda.
        // amount = harga yang dibayar pembeli (sudah termasuk kode unik); fee_bearer=merchant (default), tax dimatikan.
        const r = await fetch(`${TM.base}/api/v1/charges`, {
          method: "POST",
          headers: { Authorization: `Bearer ${TM.key}`, "Content-Type": "application/json", "Idempotency-Key": order.id },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            amount: order.amount,
            method: "qris",
            reference: order.id,
            expires_in: Math.round(ORDER_TTL / 1000),
            tax: { mode: "none" },
            metadata: { planId: plan.id, planName: plan.name, platform: plan.platform },
          }),
        });
        const d = await r.json().catch(() => ({}));
        const c = d.data;
        if (!r.ok || !c?.id || !c.qris?.string) throw new Error(d.error?.message || `HTTP ${r.status}`);
        order.gateway = "terimanta";
        order.invoiceId = c.id;
        order.qrString = c.qris.string;
        order.paymentUrl = "";
        order.totalPayment = c.buyer_amount ?? order.amount;
      } catch (e) {
        console.error("[terimanta] buat charge gagal:", e.message);
        return res.status(502).json({ error: "Gagal membuat pembayaran. Coba lagi sebentar." });
      }
      let qrImage = "";
      try { qrImage = await require("qrcode").toDataURL(order.qrString, { margin: 1, width: 280 }); } catch (_) {}
      db.orders.push(order);
      save();
      return res.json({ order, qrImage, paymentUrl: "", wa: db.settings.wa, payInfo: db.settings.payInfo, qrisUrl: db.settings.qrisUrl, sandbox: terimantaSandbox() });
    }
    db.orders.push(order);
    save();
    res.json({ order, wa: db.settings.wa, payInfo: db.settings.payInfo, qrisUrl: db.settings.qrisUrl, sandbox: terimantaSandbox() });
  });

  // ----- Webhook auto-approve: dipanggil pembaca notifikasi/mutasi saat uang masuk -----
  const hits = new Map(); // ip -> [timestamps], batas 30 panggilan/menit
  app.post("/api/pay/webhook", express.urlencoded({ extended: false }), (req, res) => {
    const ip = req.ip || "";
    const t = Date.now(), arr = (hits.get(ip) || []).filter((x) => t - x < 60000);
    arr.push(t); hits.set(ip, arr);
    if (arr.length > 30) return res.status(429).json({ error: "Terlalu banyak permintaan." });
    const given = String(req.get("x-webhook-token") || req.query.token || req.body?.token || "");
    const a = Buffer.from(given), b = Buffer.from(db.settings.webhookToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Token salah." });
    const raw = [req.body?.amount, req.body?.message, req.body?.text, req.body?.body, req.body?.title].filter((x) => x != null).join(" ");
    const nums = new Set();
    for (const m of raw.matchAll(/\d{1,3}(?:[.,]\d{3})+|\d{4,}/g)) {
      const n = Number(m[0].replace(/[.,]/g, "")); if (n >= 1000) nums.add(n);
    }
    const now = Date.now();
    const hit = db.orders.filter((o) => o.status === "pending" && o.expiresAt > now && nums.has(o.amount));
    if (hit.length !== 1) return res.status(hit.length ? 409 : 404).json({ matched: false, candidates: hit.length });
    const o = hit[0];
    if (!approveOrder(o, "webhook")) return res.status(404).json({ error: "User tidak ada." });
    req.userId = "webhook";
    audit(req, "auto-approve", `${o.id} ${o.email} Rp${o.amount}`);
    res.json({ matched: true, order: o.id });
  });

  // ----- Webhook Terimanta: POST charge.succeeded saat QRIS lunas -----
  // Verifikasi X-Payments-Signature: sha256=HMAC-SHA256(whsec, raw body). Lalu status dicek ulang
  // lewat GET /api/v1/charges/:id/status, dan approve hanya jika paid, reference, dan amount cocok.
  app.post("/api/pay/terimanta-webhook", async (req, res) => {
    if (!terimantaOn() || !TM.whsec) return res.status(404).end();
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const expected = "sha256=" + crypto.createHmac("sha256", TM.whsec).update(raw).digest("hex");
    const given = String(req.get("X-Payments-Signature") || "");
    const sigOk = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!sigOk) return res.status(401).json({ error: "Tanda tangan tidak valid." });

    let evt;
    try { evt = JSON.parse(raw.toString("utf8")); } catch { return res.status(400).end(); }
    if (evt.type !== "charge.succeeded") return res.json({ ok: true, ignored: true });

    const chargeId = String(evt.data?.id || "");
    const o = db.orders.find((x) => x.id === String(evt.data?.reference || "") || (chargeId && x.invoiceId === chargeId));
    if (!o) return res.status(404).json({ error: "Pesanan tidak ditemukan." });
    if (o.status === "approved") return res.json({ ok: true, already: true });
    // Pembayaran yang masuk setelah pesanan ditandai expired tetap disetujui, karena uangnya sudah diterima.
    if (o.status !== "pending" && o.status !== "expired") return res.json({ ok: true, ignored: true });

    const paidOk = await terimantaPaid({ ...o, invoiceId: chargeId || o.invoiceId });
    if (!paidOk) {
      // 5xx agar Terimanta mengirim ulang; belum lunas bukan error permanen.
      return res.status(502).json({ error: "Belum terverifikasi, akan dicoba lagi." });
    }
    const u = approveOrder(o, "terimanta");
    if (!u) return res.status(404).json({ error: "User tidak ada." });
    req.userId = "terimanta";
    audit(req, "auto-approve", `${o.id} ${o.email} Rp${o.amount} (terimanta)`);
    res.json({ ok: true, order: o.id });
  });

  // ----- Admin -----
  admin.get("/orders", (req, res) => {
    const st = String(req.query.status || "");
    let list = db.orders.slice().sort((a, b) => b.createdAt - a.createdAt);
    if (st) list = list.filter((o) => o.status === st);
    const paid = db.orders.filter((o) => o.status === "approved");
    res.json({
      orders: list.slice(0, 300),
      summary: {
        pending: db.orders.filter((o) => o.status === "pending").length,
        approved: paid.length,
        revenue: paid.reduce((n, o) => n + (o.amount || o.price), 0),
        revenue30d: paid.filter((o) => Date.now() - o.decidedAt < 30 * DAY).reduce((n, o) => n + (o.amount || o.price), 0),
      },
    });
  });

  const AFF_FILE = path.join(DATA_DIR, "affiliate.json");
  const AFF_MIN_DAYS = 30;
  const AFF_BONUS_DAYS = 3;
  let affDb;
  try { affDb = JSON.parse(fs.readFileSync(AFF_FILE, "utf8")); } catch { affDb = { rewards: [] }; }
  if (!Array.isArray(affDb.rewards)) affDb.rewards = [];
  const saveAff = () => { try { fs.writeFileSync(AFF_FILE, JSON.stringify(affDb, null, 2)); } catch (e) { console.error("[affiliate] gagal simpan:", e.message); } };

  function creditAffiliate(o, buyer) {
    if (!buyer || !buyer.referredBy || buyer.referredBy === buyer.id) return;
    if (Number(o.days) < AFF_MIN_DAYS) return;
    if (o.affiliateCredited || affDb.rewards.some((r) => r.orderId === o.id)) return;
    const plat = auth.normPlatform(o.platform);
    const field = auth.PAID_FIELD[plat];
    // Hanya pemilik kode referral (referrer) yang mendapat bonus +3 hari free billing, bukan pembeli.
    const referrer = auth.updateUser(buyer.referredBy, (x) => {
      x[field] = Math.max(Date.now(), x[field] || 0) + AFF_BONUS_DAYS * DAY;
    });
    if (!referrer) return;
    o.affiliateCredited = true;
    affDb.rewards.unshift({
      id: "AFF-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(),
      referrerId: referrer.id,
      referredUserId: buyer.id,
      referredName: buyer.name || "User",
      referredEmail: buyer.email || "",
      orderId: o.id,
      planName: o.planName || `${o.days} hari`,
      platform: plat,
      orderDays: Number(o.days),
      bonusDays: AFF_BONUS_DAYS,
      createdAt: Date.now(),
    });
    saveAff();
    console.log(`[affiliate] +${AFF_BONUS_DAYS} hari (${plat}) ke ${referrer.email} dari order ${o.id} (${buyer.email}, ${o.days} hari)`);
  }

  function maskEmail(email) {
    const [u, d] = String(email || "").split("@");
    if (!d) return email || "-";
    return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "***") + "@" + d;
  }

  app.get("/api/affiliate", auth.requireAuth, (req, res) => {
    const me = auth.findUserById(req.userId);
    if (!me) return res.status(401).json({ error: "Silakan login terlebih dahulu." });
    const allUsers = auth.listUsers();
    const invited = allUsers.filter((u) => u.referredBy === me.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const myRewards = affDb.rewards.filter((r) => r.referrerId === me.id);
    const origin = `${req.protocol}://${req.get("host")}`;
    const referrals = invited.map((u) => {
      const rw = myRewards.filter((r) => r.referredUserId === u.id);
      return {
        name: u.name,
        email: maskEmail(u.email),
        joinedAt: u.createdAt || 0,
        qualifiedOrders: rw.length,
        bonusDays: rw.reduce((n, r) => n + (r.bonusDays || 0), 0),
      };
    });
    res.json({
      refCode: me.refCode,
      shareUrl: `${origin}/register?ref=${encodeURIComponent(me.refCode)}`,
      minOrderDays: AFF_MIN_DAYS,
      bonusDays: AFF_BONUS_DAYS,
      stats: {
        invited: invited.length,
        qualifiedOrders: myRewards.length,
        totalBonusDays: myRewards.reduce((n, r) => n + (r.bonusDays || 0), 0),
      },
      referrals,
      rewards: myRewards.slice(0, 50).map((r) => ({
        id: r.id,
        orderId: r.orderId,
        referredName: r.referredName,
        referredEmail: maskEmail(r.referredEmail),
        planName: r.planName,
        platform: r.platform,
        orderDays: r.orderDays,
        bonusDays: r.bonusDays,
        createdAt: r.createdAt,
      })),
    });
  });

  function approveOrder(o, by) {
    if (o.status === "approved") return auth.findUserById(o.userId);
    const field = auth.PAID_FIELD[auth.normPlatform(o.platform)];
    const u = auth.updateUser(o.userId, (x) => { x[field] = Math.max(Date.now(), x[field] || 0) + o.days * DAY; });
    if (!u) return null;
    o.status = "approved"; o.decidedAt = Date.now(); o.decidedBy = by;
    creditAffiliate(o, u);
    save();
    try {
      require("./wanotif").sendWaNotif(
        `*[Transaksi Disetujui]*\n• ID: ${o.id}\n• Email: ${o.email}\n• Paket: ${o.planName || "-"}\n• Nominal: Rp${o.amount || o.price || 0}\n• Via: ${by}`
      );
    } catch {}
    return u;
  }

  admin.post("/orders/:id/approve", (req, res) => {
    const o = db.orders.find((x) => x.id === req.params.id);
    if (!o) return res.status(404).json({ error: "Pesanan tidak ditemukan." });
    if (o.status !== "pending") return res.status(400).json({ error: "Pesanan sudah diproses." });
    const u = approveOrder(o, auth.findUserById(req.userId)?.email || "");
    if (!u) return res.status(404).json({ error: "User sudah tidak ada." });
    audit(req, "setujui-pesanan", `${o.id} ${o.email} ${o.planName} Rp${o.amount || o.price}`);
    res.json({ order: o, user: adminView(u) });
  });

  admin.post("/orders/:id/reject", (req, res) => {
    const o = db.orders.find((x) => x.id === req.params.id);
    if (!o) return res.status(404).json({ error: "Pesanan tidak ditemukan." });
    if (o.status !== "pending") return res.status(400).json({ error: "Pesanan sudah diproses." });
    o.status = "rejected"; o.decidedAt = Date.now(); o.decidedBy = auth.findUserById(req.userId)?.email || "";
    save();
    audit(req, "tolak-pesanan", `${o.id} ${o.email}`);
    res.json({ order: o });
  });

  // ----- QRIS: unggah gambar dari panel admin (disimpan di folder data, bukan URL) -----
  const QFILE = path.join(DATA_DIR, "qris.jpg");
  const qrisUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } }).single("file");
  app.get("/api/pay/qris", auth.requireAuth, (_req, res) => {
    if (!fs.existsSync(QFILE)) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=3600");
    res.type("image/jpeg");
    fs.createReadStream(QFILE).pipe(res);
  });
  admin.post("/qris", (req, res) => qrisUpload(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "Gambar terlalu besar (maksimal 4 MB)." : "Gagal membaca file." });
    if (!req.file) return res.status(400).json({ error: "Pilih file gambar QRIS dulu." });
    try {
      const sharp = require("sharp");
      const out = await sharp(req.file.buffer).rotate().resize({ width: 1000, withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer();
      fs.writeFileSync(QFILE, out);
    } catch (_) {
      return res.status(400).json({ error: "File bukan gambar yang valid (gunakan JPG, PNG, atau WEBP)." });
    }
    db.settings.qrisUrl = `/api/pay/qris?v=${Date.now()}`;
    save();
    audit(req, "upload-qris", "");
    res.json({ qrisUrl: db.settings.qrisUrl });
  }));
  admin.delete("/qris", (req, res) => {
    try { fs.unlinkSync(QFILE); } catch (_) {}
    db.settings.qrisUrl = "";
    save();
    audit(req, "hapus-qris", "");
    res.json({ qrisUrl: "" });
  });

  admin.get("/trial", (_req, res) => {
    res.json({ days: auth.getTrialDays ? auth.getTrialDays() : 10 });
  });

  admin.post("/trial", (req, res) => {
    const days = Number(req.body && req.body.days);
    if (!Number.isFinite(days) || days < 0 || days > 3650) {
      return res.status(400).json({ error: "Durasi trial harus 0 sampai 3650 hari." });
    }
    const saved = auth.setTrialDays ? auth.setTrialDays(days) : Math.floor(days);
    audit(req, "ubah-trial", `${saved} hari`);
    res.json({ ok: true, days: saved });
  });

  admin.get("/plans", (_req, res) => {
    const mask = (s) => (s ? s.slice(0, 12) + "••••••••" + s.slice(-4) : "");
    res.json({
      plans: db.plans,
      settings: db.settings,
      discount: db.discount,
      vouchers: db.vouchers,
      webhookUrl: "/api/pay/webhook",
      qrisDinamis: { configured: Boolean(getStaticQris(DATA_DIR) || db.settings.staticQris), hint: (getStaticQris(DATA_DIR) || "").slice(-12) },
      terimantaWebhookUrl: "/api/pay/terimanta-webhook",
      terimanta: {
        configured: terimantaOn(),
        sandbox: terimantaSandbox(),
        keyHint: mask(TM.key),
        whsecHint: mask(TM.whsec),
      },
    });
  });

  // Simpan pengaturan Diskon Promo & Kode Voucher (beserta batas waktu mundur) dari halaman admin.
  admin.put("/promos", (req, res) => {
    if (req.body?.discount && typeof req.body.discount === "object") {
      const d = req.body.discount;
      const pct = Math.max(0, Math.min(95, Math.round(Number(d.percent) || 0)));
      const endsAt = Math.max(0, Number(d.endsAt) || 0);
      db.discount = {
        enabled: !!d.enabled && pct > 0,
        label: String(d.label || "Promo Spesial").trim().slice(0, 60) || "Promo Spesial",
        percent: pct,
        endsAt,
      };
    }
    if (Array.isArray(req.body?.vouchers)) {
      const cleanV = [];
      const seen = new Set();
      for (const v of req.body.vouchers.slice(0, 50)) {
        const code = String(v.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
        if (!code || seen.has(code)) continue;
        seen.add(code);
        const type = v.type === "fixed" ? "fixed" : "percent";
        const val = Math.max(1, Math.round(Number(v.value) || 0));
        cleanV.push({
          code,
          type,
          value: type === "percent" ? Math.min(95, val) : val,
          endsAt: Math.max(0, Number(v.endsAt) || 0),
          maxUses: Math.max(0, Math.round(Number(v.maxUses) || 0)),
          used: Math.max(0, Math.round(Number(v.used) || 0)),
          active: v.active !== false,
        });
      }
      db.vouchers = cleanV;
    }
    save();
    audit(req, "ubah-promo", `diskon:${db.discount.enabled ? db.discount.percent + "%" : "off"} · ${db.vouchers.length} voucher`);
    res.json({ ok: true, discount: db.discount, vouchers: db.vouchers });
  });

  // Ubah API Key / Webhook Secret Terimanta (sandbox paysk_test_... atau live paysk_...) langsung dari panel admin.
  admin.put("/qris-dinamis", (req, res) => {
    const staticQris = String(req.body?.staticQris || "").trim();
    if (!staticQris || !staticQris.includes("5802ID")) {
      return res.status(400).json({ error: "String QRIS statis tidak valid (harus memuat 5802ID)." });
    }
    try {
      fs.writeFileSync(path.join(DATA_DIR, "qris-dinamis.json"), JSON.stringify({ staticQris }, null, 2));
    } catch {
      return res.status(500).json({ error: "Gagal menyimpan QRIS Dinamis." });
    }
    audit(req, "ubah-qris-dinamis", "Static QRIS diperbarui");
    res.json({ ok: true, configured: true });
  });

  admin.put("/terimanta", (req, res) => {
    const file = path.join(DATA_DIR, "terimanta.json");
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) {}
    const apiKey = String(req.body?.apiKey ?? "").trim() || String(prev.apiKey || TM.key || "").trim();
    const webhookSecret = String(req.body?.webhookSecret ?? "").trim() || String(prev.webhookSecret || TM.whsec || "").trim();
    TM.key = apiKey;
    TM.whsec = webhookSecret;
    fs.writeFileSync(file, JSON.stringify({ apiKey, webhookSecret }, null, 2));
    audit(req, "ubah-terimanta", terimantaSandbox() ? "sandbox" : terimantaOn() ? "live" : "nonaktif");
    res.json({ ok: true, configured: terimantaOn(), sandbox: terimantaSandbox() });
  });

  // Ringkasan & riwayat Affiliate untuk halaman admin.
  admin.get("/affiliate", (_req, res) => {
    const allUsers = auth.listUsers();
    const byId = new Map(allUsers.map((u) => [u.id, u]));
    const invited = allUsers.filter((u) => u.referredBy && byId.has(u.referredBy))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const refStats = new Map();
    for (const u of invited) {
      const r = byId.get(u.referredBy);
      if (!r) continue;
      if (!refStats.has(r.id)) refStats.set(r.id, { id: r.id, name: r.name, email: r.email, refCode: r.refCode || "", invited: 0, qualifiedOrders: 0, bonusDays: 0 });
      refStats.get(r.id).invited++;
    }
    for (const rw of affDb.rewards) {
      const r = byId.get(rw.referrerId);
      if (!r) continue;
      if (!refStats.has(r.id)) refStats.set(r.id, { id: r.id, name: r.name, email: r.email, refCode: r.refCode || "", invited: 0, qualifiedOrders: 0, bonusDays: 0 });
      const st = refStats.get(r.id);
      st.qualifiedOrders++;
      st.bonusDays += Number(rw.bonusDays || 0);
    }
    const referrers = [...refStats.values()].sort((a, b) => (b.bonusDays - a.bonusDays) || (b.invited - a.invited));
    const invitedUsers = invited.map((u) => {
      const r = byId.get(u.referredBy);
      const rws = affDb.rewards.filter((x) => x.referredUserId === u.id);
      return {
        id: u.id, name: u.name, email: u.email, createdAt: u.createdAt || 0,
        referredCode: u.referredCode || r?.refCode || "",
        referrerEmail: r?.email || "-",
        qualifiedOrders: rws.length,
        bonusDays: rws.reduce((n, x) => n + Number(x.bonusDays || 0), 0),
      };
    });
    const rewards = affDb.rewards.slice(0, 200).map((rw) => ({
      ...rw,
      referrerEmail: byId.get(rw.referrerId)?.email || rw.referrerId,
    }));
    res.json({
      summary: {
        totalReferrers: referrers.length,
        totalInvited: invited.length,
        qualifiedOrders: affDb.rewards.length,
        totalBonusDays: affDb.rewards.reduce((n, x) => n + Number(x.bonusDays || 0), 0),
        minOrderDays: AFF_MIN_DAYS,
        bonusDays: AFF_BONUS_DAYS,
      },
      referrers,
      invitedUsers,
      rewards,
    });
  });

  admin.put("/plans", (req, res) => {
    const plans = Array.isArray(req.body?.plans) ? req.body.plans : null;
    if (!plans || plans.length < 1 || plans.length > 12) return res.status(400).json({ error: "Harus ada 1-12 paket." });
    const clean = [];
    for (const p of plans) {
      const price = Number(p.price), days = Number(p.days);
      if (!p.name || !Number.isInteger(price) || price < 0 || !Number.isInteger(days) || days < 1 || days > 3650) {
        return res.status(400).json({ error: `Paket "${p.name || "?"}" tidak valid (nama, harga, hari).` });
      }
      const platform = PLATFORMS.includes(p.platform) ? p.platform : "whatsapp";
      clean.push({
        platform,
        id: String(p.id || "plan-" + platform + "-" + days + "-" + Math.random().toString(36).slice(2, 6)).replace(/[^a-z0-9-]/gi, "").slice(0, 40),
        name: String(p.name).slice(0, 60), desc: String(p.desc || "").slice(0, 120),
        price, unit: `${days} hari`, days, popular: !!p.popular, save: Math.max(0, Number(p.save) || 0),
      });
    }
    db.plans = withSave(clean);
    const s = req.body.settings || {};
    const qr = String(s.qrisUrl || "").trim().slice(0, 300);
    db.settings = { qrisUrl: s.qrisUrl === undefined ? db.settings.qrisUrl : (/^(https?:\/\/|\/)/.test(qr) ? qr : ""), wa: String(s.wa || "").replace(/\D/g, "").slice(0, 20), payInfo: String(s.payInfo || "").slice(0, 500), webhookToken: req.body?.regenToken ? crypto.randomBytes(24).toString("hex") : db.settings.webhookToken };
    save();
    audit(req, "ubah-paket", `${clean.length} paket`);
    res.json({ plans: db.plans, settings: db.settings });
  });
};
