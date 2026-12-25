*v2.7.0 (2026-12-25) — Migrasi Engine Bot Baru, Sinkronisasi Config & Halaman Developer*
• Migrasi handler pesan WhatsApp ke engine baru `backend/wabot/` dan pembaruan library Baileys ke `@pontalabs/baileys@^1.3.2`.
• Penonaktifan listener grup lama (`welcome`, `promotedetect`, `antikudeta`) agar tidak terjadi konflik eksekusi ganda.
• Sinkronisasi pengaturan halaman `/config` (nama bot, mode/karakter prefix, daftar owner, anticall) langsung ke handler bot baru.
• Penambahan 35 command baru (`upswgc`, `upch`, `jadibot`, `fishit`, `rodshop`, `umpanshop`, `tiktokdownload`, `instagramdownload`, dll.) serta pembaruan alias di halaman `/command`.
• Perbaikan menu grup di dalam burger drawer agar setiap grup dapat dibuka dan ditutup secara mandiri.
• Pembaruan halaman `/developer`: marquee berjalan kanan-ke-kiri **Engineer & Teknologi** dan grid 8 kartu **Keamanan & Trusted** dengan logo resmi masing-masing penyedia.
• Penghapusan script terjemahan otomatis (`i18n.js`) untuk meringankan beban muat halaman.

*v2.6.0 (2026-12-17) — Bot Publik & Resmi, Tema Profil, Rating Asli & Stabilitas*
• Direktori Bot Publik (/bot-publik) & Bot Resmi (/bot-resmi) dengan lencana terverifikasi, status online live, mode & prefix otomatis dari Config, serta fitur Pasang Bot Otomatis ke grup.
• Sistem Rating Real-Time 1–5 bintang asli dari pengguna (1 user 1 rating) dan indikator Stabilitas berbasis kesehatan koneksi bot.
• Tema Profil 5-tab di halaman Setting (Border, Logo, Badge, Banner AI animasi Ken Burns, dan Efek) lengkap dengan pratinjau langsung.
• Pengaturan halaman Config terhubung penuh ke fitur bot (Footer Text menu, Online saat terhubung, Notif Premium, Join To Use Cooldown) dan status Developer (Limit Unlimited) pada .me, .profile, dan .menu.
• Penambahan 35+ command REST API (Maker, Downloader YouTube MP3/TikTok/CapCut/AIO, 9 Stalker, Monopoly & Ludo, AI, Anime, Religi), auto-heal sesi Signal, dan fast-path .ping < 50ms.

*v2.5.0 (2026-12-13) — Manajemen Developer, Dokumentasi & Peningkatan Bot*
• Integrasi modul Manajemen Developer di Panel Admin & halaman /developer dinamis.
• Halaman Dokumentasi Resmi standalone Soft UI (/dokumentasi).
• Fitur .everyone, auto-respon global owner (.addrespon/.listrespon/.delrespon), .totalpesan real-time tanpa delay, serta diagnostik .cekplatform.
• Peningkatan responsivitas tampilan mobile di semua ukuran layar.

*v2.4.0 (2026-12-12) — Command Lengkap & Fitur Media*
• Seluruh 583 command bot aktif (AI, Ekonomi, Game, Fun, Search, Utilities, Sosial, Event, Grup & Moderasi).
• Pencarian .pin / .pinterest lebih akurat sesuai kata kunci.
• Tier rank profil diperbarui (Warrior III s/d Mythical Immortal).
• .stickeraudio kini menghasilkan Video Note bersuara dari video atau foto/stiker + VN.

*v2.3.0 (2026-12-11) — WhatsApp Web di Dashboard*
• Akses WhatsApp Web langsung di dashboard dengan 5 menu (Chat, Status, Komunitas, Panggilan, Profil).
• Kirim teks, foto, video, dokumen, VN, 160+ emoji, dan koleksi stiker.
• Dukungan Status 24 jam, Channel WhatsApp, Kelola Grup, Pesan Berbintang & Message Archive.

*v2.2.0 (2026-12-10) — Discord Bot v2 & Mini-Game*
• Discord Bot v2 dengan 40 slash command (/) & Rich Embeds.
• Batas waktu otomatis di seluruh mini-game & perbaikan auto-kembali dari AFK.

*v2.1.0 (2026-12-10) — Tampilan Web & Halaman Legal*
• Statistik pengguna real-time & uptime di halaman utama.
• Halaman Syarat & Ketentuan serta Kebijakan Privasi dengan tampilan Soft UI.
