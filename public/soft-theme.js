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
      s.src = "https://panelpediabot.com/livechat.js";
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
