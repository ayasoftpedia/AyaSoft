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
      "position:fixed", "right:20px", "bottom:74px", "z-index:9999",
      "width:320px", "max-width:calc(100vw - 32px)", "height:400px",
      "background:#ffffff", "color:#0f172a", "border-radius:16px",
      "box-shadow:0 16px 40px rgba(15,23,42,0.22)", "border:1px solid rgba(148,163,184,0.25)",
      "display:none", "flex-direction:column", "overflow:hidden", "font-family:inherit"
    ].join(";");
    box.innerHTML =
      '<div style="padding:12px 14px;background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;display:flex;align-items:center;justify-content:space-between;">' +
        '<div><div style="font-weight:700;font-size:14px;">Customer Service</div><div style="font-size:11px;opacity:0.85;">Terhubung ke WhatsApp Admin</div></div>' +
        '<button type="button" id="lc-close-btn" style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;line-height:1;">&times;</button>' +
      '</div>' +
      '<div id="lc-messages" style="flex:1;padding:12px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;background:#f8fafc;font-size:13px;">' +
        '<div style="background:#e2e8f0;color:#0f172a;padding:8px 11px;border-radius:10px;align-self:flex-start;max-width:85%;">Halo! Ada yang bisa kami bantu? Ketik pesan di bawah, tim kami akan membalas via WhatsApp.</div>' +
      '</div>' +
      '<form id="lc-form" style="padding:10px;border-top:1px solid #e2e8f0;display:flex;flex-direction:column;gap:6px;background:#fff;">' +
        '<input id="lc-name" type="text" placeholder="Nama kamu (opsional)" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none;" />' +
        '<div style="display:flex;gap:6px;">' +
          '<input id="lc-input" type="text" placeholder="Tulis pesan..." required style="flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;outline:none;" />' +
          '<button type="submit" style="padding:8px 14px;background:#2563eb;color:#fff;border:none;border-radius:8px;font-weight:600;font-size:13px;cursor:pointer;">Kirim</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(box);

    function renderMessages(msgs) {
      var wrap = document.getElementById("lc-messages");
      if (!wrap || !Array.isArray(msgs) || !msgs.length) return;
      wrap.innerHTML = msgs.map(function (m) {
        var isUser = m.by === "user";
        return '<div style="padding:8px 11px;border-radius:10px;max-width:85%;word-break:break-word;' +
          (isUser ? 'background:#2563eb;color:#fff;align-self:flex-end;' : 'background:#e2e8f0;color:#0f172a;align-self:flex-start;') +
          '">' + String(m.text || "").replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</div>';
      }).join("");
      wrap.scrollTop = wrap.scrollHeight;
    }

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
      var text = inp.value.trim();
      if (!text) return;
      inp.value = "";
      fetch("/api/livechat/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sid: sid, name: nameInp.value.trim(), text: text })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.sid) {
            sid = d.sid;
            localStorage.setItem("ayasoft_lc_sid", sid);
          }
          if (d && d.messages) renderMessages(d.messages);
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
      "z-index:9999",
      "display:inline-flex",
      "align-items:center",
      "gap:8px",
      "padding:10px 16px",
      "border-radius:9999px",
      "background:linear-gradient(135deg,#2563eb,#1d4ed8)",
      "color:#ffffff",
      "font-family:inherit",
      "font-size:13px",
      "font-weight:600",
      "text-decoration:none",
      "box-shadow:0 8px 24px rgba(37,99,235,0.35)",
      "transition:transform 0.2s ease,box-shadow 0.2s ease"
    ].join(";");
    a.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M3 18v-6a9 9 0 0 1 18 0v6"></path>' +
      '<path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"></path>' +
      "</svg><span>CS</span>";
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
