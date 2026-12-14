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

  // Transisi perubahan tema halus menyebar langsung dari posisi tombol tema (#themeBtn) via View Transitions API.
  var st = document.createElement("style");
  st.textContent =
    "::view-transition-old(root), ::view-transition-new(root) { animation: none; mix-blend-mode: normal; }\n" +
    "::view-transition-old(root) { z-index: 1; }\n" +
    "::view-transition-new(root) { z-index: 9999; }\n" +
    "html { background: var(--bg); }\n" +
    "html.aya-theme-instant, html.aya-theme-instant *, html.aya-theme-instant *::before, html.aya-theme-instant *::after { transition: none !important; }";
  (document.head || document.documentElement).appendChild(st);

  function toggleThemeFromButton(btn) {
    var rect = btn.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var endR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    var apply = function () {
      document.documentElement.classList.add("aya-theme-instant");
      document.body.classList.toggle("light");
      writePref(document.body.classList.contains("light") ? "light" : "dark");
    };

    if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var vt = document.startViewTransition(apply);
      vt.ready.then(function () {
        document.documentElement.animate(
          { clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + endR + "px at " + x + "px " + y + "px)"] },
          { duration: 420, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" }
        );
      }).catch(function () {});
      vt.finished.finally(function () {
        document.documentElement.classList.remove("aya-theme-instant");
      });
    } else {
      apply();
      requestAnimationFrame(function () {
        document.documentElement.classList.remove("aya-theme-instant");
      });
    }
  }

  // Tangkap klik tombol tema di fase capture agar semua halaman memakai animasi yang sama dari posisi tombol tema.
  document.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest("#themeBtn") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toggleThemeFromButton(btn);
  }, true);

  // Simpan setiap kali class "light" berubah (fallback jika diubah lewat skrip lain).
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

  // Muat pengubah bahasa & auto-terjemahan global AyaSoft (khusus di dalam dashboard, bukan halaman login/publik)
  if (!/^\/(login|register|admin-login|landing|forgot|reset)(\.html)?$/i.test(location.pathname) && !document.getElementById("ayaI18nScript")) {
    var i18n = document.createElement("script");
    i18n.id = "ayaI18nScript";
    i18n.src = "/i18n.js?v=10";
    i18n.defer = true;
    document.head.appendChild(i18n);
  }

  // Tambahkan menu Bot Publik (/bot-publik) ke menu grup burger pada semua halaman dashboard.
  function mountPublicBotsLink() {
    var nav = document.querySelector(".drawer nav");
    if (!nav || document.getElementById("ayaPublicBotsLink")) return;
    var firstGroup = nav.querySelector(".nav-group");
    var a = document.createElement("a");
    a.id = "ayaPublicBotsLink";
    a.className = "nav-link";
    a.href = "/bot-publik";
    a.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>' +
      '</svg>Bot Publik';
    if (firstGroup) firstGroup.appendChild(a);
    else nav.appendChild(a);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountPublicBotsLink);
  else mountPublicBotsLink();

  // Sambungkan Dashboard Publik ke Panel Admin khusus untuk akun role admin (terpisah dari menu user biasa).
  function mountAdminLink() {
    var nav = document.querySelector(".drawer nav");
    if (!nav || document.getElementById("ayaAdminNavGroup")) return;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.user || d.user.role !== "admin") return;
        if (document.getElementById("ayaAdminNavGroup")) return;
        var grp = document.createElement("div");
        grp.id = "ayaAdminNavGroup";
        grp.className = "nav-group";
        grp.innerHTML =
          '<div class="nav-label">Administrator</div>' +
          '<a class="nav-link" href="/admin" style="border:1px solid rgba(59,130,246,.28);background:rgba(59,130,246,.08)">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>' +
          '</svg>Panel Admin</a>';
        nav.appendChild(grp);
      })
      .catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAdminLink);
  else mountAdminLink();
})();

