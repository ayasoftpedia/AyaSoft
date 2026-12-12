*AYASOFT DEVELOPER CHANGELOG (INTERNAL)*

*v2.4.0 (2026-12-12)*
• backend/extracmds.js: Aktivasi 160 command tambahan (total 583/583 aktif di IMPLEMENTED).
• backend/handler.js: Migrasi .pin/.pinterest ke Bing Images async (site:pinterest.com).
• backend/toolsmore.js & infomore.js: Format profesional .cekplatform (deteksi AyaSoft untuk bot, tanpa ID pesan) & .version.
• backend/economy.js: Tier rank MLBB lengkap (Warrior III - Mythical Immortal) & MAX_BALANCE = 9999999999999999999999.
• backend/sticker.js: .stickeraudio PTV (ptv: true) 512x512 + onPendingAudio auto-capture VN tanpa command kedua.

*v2.3.0 (2026-12-11)*
• backend/waweb.js & public/wa-web.html: Integrasi WhatsApp Web (SSE realtime, isolasi multi-user, 5 tab rail, newsletterMetadata nama asli channel, groupInviteCode/Subject/Participants/Leave, avatar cache, sticker auto-capture, responsive mobile composer).

*v2.2.0 (2026-12-10)*
• backend/multibot/discord-v2.js: 40 top-level slash command, ack type 5, 45s game timer, auto-unafk.
• backend/auth.js & public/admin.html: Pengaturan durasi trial dinamis (GET/POST /api/admin/trial).

*v2.1.0 (2026-12-10)*
• backend/mailer.js: Fix SMTP MAIL FROM 501 syntax error (extract clean email regex).
• backend/server.js: Clean URL routing tanpa .html, /api/public/stats real-time, /terms & /privacy Soft UI.
