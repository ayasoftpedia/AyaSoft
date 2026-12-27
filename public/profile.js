// Foto profil bersama untuk semua halaman aplikasi.
// Tanpa foto upload, avatar memakai inisial nama (warna tetap per nama).
// Di halaman selain Setting, script ini juga mengisi nama dan email di popover profil.
(function () {
  var COLORS = ["#5b5ef4", "#7c3aed", "#db2777", "#e11d48", "#ea580c", "#16a34a", "#0891b2", "#2563eb"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // Dua kata atau lebih: huruf pertama dua kata awal. Satu kata: dua huruf pertama.
  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    var chars = parts.length > 1 ? [Array.from(parts[0])[0], Array.from(parts[1])[0]] : Array.from(parts[0]).slice(0, 2);
    return chars.join("").toUpperCase();
  }
  function colorOf(name) {
    var h = 0, s = String(name || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  // Isi HTML avatar: foto bila ada, kalau tidak lingkaran berisi inisial.
  function html(name, url) {
    if (url) return '<img alt="Foto profil" src="' + esc(url) + '" />';
    var t = initials(name);
    return '<svg class="ini-svg" viewBox="0 0 40 40" aria-label="' + esc(name || "Akun") + '">' +
      '<rect width="40" height="40" fill="' + colorOf(name) + '"/>' +
      '<text x="20" y="20" text-anchor="middle" dominant-baseline="central" fill="#fff" font-weight="700" ' +
      'font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="' + (Array.from(t).length > 1 ? 16 : 19) + '">' + esc(t) + '</text></svg>';
  }

  var css = document.createElement("style");
  css.textContent =
    ".avatar-btn img,.avatar-box img{width:100%;height:100%;object-fit:cover;display:block}" +
    ".avatar-btn svg.ini-svg{width:100%;height:100%}.avatar-box svg.ini-svg{width:100%;height:100%}";
  document.head.appendChild(css);

  window.AyaProfile = { initials: initials, html: html };

  // Grup Sites tetap tampil; user yang belum pernah Nitro diberi tanda kunci.
  function markSitesLocked() {
    document.querySelectorAll("#drawer .nav-group").forEach(function (w) {
      var t = w.querySelector(".nav-toggle span");
      if (!t || t.textContent.trim() !== "Sites" || t.querySelector(".nav-lock")) return;
      var tag = document.createElement("em");
      tag.className = "nav-lock";
      tag.textContent = "Nitro";
      tag.style.cssText = "margin-left:8px;font-size:10px;font-style:normal;padding:2px 6px;border-radius:999px;background:rgba(139,92,246,.2);color:#c4a8ff;";
      t.appendChild(tag);
    });
  }

  // ----- Drawer: grup menu bisa dibuka satu per satu, dan kartu profil di bawah -----
  function groupDrawer() {
    var nav = document.querySelector("#drawer nav.nav");
    if (!nav || nav.getAttribute("data-grouped")) return;
    nav.setAttribute("data-grouped", "1");
    var groups = [], lead = [], cur = null;
    Array.prototype.slice.call(nav.children).forEach(function (el) {
      if (el.classList.contains("nav-section")) { cur = { title: el.textContent.trim(), items: [] }; groups.push(cur); }
      else if (cur) cur.items.push(el);
      else lead.push(el);
    });
    nav.innerHTML = "";
    lead.forEach(function (el) { nav.appendChild(el); });
    groups.forEach(function (g) {
      var wrap = document.createElement("div");
      wrap.className = "nav-group";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-section nav-toggle";
      btn.setAttribute("aria-expanded", "false");
      btn.innerHTML = "<span></span><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m6 9 6 6 6-6\"/></svg>";
      btn.firstChild.textContent = g.title;
      var body = document.createElement("div");
      body.className = "nav-items";
      g.items.forEach(function (el) { body.appendChild(el); });
      wrap.appendChild(btn);
      wrap.appendChild(body);
      nav.appendChild(wrap);
    });
    var wraps = Array.prototype.slice.call(nav.querySelectorAll(".nav-group"));
    function setOpen(w, on) {
      w.classList.toggle("open", on);
      w.querySelector(".nav-toggle").setAttribute("aria-expanded", on ? "true" : "false");
      var body = w.querySelector(".nav-items");
      if (body) body.style.display = on ? "flex" : "none";
    }
    var curPath = (location.pathname || "/").replace(/\.html$/i, "");
    var activeWrap = null;
    wraps.forEach(function (w) {
      var links = w.querySelectorAll(".nav-items a");
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        var href = (a.getAttribute("href") || "").replace(/\.html$/i, "");
        if (a.classList.contains("active") || (href && href === curPath)) { activeWrap = w; break; }
      }
    });
    if (!activeWrap && wraps.length) activeWrap = wraps[0];
    wraps.forEach(function (w) { setOpen(w, w === activeWrap); });
    wraps.forEach(function (w) {
      var btn = w.querySelector(".nav-toggle");
      if (!btn) return;
      btn.addEventListener("click", function () {
        var willOpen = !w.classList.contains("open");
        wraps.forEach(function (other) { setOpen(other, other === w ? willOpen : false); });
      });
    });
    if (!document.getElementById("ayaAccStyle")) {
      var ast = document.createElement("style");
      ast.id = "ayaAccStyle";
      ast.textContent =
        "#drawer .nav-group { width: 100%; margin: 2px 0; }" +
        "#drawer .nav-toggle { display: flex !important; align-items: center !important; justify-content: space-between !important; width: 100% !important; text-align: left !important; padding: 9px 12px !important; border: 0 !important; background: transparent !important; color: inherit; cursor: pointer !important; border-radius: 10px !important; }" +
        "#drawer .nav-toggle:hover { background: rgba(148,163,184,.10) !important; }" +
        "#drawer .nav-toggle svg { width: 15px !important; height: 15px !important; flex: none !important; transition: transform .18s ease !important; }" +
        "#drawer .nav-group.open .nav-toggle svg { transform: rotate(180deg) !important; }" +
        "#drawer .nav-items { flex-direction: column !important; gap: 2px !important; padding: 2px 0 6px !important; }" +
        "#drawer .nav-items a, #drawer nav.nav > a { display: flex !important; align-items: center !important; justify-content: flex-start !important; gap: 10px !important; text-align: left !important; width: 100% !important; padding: 9px 12px !important; border-radius: 10px !important; line-height: 1.3 !important; }" +
        "#drawer .nav-items a svg, #drawer nav.nav > a svg { width: 18px !important; height: 18px !important; flex: none !important; margin: 0 !important; }";
      document.head.appendChild(ast);
    }
  }

  function buildDrawerFoot() {
    var drawer = document.getElementById("drawer");
    if (!drawer || drawer.querySelector(".drawer-foot")) return;
    var foot = document.createElement("div");
    foot.className = "drawer-foot";
    foot.innerHTML = '<div class="drawer-av" aria-hidden="true"></div>' +
      '<div class="drawer-who"><b>Akun</b><span>Memuat…</span></div>' +
      '<button type="button" class="drawer-out" aria-label="Keluar"><svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg></button>';
    drawer.appendChild(foot);
    foot.querySelector(".drawer-out").addEventListener("click", function () {
      fetch("/api/auth/logout", { method: "POST", keepalive: true }).finally(function () { location.href = "login"; });
    });
    fetch("/api/account/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (me) {
      if (!me) return;
      foot.querySelector(".drawer-av").innerHTML = html(me.name, me.avatar);
      foot.querySelector(".drawer-who b").textContent = me.name || "Akun";
    }).catch(function () {});
    fetch("/api/auth/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.user) return;
      var a = d.user.access || {};
      foot.querySelector(".drawer-who span").textContent = a.status === "paid" ? "Nitro" : "Free";
      if (!d.user.everNitro) markSitesLocked();
    }).catch(function () {});
  }

  // Saat drawer terbuka, halaman di belakangnya tidak ikut ter-scroll.
  function lockWhileDrawerOpen() {
    var drawer = document.getElementById("drawer");
    if (!drawer || !window.MutationObserver) return;
    var sync = function () { document.documentElement.classList.toggle("aya-lock", drawer.classList.contains("open")); };
    new MutationObserver(sync).observe(drawer, { attributes: true, attributeFilter: ["class"] });
    sync();
  }

  // Sidebar split kiri permanen di desktop/laptop (>=1024px) yang bisa diciutkan jadi rail icon lewat tombol burger.
  function initDesktopSidebar() {
    var drawer = document.getElementById("drawer");
    if (!drawer || document.getElementById("ayaDeskSideStyle")) return;
    var st = document.createElement("style");
    st.id = "ayaDeskSideStyle";
    st.textContent =
      "@media (min-width: 900px) {" +
      "  html.aya-lock, body { overflow-y: auto !important; }" +
      "  body { padding-left: 278px !important; transition: padding-left .22s ease; }" +
      "  body.aya-rail { padding-left: 96px !important; }" +
      "  #drawer {" +
      "    position: fixed !important; left: 12px !important; top: 76px !important;" +
      "    width: 254px !important; height: calc(100vh - 88px) !important;" +
      "    border-radius: 18px !important;" +
      "    transform: none !important; visibility: visible !important; opacity: 1 !important;" +
      "    pointer-events: auto !important; z-index: 35 !important;" +
      "    border: 1px solid var(--border, rgba(255,255,255,.10)) !important;" +
      "    box-shadow: 0 16px 38px rgba(0,0,0,.32), inset 0 1px 0 rgba(255,255,255,.05) !important;" +
      "    overflow-y: auto !important; overflow-x: hidden !important;" +
      "    transition: width .22s ease;" +
      "  }" +
      "  #overlay, .overlay, #backdrop, .drawer-backdrop { display: none !important; }" +
      "  body.aya-rail #drawer { width: 72px !important; padding: 10px 8px !important; }" +
      "  body.aya-rail #drawer .drawer-logo { justify-content: center !important; padding: 8px 0 12px !important; gap: 0 !important; }" +
      "  body.aya-rail #drawer .drawer-logo span { display: none !important; }" +
      "  body.aya-rail #drawer .drawer-logo img { width: 34px !important; height: 34px !important; margin: 0 !important; display: block !important; }" +
      "  body.aya-rail #drawer .nav-group-hd, body.aya-rail #drawer .nav-hd, body.aya-rail #drawer .nav-toggle, body.aya-rail #drawer .drawer-who, body.aya-rail #drawer .nav-item span, body.aya-rail #drawer a span { display: none !important; }" +
      "  body.aya-rail #drawer .nav-group { margin: 0 !important; gap: 0 !important; }" +
      "  body.aya-rail #drawer .nav-group .nav-items { display: flex !important; flex-direction: column !important; align-items: center !important; gap: 4px !important; padding: 2px 0 !important; }" +
      "  body.aya-rail #drawer a { display: flex !important; justify-content: center !important; align-items: center !important; width: 44px !important; height: 44px !important; padding: 0 !important; margin: 0 auto !important; font-size: 0 !important; gap: 0 !important; }" +
      "  body.aya-rail #drawer a svg { width: 20px !important; height: 20px !important; margin: 0 !important; flex: none !important; display: block !important; }" +
      "  body.aya-rail #drawer .drawer-foot { flex-direction: column !important; justify-content: center !important; align-items: center !important; gap: 8px !important; padding: 10px 0 !important; margin-top: auto !important; }" +
      "  body.aya-rail #drawer .drawer-av { display: flex !important; width: 38px !important; height: 38px !important; border-radius: 50% !important; overflow: hidden !important; flex: none !important; margin: 0 auto !important; }" +
      "  body.aya-rail #drawer .drawer-out { margin: 0 !important; width: 40px !important; height: 40px !important; display: flex !important; align-items: center !important; justify-content: center !important; }" +
      "  #drawer .nav-items a svg, #drawer nav.nav > a svg { width: 18px !important; height: 18px !important; flex: 0 0 18px !important; display: block !important; margin: 0 !important; }" +
      "  #drawer .drawer-foot { display: flex !important; align-items: center !important; gap: 10px !important; margin-top: auto !important; }" +
      "}";
    document.head.appendChild(st);
    try { if (localStorage.getItem("aya-rail") === "1") document.body.classList.add("aya-rail"); } catch {}
    document.addEventListener("click", function (e) {
      if (window.innerWidth < 900) return;
      var btn = e.target.closest("#menuBtn, #burger, .menu-btn, .burger");
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var on = document.body.classList.toggle("aya-rail");
      drawer.classList.remove("open");
      try { localStorage.setItem("aya-rail", on ? "1" : "0"); } catch {}
    }, true);
  }

  function initDrawer() { groupDrawer(); buildDrawerFoot(); lockWhileDrawerOpen(); initDesktopSidebar(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initDrawer); else initDrawer();

  // Halaman Setting mengatur avatar-nya sendiri (ada kotak foto besar).
  if (document.getElementById("avatarBox")) return;

  function apply(me) {
    var btn = document.getElementById("avatarBtn");
    if (btn) btn.innerHTML = html(me.name, me.avatar);
    var who = document.querySelector("#profilePop .who");
    if (who) {
      var b = who.querySelector("b"), sp = who.querySelector("span");
      if (b) b.textContent = me.name || "Akun";
      if (sp) sp.textContent = me.email || "";
    }
  }
  function init() {
    fetch("/api/account/me").then(function (r) { return r.ok ? r.json() : null; }).then(function (me) { if (me) apply(me); }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
