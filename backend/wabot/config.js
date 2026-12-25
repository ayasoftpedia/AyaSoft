module.exports = {
  // Metode tautan WhatsApp: "pairing" atau "qr" (saling eksklusif, tidak aktif bersamaan)
  loginMethod: "pairing",

  // Nomor WhatsApp bot untuk pairing code (format internasional tanpa +)
  pairingNumber: "6283182359943",

  // Nomor owner bot (format internasional tanpa +)
  ownerNumbers: ["6283182359943"],

  // Pengaturan dasar bot
  websiteUrl: "https://ayasoft.my.id",
  botName: "Satya Bot",
  // Mode prefix: "multi" (!#$./?), "single" (tunggal), atau "none" (tanpa prefix)
  prefixMode: "multi",
  singlePrefix: ".",
  prefixes: ["!", "#", "$", ".", "/", "?"],
  mode: "public", // "public" = semua bisa pakai | "self" = hanya owner
  autoRead: false,
  rejectCall: false
};
