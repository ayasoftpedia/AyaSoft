const fs = require("fs");
const path = require("path");
const config = require("./config");

const UPDATES_FILE = path.join(__dirname, "updates.json");

function loadUpdates() {
  try {
    if (fs.existsSync(UPDATES_FILE)) {
      return JSON.parse(fs.readFileSync(UPDATES_FILE, "utf8"));
    }
  } catch (e) {
    console.error("[UPCH] Failed to read updates.json:", e.message);
  }
  return { channelJid: "", autoPost: true, lastPostedVersion: "", releases: [] };
}

function saveUpdates(data) {
  fs.writeFileSync(UPDATES_FILE, JSON.stringify(data, null, 2), "utf8");
}

function formatReleaseMessage(release) {
  const name = "Ayasoft";
  const header = `*${name} Update ${release.version}*\n_${release.date}_`;
  const body = (release.items || [])
    .map((item) => `*${item.title}*\n${item.desc}`)
    .join("\n\n");
  return body ? `${header}\n\n${body}` : header;
}

async function resolveChannelJid(sock, rawInput) {
  const input = (rawInput || "").trim();
  if (!input) return null;
  if (input.endsWith("@newsletter")) return input;
  const match = input.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  const inviteCode = match ? match[1] : input;
  if (typeof sock.newsletterMetadata === "function") {
    const meta = await sock.newsletterMetadata("invite", inviteCode);
    if (meta?.id) return meta.id;
  }
  return null;
}

async function checkAndPostAutoUpdate(sock) {
  const data = loadUpdates();
  if (data.channelJid && data.pendingDescription && typeof sock.newsletterUpdateDescription === "function") {
    try {
      await sock.newsletterUpdateDescription(data.channelJid, data.pendingDescription);
      console.log("[UPCH] Channel description updated!");
      data.pendingDescription = "";
      saveUpdates(data);
    } catch (e) {
      console.error("[UPCH] Failed to update channel description:", e.message);
    }
  }
  if (!data.autoPost || !data.channelJid || !Array.isArray(data.releases) || !data.releases.length) {
    return false;
  }
  const latest = data.releases[0];
  if (!latest?.version || latest.version === data.lastPostedVersion) {
    return false;
  }
  const text = formatReleaseMessage(latest);
  try {
    let targetJid = data.channelJid;
    if (!targetJid.endsWith("@newsletter")) {
      const resolved = await resolveChannelJid(sock, targetJid);
      if (!resolved) {
        console.error("[UPCH] Could not resolve channel link:", targetJid);
        return false;
      }
      targetJid = resolved;
      data.channelJid = resolved;
    }
    const sent = await sock.sendMessage(targetJid, { text });
    data.lastPostedVersion = latest.version;
    if (sent?.key) data.lastMessageKey = sent.key;
    saveUpdates(data);
    console.log(`[UPCH] Auto-posted update ${latest.version} to ${data.channelJid}`);
    return true;
  } catch (err) {
    console.error("[UPCH] Auto-post failed:", err.message);
    return false;
  }
}

module.exports = {
  loadUpdates,
  saveUpdates,
  formatReleaseMessage,
  resolveChannelJid,
  checkAndPostAutoUpdate
};
