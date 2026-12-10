// Pengirim email SMTP minimal (TLS langsung, port 465), tanpa dependency. Konfigurasi di DATA_DIR/smtp.json.
const fs = require("fs");
const path = require("path");
const tls = require("tls");

module.exports = function createMailer(DATA_DIR) {
  const FILE = path.join(DATA_DIR, "smtp.json");
  const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; } };
  const configured = () => { const c = load(); return !!(c && c.host && c.user && c.pass); };
  const publicConfig = () => { const c = load() || {}; return { configured: configured(), host: c.host || "smtp.gmail.com", port: c.port || 465, user: c.user || "", from: c.from || "" }; };
  const save = (n) => {
    const old = load() || {};
    const c = { host: String(n.host || "").trim(), port: Number(n.port) || 465, user: String(n.user || "").trim(), pass: n.pass ? String(n.pass).replace(/\s+/g, "") : old.pass || "", from: String(n.from || "").trim() };
    if (!c.host || !c.user || !c.pass) throw new Error("Host, user, dan password wajib diisi.");
    fs.writeFileSync(FILE, JSON.stringify(c), { mode: 0o600 });
  };

  function send({ to, subject, text }, override) {
    const cfg = override || load();
    if (!cfg || !cfg.host) return Promise.reject(new Error("SMTP belum diatur."));
    if (/[\r\n]/.test(to)) return Promise.reject(new Error("Alamat tujuan tidak valid."));
    return new Promise((resolve, reject) => {
      const sock = tls.connect({ host: cfg.host, port: cfg.port || 465, servername: cfg.host, rejectUnauthorized: !cfg.insecure });
      sock.setEncoding("utf8");
      sock.setTimeout(20000, () => { sock.destroy(); reject(new Error("SMTP timeout (port mungkin diblokir hosting).")); });
      let buf = "", waiting = null;
      const fail = (e) => { sock.destroy(); reject(e instanceof Error ? e : new Error(String(e))); };
      sock.on("error", fail);
      sock.on("data", (d) => {
        buf += d;
        const lines = buf.split("\r\n");
        for (let i = 0; i < lines.length - 1; i++) {
          if (/^\d{3} /.test(lines[i]) && waiting) { const w = waiting; waiting = null; buf = lines.slice(i + 1).join("\r\n"); return w(lines[i]); }
        }
      });
      const expect = (code) => new Promise((res, rej) => { waiting = (l) => (l.startsWith(code) ? res(l) : rej(new Error("SMTP: " + l))); });
      const cmd = async (line, code) => { sock.write(line + "\r\n"); return expect(code); };
      const isGmail = /gmail\.com$/i.test(cfg.host || "");
      let from = cfg.from || cfg.user;
      if (isGmail || !/<[^>]+@[^>]+>/.test(from)) {
        const nm = String(from || "").replace(/<[^>]*>/g, "").replace(/[\w.+-]+@[\w.-]+/g, "").replace(/["']/g, "").trim() || "AyaSoft";
        from = `${nm} <${cfg.user}>`;
      }
      const rawFromAddr = (from.match(/<([^>]+)>/) || [null, from])[1];
      const fromAddr = (rawFromAddr && rawFromAddr.includes("@") ? rawFromAddr : cfg.user).trim();
      const msgId = Date.now().toString(36) + Math.random().toString(36).slice(2);
      const body = Buffer.from(text, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
      (async () => {
        await expect("220");
        await cmd("EHLO ayasoft.my.id", "250");
        await cmd("AUTH LOGIN", "334");
        await cmd(Buffer.from(cfg.user).toString("base64"), "334");
        await cmd(Buffer.from(cfg.pass).toString("base64"), "235");
        await cmd(`MAIL FROM:<${fromAddr}>`, "250");
        await cmd(`RCPT TO:<${to}>`, "250");
        await cmd("DATA", "354");
        const msg = [
          `From: ${from}`,
          `To: ${to}`,
          `Reply-To: ${from}`,
          `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
          `Date: ${new Date().toUTCString()}`,
          `Message-ID: <${msgId}@ayasoft.my.id>`,
          "MIME-Version: 1.0",
          "X-Auto-Response-Suppress: OOF, AutoReply",
          "Content-Type: text/plain; charset=UTF-8",
          "Content-Transfer-Encoding: base64",
          "",
          body,
        ].join("\r\n");
        sock.write(msg + "\r\n.\r\n");
        await expect("250");
        sock.write("QUIT\r\n"); sock.end(); resolve();
      })().catch(fail);
    });
  }
  return { configured, publicConfig, save, send };
};
