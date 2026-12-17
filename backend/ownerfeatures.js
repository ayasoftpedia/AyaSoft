// Command owner bot: addbalance, addlevel, addlimit, addxp, resetlimit, dan backup.
// Owner bot hanya bisa mengelola data bot miliknya sendiri, bukan data server.
const E = require("./economy");
const U = require("./userdata");
const { targetsOf } = require("./groupadmin");

const ACTIONS = new Set(["addbalance", "addlevel", "addlimit", "addxp", "resetlimit", "backup", "addpremium", "delpremium", "listprem"]);

const phoneOfJid = (jid) => String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

async function run({ uid, sock, jid, m, name, args, settings, say }) {
  if (name === "backup") {
    // Kirim salinan data bot (tanpa kredensial WhatsApp) sebagai file JSON.
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: U.getSettings(uid),
      mess: U.getMess(uid),
      menu: U.getMenu(uid),
      commandOverrides: U.getCommandOverrides(uid),
      commandOverridesTelegram: U.getCommandOverrides(uid, "telegram"),
      commandOverridesDiscord: U.getCommandOverrides(uid, "discord"),
      economy: E.listAll(uid, settings),
    };
    const buf = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
    const fileName = `backup-bot-${new Date().toISOString().slice(0, 10)}.json`;
    return sock.sendMessage(jid, { document: buf, mimetype: "application/json", fileName, caption: "Backup data bot" }, { quoted: m });
  }

  if (name === "listprem") {
    const list = E.listPremium(uid, settings);
    if (!list.length) return say("Belum ada pengguna premium.");
    return say(["Daftar pengguna premium:", ...list.map((u, i) => `${i + 1}. ${u.phone} — sisa ${u.premiumDays} hari`)].join("\n"));
  }

  const targets = targetsOf(m, args);
  if (!targets.length) return say(`Tag, reply, atau tulis nomor sasaran.\nContoh: !${name} @user 100`);
  const phone = phoneOfJid(targets[0]);
  const targetDigits = targets.map(phoneOfJid);

  if (name === "delpremium") {
    E.delPremium(uid, phone, settings);
    if (settings.allow?.nPremium) {
      sock.sendMessage(`${phone}@s.whatsapp.net`, { text: `ℹ️ Status *Premium* kamu di *${settings.botName || "Bot"}* telah berakhir atau dihapus oleh owner.` }).catch(() => {});
    }
    return say(`Premium ${phone} dihapus.`);
  }

  if (name === "addpremium") {
    const amountArg = [...args].reverse().find((a) => /^\d+$/.test(a) && !targetDigits.includes(a));
    const days = amountArg === undefined ? NaN : Math.floor(Number(amountArg));
    if (!(days >= 1 && days <= 3650)) return say(`Tulis jumlah hari (1-3650).\nContoh: !addpremium @user 30`);
    const res = E.addPremium(uid, phone, days, settings);
    if (settings.allow?.nPremium) {
      sock.sendMessage(`${phone}@s.whatsapp.net`, { text: `✨ Selamat! Status *Premium* kamu di *${settings.botName || "Bot"}* telah diaktifkan selama *${res.premiumDays} hari*.` }).catch(() => {});
    }
    return say(`Premium ${phone} aktif. Sisa ${res.premiumDays} hari.`);
  }

  if (name === "resetlimit") {
    const res = E.adminEdit(uid, phone, { addLimit: settings.limitDaily }, settings);
    return say(`Limit hari ini ${phone} direset ke ${res.limit}.`);
  }

  const amountArg = [...args].reverse().find((a) => /^-?\d+$/.test(a) && !targetDigits.includes(a));
  if (amountArg === undefined) return say(`Tulis jumlahnya.\nContoh: !${name} @user 100`);
  const n = Math.floor(Number(amountArg));

  let res;
  switch (name) {
    case "addbalance":
      res = E.adminEdit(uid, phone, { addBalance: n }, settings);
      return say(`Saldo ${phone} ${n >= 0 ? "ditambah" : "dikurangi"} ${Math.abs(n)}. Sekarang: ${res.balance}.`);
    case "addlevel": {
      const cur = E.getUser(uid, phone);
      res = E.adminEdit(uid, phone, { level: Math.max(0, cur.level + n) }, settings);
      return say(`Level ${phone} sekarang ${res.level}.`);
    }
    case "addxp":
      res = E.addXp(uid, phone, n, settings);
      return say(`XP ${phone} sekarang ${res.xp}/${res.maxXp} (level ${res.level}).`);
    case "addlimit":
      res = E.adminEdit(uid, phone, { addLimit: n }, settings);
      return say(`Limit hari ini ${phone} sekarang ${res.limit}.`);
    default:
      return;
  }
}

module.exports = { ACTIONS, run };
