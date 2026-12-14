// Pengaturan mode global bot: public, self, onlygroup, onlyindo, onlyprem, pconlyprem,
// plus publicbyid/selfbyid untuk mengatur mode khusus satu grup (lewat JID, tanpa harus ada di grup itu).
// Disimpan di settings bot (bot.json), field baru: mode, onlyGroup, onlyIndo, onlyPrem, pcOnlyPrem, groupModes.
// gateCommand() dipanggil dari handler.js sebelum command dijalankan; owner selalu lolos.
const U = require("./userdata");

const ACTIONS = new Set(["public", "self", "publicbyid", "selfbyid", "onlygroup", "onlyindo", "onlyprem", "pconlyprem"]);
const phoneOf = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const onoff = (v) => (v ? "AKTIF" : "mati");

// Mode efektif untuk satu chat: override per grup (publicbyid/selfbyid) menang atas mode global.
function modeOf(settings, jid, isGroup) {
  if (isGroup && settings.groupModes && settings.groupModes[jid]) return settings.groupModes[jid];
  return settings.mode || "public";
}

// Dipanggil sebelum command (selain owner) dijalankan. Kembalikan null bila boleh lanjut,
// atau teks alasan penolakan bila harus dihentikan.
function gateCommand({ settings, jid, isGroup, isOwner, isPremium, sender }) {
  if (isOwner) return null;
  const eff = modeOf(settings, jid, isGroup);
  if (eff === "self") return "Bot sedang dalam mode *self*, hanya owner yang bisa memakai command.";
  if (settings.onlyGroup && !isGroup) return "Bot hanya melayani command di dalam grup saat ini.";
  if (settings.onlyIndo && phoneOf(sender).slice(0, 2) !== "62") return "Command ini hanya untuk nomor Indonesia (+62).";
  if (settings.onlyPrem && !isPremium) return "Bot sedang mode *khusus premium*. Hubungi owner untuk upgrade.";
  if (settings.pcOnlyPrem && !isGroup && !isPremium) return "Chat pribadi bot sedang *khusus premium*. Hubungi owner untuk upgrade.";
  return null;
}

async function run({ uid, jid, name, args, say }) {
  const settings = U.getSettings(uid);
  const v = (args[0] || "").toLowerCase();

  if (name === "public" || name === "self") {
    U.setSettings(uid, { mode: name });
    return say("Success!");
  }

  if (name === "publicbyid" || name === "selfbyid") {
    const id = args[0];
    if (!id || !/^\d{5,20}-?\d*@g\.us$|^\d{5,20}@g\.us$/.test(id)) return say(`Tulis JID grup yang lengkap.\nContoh: ${name} 120363012345678901@g.us`);
    const mode = name === "publicbyid" ? "public" : "self";
    const gm = { ...(settings.groupModes || {}) };
    gm[id] = mode;
    U.setSettings(uid, { groupModes: gm });
    return say("Success!");
  }

  const FIELD = { onlygroup: "onlyGroup", onlyindo: "onlyIndo", onlyprem: "onlyPrem", pconlyprem: "pcOnlyPrem" };
  const LABEL = {
    onlygroup: "Mode hanya-grup (bot abaikan chat pribadi)",
    onlyindo: "Mode hanya nomor Indonesia (+62)",
    onlyprem: "Mode khusus premium (semua chat)",
    pconlyprem: "Mode khusus premium (chat pribadi saja)",
  };
  if (FIELD[name]) {
    const field = FIELD[name];
    if (!["on", "off"].includes(v)) return say(`${LABEL[name]}: ${onoff(settings[field])}.\nPakai: ${name} on  atau  ${name} off`);
    U.setSettings(uid, { [field]: v === "on" });
    return say("Success!");
  }
}

module.exports = { ACTIONS, run, gateCommand, modeOf };
