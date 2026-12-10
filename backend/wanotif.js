const WA_API_URL = "https://panelpediabot.com/send";
const WA_API_TOKEN = process.env.WA_NOTIF_TOKEN || "c58417b5542677b71b98c45ca5029b18";
const DEFAULT_ADMIN_TARGET = process.env.WA_ADMIN_TARGET || "6281937782707";

async function sendWaNotif(message, target = DEFAULT_ADMIN_TARGET) {
  if (!message || !target) return false;
  try {
    const res = await fetch(WA_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: WA_API_TOKEN,
        target: String(target),
        message: String(message),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

module.exports = { sendWaNotif };
