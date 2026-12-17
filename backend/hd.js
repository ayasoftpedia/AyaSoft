// Generator HD / Upscale gambar lokal menggunakan sharp (Lanczos3 + sharpen + enhance).
// Dipakai oleh REST API (/api/hd, /api/upscale) dan command bot (.hd / .upscale / .remini)
// agar tidak bergantung pada API pihak ketiga yang sering error.

const MAX_DIM = 4096;

async function fetchImageBuffer(url) {
  if (!/^https?:\/\//i.test(String(url || ""))) {
    throw new Error("URL gambar tidak valid.");
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Gagal mengunduh gambar (HTTP ${r.status}).`);
  const ct = (r.headers.get("content-type") || "").toLowerCase();
  if (ct && !ct.startsWith("image/")) {
    throw new Error("URL bukan merupakan file gambar.");
  }
  return Buffer.from(await r.arrayBuffer());
}

async function renderHd({ buffer, url, scale = 2, format = "jpeg" } = {}) {
  const sharp = require("sharp");
  const input = Buffer.isBuffer(buffer) ? buffer : await fetchImageBuffer(url);
  if (!input || !input.length) throw new Error("Data gambar kosong.");

  const factor = Math.min(4, Math.max(1.5, Number(scale) || 2));
  const meta = await sharp(input).metadata();
  const srcW = meta.width || 512;
  const srcH = meta.height || 512;

  let targetW = Math.round(srcW * factor);
  let targetH = Math.round(srcH * factor);
  if (targetW > MAX_DIM || targetH > MAX_DIM) {
    const ratio = Math.min(MAX_DIM / targetW, MAX_DIM / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  let pipeline = sharp(input)
    .rotate()
    .resize(targetW, targetH, {
      kernel: sharp.kernel.lanczos3,
      withoutEnlargement: false,
    })
    .median(1)
    .modulate({ brightness: 1.02, saturation: 1.06 })
    .sharpen({ sigma: 1.2, m1: 0.8, m2: 2.0 });

  const fmt = String(format || "jpeg").toLowerCase();
  if (fmt === "png") {
    return { buffer: await pipeline.png({ compressionLevel: 6 }).toBuffer(), contentType: "image/png", width: targetW, height: targetH };
  }
  if (fmt === "webp") {
    return { buffer: await pipeline.webp({ quality: 92 }).toBuffer(), contentType: "image/webp", width: targetW, height: targetH };
  }
  return { buffer: await pipeline.jpeg({ quality: 95, mozjpeg: true }).toBuffer(), contentType: "image/jpeg", width: targetW, height: targetH };
}

module.exports = { renderHd, fetchImageBuffer, MAX_DIM };
