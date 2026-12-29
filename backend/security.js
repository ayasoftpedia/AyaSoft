// Header keamanan, cek Origin, batas permintaan, dan cache static. Tanpa dependency tambahan.
const path = require("path");

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://panelpediabot.com https://static.cloudflareinsights.com https://translate.google.com https://translate.googleapis.com https://translate-pa.googleapis.com https://www.gstatic.com", // script inline + livechat CS + Google Translate
  "style-src 'self' 'unsafe-inline' https://panelpediabot.com https://www.gstatic.com https://translate.googleapis.com https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",            // https: agar URL QRIS eksternal tetap bisa dipakai
  "font-src 'self' data: https://panelpediabot.com https://fonts.gstatic.com",
  "connect-src 'self' https://panelpediabot.com wss://panelpediabot.com https://cloudflareinsights.com https://ipwho.is https://api.open-meteo.com https://translate.google.com https://translate.googleapis.com https://translate-pa.googleapis.com",
  "frame-src 'self' https://panelpediabot.com https://translate.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function securityHeaders(req, res, next) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000");
  }
  next();
}

// Tolak request tulis (POST/PUT/PATCH/DELETE) dari situs lain. Request tanpa header Origin (webhook, curl) tetap lolos.
function sameOriginWrites(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.headers.host) return next();
  } catch {}
  res.status(403).json({ error: "Permintaan dari asal yang tidak diizinkan." });
}

// Batas permintaan per IP untuk /api (memori, jendela 1 menit).
function apiRateLimit({ max = 600, windowMs = 60000 } = {}) {
  const hits = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (t - v.start > windowMs) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip || "";
    const t = Date.now();
    let h = hits.get(key);
    if (!h || t - h.start > windowMs) { h = { start: t, n: 0 }; hits.set(key, h); }
    if (++h.n > max) {
      res.setHeader("Retry-After", Math.ceil((h.start + windowMs - t) / 1000));
      return res.status(429).json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." });
    }
    next();
  };
}

// Cache static: HTML/JS/CSS selalu divalidasi ulang (ETag), gambar/font disimpan 1 hari.
function staticOptions() {
  return {
    etag: true,
    setHeaders(res, file) {
      const ext = path.extname(file).toLowerCase();
      if ([".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff", ".woff2"].includes(ext)) {
        res.setHeader("Cache-Control", "public, max-age=86400");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  };
}

module.exports = { securityHeaders, sameOriginWrites, apiRateLimit, staticOptions, CSP };
