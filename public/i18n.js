// AyaSoft Global Multi-Language Switcher & Auto-Translate (Soft UI)
// Dipasang di antara tombol Notifikasi & Tema pada topbar dashboard (fallback mengambang di halaman tanpa topbar).
(function () {
  if (window.__ayaI18nLoaded) return;
  window.__ayaI18nLoaded = true;

  const LANGS = [
    ["id", "🇮🇩", "Indonesia"],
    ["en", "🇺🇸", "English"],
    ["ms", "🇲🇾", "Melayu"],
    ["ja", "🇯🇵", "日本語"],
    ["ko", "🇰🇷", "한국어"],
    ["zh-CN", "🇨🇳", "中文"],
    ["ar", "🇸🇦", "العربية"],
    ["es", "🇪🇸", "Español"],
    ["fr", "🇫🇷", "Français"],
    ["de", "🇩🇪", "Deutsch"],
    ["pt", "🇧🇷", "Português"],
    ["ru", "🇷🇺", "Русский"],
    ["th", "🇹🇭", "ไทย"],
    ["vi", "🇻🇳", "Tiếng Việt"],
    ["hi", "🇮🇳", "हिन्दी"],
  ];

  const STORAGE_KEY = "ayasoft-lang";

  function setGoogTransCookie(lang) {
    const host = location.hostname;
    const baseDomain = host.includes(".") ? "." + host.replace(/^www\./, "") : "";
    if (!lang || lang === "id") {
      document.cookie = "googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
      if (baseDomain) document.cookie = "googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=" + baseDomain;
      return;
    }
    const val = "/id/" + lang;
    document.cookie = "googtrans=" + val + "; path=/; max-age=31536000";
    if (baseDomain) {
      document.cookie = "googtrans=" + val + "; path=/; domain=" + baseDomain + "; max-age=31536000";
    }
  }

  function detectInitialLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && LANGS.some(([c]) => c === saved)) return saved;
    } catch {}
    return "id";
  }

  function injectStyle() {
    if (document.getElementById("ayaI18nStyle")) return;
    const style = document.createElement("style");
    style.id = "ayaI18nStyle";
    style.textContent = `
    .goog-te-banner-frame.skiptranslate, iframe.goog-te-banner-frame, iframe.skiptranslate,
    .goog-te-gadget-icon, #goog-gt-tt, .goog-te-balloon-frame, .VIpgJd-ZVi9od-ORHb-OEVmcd,
    .VIpgJd-ZVi9od-aZ2wEe-wOHMyf { display: none !important; visibility: hidden !important; height: 0 !important; }
    body { top: 0 !important; }
    #google_translate_element { position: fixed !important; left: -9999px !important; top: -9999px !important; opacity: 0 !important; pointer-events: none !important; width: 1px !important; height: 1px !important; overflow: hidden !important; }

    #ayaLangWrap { position: relative; display: inline-flex; align-items: center; font-family: Inter, system-ui, -apple-system, sans-serif; z-index: 40; }

    #ayaLangBtn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      width: auto !important; min-width: 52px; height: 38px; padding: 0 10px !important; border-radius: 14px;
      border: 1px solid var(--border, rgba(255,255,255,.1));
      background: var(--surface, #1e2339); color: var(--text, #eef0fa);
      box-shadow: var(--su-raise-sm, 0 6px 14px -6px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.07));
      font-size: 17px; line-height: 1;
      cursor: pointer; transition: transform .16s ease, box-shadow .18s ease;
    }
    #ayaLangBtn:hover { transform: translateY(-1px); }
    #ayaLangBtn:active, #ayaLangWrap.open #ayaLangBtn { box-shadow: var(--su-inset, inset 3px 3px 8px rgba(0,0,0,.6)); transform: none; }
    #ayaLangBtn .aya-chev { width: 13px !important; height: 13px !important; fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; opacity: .85; transition: transform .2s ease; flex: none; display: block; }
    #ayaLangWrap.open #ayaLangBtn .aya-chev { transform: rotate(180deg); opacity: 1; }

    #ayaLangMenu {
      position: absolute; right: 0; top: calc(100% + 10px); width: 176px; max-height: 300px;
      overflow-y: auto; padding: 6px; border-radius: 16px;
      border: 1px solid var(--border, rgba(255,255,255,.1));
      background: var(--surface, #1e2339);
      box-shadow: var(--su-raise, 0 14px 32px rgba(0,0,0,.65));
      display: none; flex-direction: column; gap: 2px; z-index: 9999;
      animation: ayaLangIn .15s ease both;
    }
    #ayaLangWrap.open #ayaLangMenu { display: flex; }
    @keyframes ayaLangIn { from { opacity: 0; transform: translateY(-5px) scale(.98); } to { opacity: 1; transform: none; } }

    #ayaLangMenu button {
      display: flex; align-items: center; gap: 9px; width: 100%;
      padding: 8px 10px; border-radius: 11px; border: 1px solid transparent;
      background: transparent; color: var(--text-2, #c9cce0);
      font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-align: left;
      transition: background .14s, color .14s, box-shadow .14s;
    }
    #ayaLangMenu button:hover { background: var(--surface-2, #272d4a); color: var(--text, #eef0fa); }
    #ayaLangMenu button.on {
      background: var(--field, #141729); color: var(--accent, #648BFF);
      border-color: var(--border, rgba(255,255,255,.09));
      box-shadow: var(--su-inset, inset 2px 2px 6px rgba(0,0,0,.55));
    }
    #ayaLangMenu button .aya-flag { font-size: 16px; line-height: 1; flex: none; }
    @media (max-width: 540px) {
      #ayaLangBtn { height: 38px; padding: 0 8px; font-size: 16px; }
      #ayaLangMenu { width: 168px; }
    }
  `;
    document.head.appendChild(style);
  }

  function triggerCombo(lang) {
    if (!lang || lang === "id") return;
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      const sel = document.querySelector(".goog-te-combo");
      const translated = document.documentElement.classList.contains("translated-ltr") || document.documentElement.classList.contains("translated-rtl");
      if (translated && sel && sel.value === lang) {
        clearInterval(iv);
        return;
      }
      if (sel) {
        sel.value = lang;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        if (tries >= 6) clearInterval(iv);
      } else if (tries >= 35) {
        clearInterval(iv);
      }
    }, 300);
  }

  function loadGoogleTranslate(targetLang) {
    if (document.getElementById("ayaGtScript")) {
      triggerCombo(targetLang);
      return;
    }
    if (!document.getElementById("google_translate_element")) {
      const holder = document.createElement("div");
      holder.id = "google_translate_element";
      document.body.appendChild(holder);
    }
    window.googleTranslateElementInit = function () {
      if (!window.google || !window.google.translate) return;
      new window.google.translate.TranslateElement({
        pageLanguage: "id",
        includedLanguages: LANGS.map((l) => l[0]).join(","),
        autoDisplay: false,
      }, "google_translate_element");
      triggerCombo(targetLang || detectInitialLang());
    };
    const sc = document.createElement("script");
    sc.id = "ayaGtScript";
    sc.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
    sc.async = true;
    document.body.appendChild(sc);
  }

  function applyLang(lang, fromUser) {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    document.documentElement.setAttribute("lang", lang);
    setGoogTransCookie(lang);
    const codeEl = document.getElementById("ayaLangCode");
    const hit = LANGS.find(([c]) => c === lang) || LANGS[0];
    if (codeEl) codeEl.textContent = hit[1];
    document.querySelectorAll("#ayaLangMenu button").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));

    if (lang === "id") {
      if (fromUser) location.reload();
      return;
    }

    const sel = document.querySelector(".goog-te-combo");
    if (sel) {
      sel.value = lang;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (fromUser) {
      // Muat ulang agar cookie googtrans langsung menerjemahkan seluruh halaman dengan bersih
      location.reload();
    } else {
      loadGoogleTranslate(lang);
    }
  }

  function mount() {
    if (!document.body || document.getElementById("ayaLangWrap")) return;
    const current = detectInitialLang();
    if (current !== "id") {
      injectStyle();
      setGoogTransCookie(current);
      loadGoogleTranslate(current);
    }
    // Tombol switcher dipasang di dalam dashboard (.topbar .top-right yang punya #themeBtn).
    const topRight = document.querySelector(".topbar .top-right");
    const themeBtn = topRight && topRight.querySelector("#themeBtn");
    if (!topRight || !themeBtn) return;

    injectStyle();
    const hit = LANGS.find(([c]) => c === current) || LANGS[0];

    const wrap = document.createElement("div");
    wrap.id = "ayaLangWrap";
    wrap.className = "notranslate";
    wrap.innerHTML = `
      <button type="button" id="ayaLangBtn" class="icon-btn" aria-label="Pilih Bahasa" aria-haspopup="true" aria-expanded="false" title="Ganti Bahasa">
        <span id="ayaLangCode">${hit[1]}</span>
        <svg class="aya-chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      <div id="ayaLangMenu" role="menu">
        ${LANGS.map(([c, f, n]) => `<button type="button" data-lang="${c}" class="${c === current ? "on" : ""}"><span class="aya-flag">${f}</span><span>${n}</span></button>`).join("")}
      </div>
    `;

    topRight.insertBefore(wrap, themeBtn);

    const btn = document.getElementById("ayaLangBtn");
    const menu = document.getElementById("ayaLangMenu");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = wrap.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", () => {
      wrap.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    });
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-lang]");
      if (!b) return;
      wrap.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      applyLang(b.dataset.lang, true);
    });

    if (current !== "id") {
      setGoogTransCookie(current);
      loadGoogleTranslate(current);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
