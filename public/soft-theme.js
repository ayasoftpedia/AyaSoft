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

  // Hilangkan delay/transisi patah-patah saat ganti tema gelap <-> terang agar perubahan warna 100% instan.
  var st = document.createElement("style");
  st.textContent = "html.aya-theme-instant, html.aya-theme-instant *, html.aya-theme-instant *::before, html.aya-theme-instant *::after { transition: none !important; }";
  (document.head || document.documentElement).appendChild(st);

  function instantSwitch() {
    document.documentElement.classList.add("aya-theme-instant");
    void document.documentElement.offsetHeight;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.documentElement.classList.remove("aya-theme-instant");
      });
    });
  }

  // Simpan setiap kali class "light" berubah (lewat tombol tema di halaman mana pun).
  function persistPref() {
    var v = document.body.classList.contains("light") ? "light" : "dark";
    if (readPref() !== v) {
      instantSwitch();
      writePref(v);
    }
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

