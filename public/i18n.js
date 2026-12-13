// AyaSoft Global Multi-Language Switcher & Auto-Translate (Soft UI)
// Mendukung deteksi bahasa browser otomatis + pilihan manual 14+ bahasa internasional.
(function () {
  if (window.__ayaI18nLoaded) return;
  window.__ayaI18nLoaded = true;

  const LANGS = [
    ["id", "ID", "Indonesia"],
    ["en", "EN", "English"],
    ["ms", "MS", "Bahasa Melayu"],
    ["ja", "JA", "日本語 (Japanese)"],
    ["ko", "KO", "한국어 (Korean)"],
    ["zh-CN", "ZH", "中文 (Chinese)"],
    ["ar", "AR", "العربية (Arabic)"],
    ["es", "ES", "Español"],
    ["fr", "FR", "Français"],
    ["de", "DE", "Deutsch"],
    ["pt", "PT", "Português"],
    ["ru", "RU", "Русский"],
    ["th", "TH", "ไทย (Thai)"],
    ["vi", "VI", "Tiếng Việt"],
    ["hi", "HI", "हिन्दी (Hindi)"],
  ];

  const STORAGE_KEY = "ayasoft-lang";

  function setGoogTransCookie(lang) {
    const val = lang && lang !== "id" ? "/id/" + lang : "";
    const host = location.hostname;
    document.cookie = "googtrans=" + val + "; path=/";
    if (host.includes(".")) {
      document.cookie = "googtrans=" + val + "; path=/; domain=." + host.replace(/^www\./, "");
    }
  }

  function detectInitialLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return saved;
    } catch {}
    const nav = (navigator.language || "id").toLowerCase();
    if (nav.startsWith("id")) return "id";
    if (nav.startsWith("ms")) return "ms";
    if (nav.startsWith("zh")) return "zh-CN";
    const base = nav.split("-")[0];
    const hit = LANGS.find(([code]) => code.toLowerCase() === base);
    return hit ? hit[0] : "en";
  }

  // Sembunyikan banner bar bawaan Google Translate & jaga posisi burger/topbar tidak bergeser saat diterjemahkan
  const style = document.createElement("style");
  style.textContent = `
    .goog-te-banner-frame.skiptranslate, iframe.goog-te-banner-frame, iframe.skiptranslate, .goog-te-gadget-icon, #goog-gt-tt, .goog-te-balloon-frame, .VIpgJd-ZVi9od-ORHb-OEVmcd { display: none !important; visibility: hidden !important; height: 0 !important; }
    html, body { top: 0 !important; margin-top: 0 !important; overflow-x: clip !important; }
    .drawer { position: fixed !important; top: 0 !important; bottom: 0 !important; left: 0 !important; overflow-x: hidden !important; }
    .drawer, .drawer * { box-sizing: border-box !important; }
    .drawer .nav { width: 100% !important; max-width: 100% !important; overflow-x: hidden !important; }
    .drawer .nav-section { max-width: 100% !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    .drawer .nav-link { width: 100% !important; max-width: 100% !important; overflow: hidden !important; white-space: nowrap !important; text-overflow: ellipsis !important; }
    .drawer .nav-link font, .drawer-logo font { display: inline-block !important; flex: 1 1 auto !important; min-width: 0 !important; max-width: 100% !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    .drawer-logo { width: 100% !important; max-width: 100% !important; overflow: hidden !important; white-space: nowrap !important; }
    .topbar { top: 0 !important; }
    #ayaLangWrap { position: fixed; left: 14px; bottom: 16px; z-index: 9990; font-family: Inter, system-ui, sans-serif; }
    #ayaLangBtn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 11px; border-radius: 13px; border: 1px solid var(--border, rgba(255,255,255,.12)); background: var(--surface, #151c31); color: var(--text, #eef2ff); box-shadow: var(--su-raise, 0 8px 20px rgba(0,0,0,.35)); font-size: 12px; font-weight: 700; cursor: pointer; }
    #ayaLangBtn svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; }
    #ayaLangMenu { position: absolute; left: 0; bottom: 44px; width: 196px; max-height: 280px; overflow-y: auto; padding: 6px; border-radius: 15px; border: 1px solid var(--border, rgba(255,255,255,.12)); background: var(--surface, #151c31); box-shadow: 0 18px 36px rgba(0,0,0,.45); display: none; flex-direction: column; gap: 2px; }
    #ayaLangMenu.open { display: flex; }
    #ayaLangMenu button { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 7px 10px; border-radius: 10px; border: none; background: transparent; color: var(--text, #eef2ff); font-size: 12.5px; font-weight: 600; cursor: pointer; text-align: left; }
    #ayaLangMenu button:hover, #ayaLangMenu button.on { background: var(--surface-2, rgba(99,102,241,.18)); color: #818cf8; }
    #ayaLangMenu button span { font-size: 10.5px; opacity: .7; }
    @media (max-width: 540px) { #ayaLangWrap { left: 10px; bottom: 12px; } #ayaLangBtn { padding: 6px 9px; font-size: 11px; } }
  `;
  document.head.appendChild(style);

  function loadGoogleTranslate() {
    if (document.getElementById("ayaGtScript")) return;
    const holder = document.createElement("div");
    holder.id = "google_translate_element";
    holder.style.display = "none";
    document.body.appendChild(holder);
    window.googleTranslateElementInit = function () {
      if (!window.google || !window.google.translate) return;
      new window.google.translate.TranslateElement({
        pageLanguage: "id",
        includedLanguages: LANGS.map((l) => l[0]).join(","),
        autoDisplay: false,
      }, "google_translate_element");
    };
    const sc = document.createElement("script");
    sc.id = "ayaGtScript";
    sc.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
    sc.async = true;
    document.body.appendChild(sc);
  }

  function applyLang(lang, reloadIfNeeded) {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    document.documentElement.setAttribute("lang", lang);
    setGoogTransCookie(lang);
    const btn = document.getElementById("ayaLangCode");
    const hit = LANGS.find(([c]) => c === lang) || LANGS[0];
    if (btn) btn.textContent = hit[1];
    document.querySelectorAll("#ayaLangMenu button").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));

    if (lang !== "id") {
      loadGoogleTranslate();
      const sel = document.querySelector(".goog-te-combo");
      if (sel) {
        sel.value = lang;
        sel.dispatchEvent(new Event("change"));
      } else if (reloadIfNeeded) {
        location.reload();
      }
    } else if (reloadIfNeeded) {
      location.reload();
    }
  }

  function mount() {
    if (!document.body || document.getElementById("ayaLangWrap")) return;
    const current = detectInitialLang();
    const hit = LANGS.find(([c]) => c === current) || LANGS[0];

    const wrap = document.createElement("div");
    wrap.id = "ayaLangWrap";
    wrap.className = "notranslate";
    wrap.innerHTML = `
      <div id="ayaLangMenu" role="menu">
        ${LANGS.map(([c, s, n]) => `<button type="button" data-lang="${c}" class="${c === current ? "on" : ""}">${n}<span>${s}</span></button>`).join("")}
      </div>
      <button type="button" id="ayaLangBtn" aria-label="Pilih Bahasa" title="Ganti Bahasa / Change Language">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        <span id="ayaLangCode">${hit[1]}</span>
      </button>
    `;
    document.body.appendChild(wrap);

    const btn = document.getElementById("ayaLangBtn");
    const menu = document.getElementById("ayaLangMenu");
    btn.addEventListener("click", (e) => { e.stopPropagation(); menu.classList.toggle("open"); });
    document.addEventListener("click", () => menu.classList.remove("open"));
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-lang]");
      if (!b) return;
      menu.classList.remove("open");
      applyLang(b.dataset.lang, true);
    });

    if (current !== "id") {
      setGoogTransCookie(current);
      loadGoogleTranslate();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
