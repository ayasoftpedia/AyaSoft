/* AyaSoft: tema terang/gelap disimpan di browser dan dipulihkan di setiap halaman.
   - Preferensi disimpan di localStorage "ayasoft-theme" ("light" | "dark").
   - Tombol tema di halaman mana pun cukup mengubah class "light" pada body; script ini yang menyimpannya.
   - Warna bilah status (theme-color) dibuat putih. */
(function () {
  var KEY = "ayasoft-theme";

  function readPref() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function writePref(v) {
    try { localStorage.setItem(KEY, v); } catch (e) {}
  }

  // Terapkan preferensi yang tersimpan (jika ada).
  function applyPref() {
    var t = readPref();
    if (t === "light" || t === "dark") document.body.classList.toggle("light", t === "light");
  }

  // Simpan setiap kali class "light" berubah (lewat tombol tema di halaman mana pun).
  function persistPref() {
    var v = document.body.classList.contains("light") ? "light" : "dark";
    if (readPref() !== v) writePref(v);
  }

  function syncMeta() {
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute("content", "#ffffff"); });
  }

  if (document.body) {
    applyPref();
    new MutationObserver(persistPref).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }
  syncMeta();
  window.addEventListener("load", syncMeta);
  new MutationObserver(syncMeta).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
})();

