// Generator HD / Upscale gambar untuk AyaSoft:
// 1. Jika REPLICATE_API_TOKEN diisi -> pakai AI Real-ESRGAN (face_enhance: true, hasil seperti Remini)
// 2. Jika HF_TOKEN / HUGGINGFACE_TOKEN diisi -> pakai AI Swin2SR di HuggingFace
// 3. Fallback otomatis ke sharp lokal (Lanczos3 + sharpen) agar fitur tidak pernah error.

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

async function upscaleWithReplicate(inputBuffer, scale, token) {
  const dataUri = `data:image/jpeg;base64,${inputBuffer.toString("base64")}`;
  const createRes = await fetch("https://api.replicate.com/v1/models/nightmareai/real-esrgan/predictions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "wait=45",
    },
    body: JSON.stringify({
      input: {
        image: dataUri,
        scale: Math.min(4, Math.max(2, Math.round(Number(scale) || 2))),
        face_enhance: true,
      },
    }),
    signal: AbortSignal.timeout(50000),
  });
  if (!createRes.ok) throw new Error(`Replicate HTTP ${createRes.status}`);
  let pred = await createRes.json();

  // Polling jika belum selesai dalam Prefer: wait
  let tries = 0;
  while (pred.status !== "succeeded" && pred.status !== "failed" && pred.status !== "canceled" && tries < 15) {
    await new Promise((r) => setTimeout(r, 2000));
    const poll = await fetch(pred.urls.get, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!poll.ok) break;
    pred = await poll.json();
    tries++;
  }

  if (pred.status !== "succeeded" || !pred.output) {
    throw new Error(pred.error || "Replicate prediction gagal");
  }
  const outUrl = Array.isArray(pred.output) ? pred.output[0] : pred.output;
  return fetchImageBuffer(outUrl);
}

async function upscaleWithHuggingFace(inputBuffer, token) {
  const res = await fetch("https://router.huggingface.co/hf-inference/models/caidas/swin2SR-classical-sr-x2-64", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/octet-stream",
    },
    body: inputBuffer,
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw new Error(`HuggingFace HTTP ${res.status}`);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.startsWith("image/")) throw new Error("HuggingFace tidak mengembalikan gambar");
  return Buffer.from(await res.arrayBuffer());
}

async function upscaleLocalSharp(input, scale, format) {
  const sharp = require("sharp");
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

  const pipeline = sharp(input)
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
    return { buffer: await pipeline.png({ compressionLevel: 6 }).toBuffer(), contentType: "image/png", width: targetW, height: targetH, engine: "local-sharp" };
  }
  if (fmt === "webp") {
    return { buffer: await pipeline.webp({ quality: 92 }).toBuffer(), contentType: "image/webp", width: targetW, height: targetH, engine: "local-sharp" };
  }
  return { buffer: await pipeline.jpeg({ quality: 95, mozjpeg: true }).toBuffer(), contentType: "image/jpeg", width: targetW, height: targetH, engine: "local-sharp" };
}

async function renderHd({ buffer, url, scale = 2, format = "jpeg" } = {}) {
  const sharp = require("sharp");
  const input = Buffer.isBuffer(buffer) ? buffer : await fetchImageBuffer(url);
  if (!input || !input.length) throw new Error("Data gambar kosong.");

  const replicateToken = process.env.REPLICATE_API_TOKEN || "";
  const hfToken = process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || "";

  let aiBuf = null;
  let engine = "local-sharp";

  if (replicateToken) {
    try {
      const normalized = await sharp(input).rotate().jpeg({ quality: 92 }).toBuffer();
      aiBuf = await upscaleWithReplicate(normalized, scale, replicateToken);
      engine = "replicate-esrgan";
    } catch {}
  }

  if (!aiBuf && hfToken) {
    try {
      const normalized = await sharp(input).rotate().jpeg({ quality: 92 }).toBuffer();
      aiBuf = await upscaleWithHuggingFace(normalized, hfToken);
      engine = "huggingface-swin2sr";
    } catch {}
  }

  if (aiBuf) {
    const meta = await sharp(aiBuf).metadata();
    const fmt = String(format || "jpeg").toLowerCase();
    const img = sharp(aiBuf);
    if (fmt === "png") {
      return { buffer: await img.png({ compressionLevel: 6 }).toBuffer(), contentType: "image/png", width: meta.width || 0, height: meta.height || 0, engine };
    }
    if (fmt === "webp") {
      return { buffer: await img.webp({ quality: 92 }).toBuffer(), contentType: "image/webp", width: meta.width || 0, height: meta.height || 0, engine };
    }
    return { buffer: await img.jpeg({ quality: 95, mozjpeg: true }).toBuffer(), contentType: "image/jpeg", width: meta.width || 0, height: meta.height || 0, engine };
  }

  return upscaleLocalSharp(input, scale, format);
}

module.exports = { renderHd, fetchImageBuffer, MAX_DIM };
