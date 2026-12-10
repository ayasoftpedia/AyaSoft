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
    if (!document.getElementById("livechat-widget-script")) {
      var s = document.createElement("script");
      s.id = "livechat-widget-script";
      s.src = "https://example10.panelpediajpm.web.id/livechat.js";
      s.setAttribute("data-id", "c58417b5542677b71b98c45ca5029b18");
      s.async = true;
      document.head.appendChild(s);
    }
    if (document.getElementById("floating-cs-btn")) return;

    var a = document.createElement("button");
    a.type = "button";
    a.id = "floating-cs-btn";
    a.title = "Customer Service";
    a.setAttribute("aria-label", "Customer Service");
    a.onclick = function () {
      if (window.LiveChat && typeof window.LiveChat.open === "function") {
        window.LiveChat.open();
        return;
      }
      var tries = 0;
      var timer = setInterval(function () {
        tries++;
        if (window.LiveChat && typeof window.LiveChat.open === "function") {
          clearInterval(timer);
          window.LiveChat.open();
        } else if (tries >= 20) {
          clearInterval(timer);
        }
      }, 150);
    };
    a.style.cssText = [
      "position:fixed",
      "right:20px",
      "bottom:20px",
      "z-index:9999",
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