/* ===== Floating Customer Service Button ===== */
(function () {
  if (typeof document === "undefined") return;
  function injectCSButton() {
    if (document.getElementById("floating-cs-btn")) return;

    var sid = localStorage.getItem("ayasoft_lc_sid") || "";
    var pollTimer = null;

    var box = document.createElement("div");
    box.id = "floating-cs-box";
    box.style.cssText = [
      "position:fixed", "right:20px", "bottom:84px", "z-index:2147483647",
      "width:350px", "max-width:calc(100vw - 32px)", "height:460px",
      "background:#ffffff", "color:#0f172a", "border-radius:20px",
      "box-shadow:0 20px 50px rgba(15,23,42,0.22),0 0 0 1px rgba(15,23,42,0.06)",
      "display:none", "flex-direction:column", "overflow:hidden",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"
    ].join(";");
    box.innerHTML =
      '<div style="padding:16px 18px;background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);color:#fff;display:flex;align-items:center;justify-content:space-between;">' +
        '<div style="display:flex;align-items:center;gap:11px;">' +
          '<div style="position:relative;width:38px;height:38px;border-radius:12px;background:linear-gradient(135deg,#3b82f6,#2563eb);display:flex;align-items:center;justify-content:center;flex-shrink:0;">' +
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>' +
            '<span style="position:absolute;right:-2px;bottom:-2px;width:10px;height:10px;border-radius:9999px;background:#22c55e;border:2px solid #0f172a;"></span>' +
          '</div>' +
          '<div>' +
            '<div style="font-weight:700;font-size:14px;letter-spacing:-0.01em;">AyaSoft Support</div>' +
            '<div style="font-size:11.5px;color:#94a3b8;margin-top:1px;">Online &bull; Terhubung ke WhatsApp</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" id="lc-close-btn" aria-label="Tutup" style="width:30px;height:30px;border-radius:8px;background:rgba(255,255,255,0.08);border:none;color:#cbd5e1;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;">&times;</button>' +
      '</div>' +
      '<div id="lc-messages" style="flex:1;padding:16px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;background:#f8fafc;font-size:13px;line-height:1.45;">' +
        '<div style="background:#ffffff;color:#1e293b;padding:10px 13px;border-radius:14px 14px 14px 4px;align-self:flex-start;max-width:84%;box-shadow:0 1px 3px rgba(15,23,42,0.06);border:1px solid #e2e8f0;">Halo! Ada yang bisa kami bantu hari ini? Pesan Anda akan langsung diteruskan ke WhatsApp tim kami.</div>' +
      '</div>' +
      '<form id="lc-form" style="padding:12px 14px;border-top:1px solid #e2e8f0;display:flex;flex-direction:column;gap:8px;background:#ffffff;">' +
        '<div id="lc-notice" style="display:none;font-size:11.5px;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:6px 10px;border-radius:8px;"></div>' +
        '<input id="lc-name" type="text" placeholder="Nama Anda (opsional)" style="padding:8px 12px;border:1px solid #e2e8f0;border-radius:10px;font-size:12px;outline:none;background:#f8fafc;color:#0f172a;" />' +
        '<div style="display:flex;gap:8px;align-items:center;">' +
          '<input id="lc-input" type="text" placeholder="Tulis pesan..." required style="flex:1;padding:10px 14px;border:1px solid #cbd5e1;border-radius:9999px;font-size:13px;outline:none;background:#fff;color:#0f172a;" />' +
          '<button type="submit" aria-label="Kirim" style="width:38px;height:38px;border-radius:9999px;background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;border:none;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;box-shadow:0 4px 12px rgba(37,99,235,0.3);">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>' +
          '</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(box);

    function renderMessages(msgs) {
      var wrap = document.getElementById("lc-messages");
      if (!wrap || !Array.isArray(msgs) || !msgs.length) return;
      try { localStorage.setItem("ayasoft_lc_msgs", JSON.stringify(msgs)); } catch (e) {}
      wrap.innerHTML = msgs.map(function (m) {
        var isUser = m.by === "user";
        return '<div style="padding:10px 13px;max-width:84%;word-break:break-word;' +
          (isUser
            ? 'background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;align-self:flex-end;border-radius:14px 14px 4px 14px;box-shadow:0 2px 8px rgba(37,99,235,0.22);'
            : 'background:#ffffff;color:#1e293b;align-self:flex-start;border-radius:14px 14px 14px 4px;box-shadow:0 1px 3px rgba(15,23,42,0.06);border:1px solid #e2e8f0;') +
          '">' + String(m.text || "").replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</div>';
      }).join("");
      wrap.scrollTop = wrap.scrollHeight;
    }

    try {
      var cached = JSON.parse(localStorage.getItem("ayasoft_lc_msgs") || "[]");
      if (cached.length) renderMessages(cached);
    } catch (e) {}

    function fetchMessages() {
      if (!sid) return;
      fetch("/api/livechat/messages?sid=" + encodeURIComponent(sid))
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.messages) renderMessages(d.messages); })
        .catch(function () {});
    }

    document.getElementById("lc-close-btn").onclick = function () {
      box.style.display = "none";
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };

    document.getElementById("lc-form").onsubmit = function (e) {
      e.preventDefault();
      var inp = document.getElementById("lc-input");
      var nameInp = document.getElementById("lc-name");
      var notice = document.getElementById("lc-notice");
      var text = inp.value.trim();
      if (!text) return;
      notice.style.display = "none";
      inp.value = "";
      fetch("/api/livechat/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sid: sid, name: nameInp.value.trim(), text: text })
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.d && res.d.sid) {
            sid = res.d.sid;
            localStorage.setItem("ayasoft_lc_sid", sid);
          }
          if (res.d && res.d.messages) renderMessages(res.d.messages);
          if (!res.ok && res.d && res.d.error) {
            notice.textContent = res.d.error;
            notice.style.display = "block";
          }
        })
        .catch(function () {});
    };

    var a = document.createElement("button");
    a.type = "button";
    a.id = "floating-cs-btn";
    a.title = "Customer Service";
    a.setAttribute("aria-label", "Customer Service");
    a.onclick = function () {
      var open = box.style.display === "flex";
      box.style.display = open ? "none" : "flex";
      if (!open) {
        fetchMessages();
        if (!pollTimer) pollTimer = setInterval(fetchMessages, 3000);
      } else if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
    a.style.cssText = [
      "position:fixed",
      "right:20px",
      "bottom:20px",
      "z-index:2147483647",
      "pointer-events:auto",
      "width:54px",
      "height:54px",
      "border:none",
      "border-radius:9999px",
      "background:linear-gradient(135deg,#0f172a,#2563eb)",
      "color:#ffffff",
      "display:inline-flex",
      "align-items:center",
      "justify-content:center",
      "cursor:pointer",
      "box-shadow:0 10px 28px rgba(15,23,42,0.35),0 0 0 1px rgba(255,255,255,0.12)",
      "transition:transform 0.2s ease,box-shadow 0.2s ease"
    ].join(";");
    a.innerHTML =
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>' +
      '</svg>' +
      '<span style="position:absolute;top:2px;right:2px;width:12px;height:12px;border-radius:9999px;background:#22c55e;border:2px solid #ffffff;"></span>';
    a.onmouseenter = function () {
      a.style.transform = "translateY(-2px)";
      a.style.boxShadow = "0 12px 28px rgba(37,99,235,0.45)";
    };
    a.onmouseleave = function () {
      a.style.transform = "translateY(0)";
      a.style.boxShadow = "0 8px 24px rgba(37,99,235,0.35)";
    };
    document.body.appendChild(a);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectCSButton);
  } else {
    injectCSButton();
  }
})();
