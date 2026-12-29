(function () {
  if (window.__ayaAiChatLoaded) return;
  window.__ayaAiChatLoaded = true;

  function mount() {
    if (/^\/(404|403|splash|admin-login|ai|ai-script)(\.html)?$/i.test(location.pathname || "")) return;
    if (!document.body || document.getElementById("ayaAiFab")) return;

    var st = document.createElement("style");
    st.id = "ayaAiChatStyle";
    st.textContent = `
      #ayaAiFab {
        position: fixed; right: 18px; bottom: 16px; z-index: 9990;
        display: flex; flex-direction: column; align-items: center;
        padding: 0; border: 0; background: transparent; cursor: pointer;
        transition: transform .16s ease;
      }
      #ayaAiFab:hover { transform: translateY(-2px); }
      #ayaAiFab img {
        width: 78px; height: auto; display: block;
        margin-bottom: -10px; position: relative; z-index: 1;
        filter: drop-shadow(0 8px 16px rgba(0,0,0,.38));
        pointer-events: none; user-select: none; -webkit-user-drag: none;
      }
      #ayaAiFab span {
        position: relative; z-index: 2;
        display: inline-flex; align-items: center; justify-content: center;
        padding: 9px 18px; border-radius: 999px;
        border: 1px solid rgba(167,139,250,.48);
        background: linear-gradient(135deg, #6d28d9 0%, #4f46e5 60%, #2563eb 100%);
        color: #fff; font: 700 13px/1 Inter, system-ui, sans-serif;
        letter-spacing: 0.01em;
        box-shadow: 0 10px 24px rgba(79,70,229,.45), inset 0 1px 0 rgba(255,255,255,.22);
      }

      #ayaAiBox {
        position: fixed; right: 18px; bottom: 72px; z-index: 9991;
        width: 340px; max-width: calc(100vw - 24px); height: 460px; max-height: calc(100vh - 110px);
        display: none; flex-direction: column; overflow: hidden;
        border-radius: 20px; border: 1px solid rgba(148,163,184,.22);
        background: rgba(15, 23, 42, 0.96); color: #f8fafc;
        backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
        box-shadow: 0 22px 54px rgba(0,0,0,.55);
        font-family: Inter, system-ui, -apple-system, sans-serif;
      }
      #ayaAiBox.open { display: flex; animation: ayaAiIn .16s ease; }
      @keyframes ayaAiIn { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }

      .aya-ai-hd {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 12px 14px; border-bottom: 1px solid rgba(148,163,184,.16);
        background: linear-gradient(135deg, rgba(109,40,217,.35), rgba(37,99,235,.22));
      }
      .aya-ai-hd b { font-size: 14px; font-weight: 800; display: block; line-height: 1.2; }
      .aya-ai-hd small { font-size: 11px; color: #cbd5e1; opacity: .85; }
      .aya-ai-x {
        width: 30px; height: 30px; border-radius: 10px; border: 0;
        background: rgba(255,255,255,.1); color: #f8fafc; font-size: 18px; line-height: 1; cursor: pointer;
      }
      .aya-ai-msgs {
        flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 9px;
      }
      .aya-ai-msg {
        max-width: 86%; padding: 9px 12px; border-radius: 14px;
        font-size: 13px; line-height: 1.5; white-space: pre-wrap; word-wrap: break-word;
      }
      .aya-ai-msg.bot { align-self: flex-start; background: rgba(30,41,59,.9); border: 1px solid rgba(148,163,184,.15); color: #e2e8f0; border-bottom-left-radius: 4px; }
      .aya-ai-msg.user { align-self: flex-end; background: linear-gradient(135deg,#6d28d9,#2563eb); color: #fff; border-bottom-right-radius: 4px; }
      .aya-ai-chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 8px; }
      .aya-ai-chips button {
        padding: 5px 10px; border-radius: 999px; border: 1px solid rgba(129,140,248,.35);
        background: rgba(79,70,229,.16); color: #c7d2fe; font: 600 11.5px Inter, system-ui, sans-serif; cursor: pointer;
      }
      .aya-ai-form {
        display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid rgba(148,163,184,.16);
      }
      .aya-ai-form input {
        flex: 1; min-width: 0; padding: 9px 12px; border-radius: 12px;
        border: 1px solid rgba(148,163,184,.25); background: rgba(30,41,59,.85);
        color: #f8fafc; font: 13px Inter, system-ui, sans-serif; outline: none;
      }
      .aya-ai-form button {
        padding: 0 14px; border-radius: 12px; border: 0;
        background: linear-gradient(135deg,#6d28d9,#2563eb); color: #fff;
        font: 700 13px Inter, system-ui, sans-serif; cursor: pointer;
      }
      .aya-ai-form button:disabled { opacity: .6; cursor: wait; }
      @media (max-width: 430px) {
        #ayaAiFab { right: 12px; bottom: 12px; }
        #ayaAiFab img { width: 68px; margin-bottom: -9px; }
        #ayaAiFab span { padding: 8px 15px; font-size: 12.5px; }
        #ayaAiBox { right: 12px; bottom: 112px; width: calc(100vw - 24px); height: 64vh; }
      }
    `;
    document.head.appendChild(st);

    var fab = document.createElement("button");
    fab.type = "button";
    fab.id = "ayaAiFab";
    fab.setAttribute("aria-label", "Bantuan AI AyaSoft");
    fab.innerHTML = '<img src="/assets/velzaria-cs.png" alt="Bantuan AyaSoft" loading="eager" decoding="async" /><span>Bantuan</span>';

    var box = document.createElement("div");
    box.id = "ayaAiBox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Asisten Bantuan AI AyaSoft");
    box.innerHTML =
      '<div class="aya-ai-hd"><div><b>Bantuan AI AyaSoft</b><small>Siap menjawab cepat 24/7</small></div><button type="button" class="aya-ai-x" aria-label="Tutup">&times;</button></div>' +
      '<div class="aya-ai-msgs" id="ayaAiMsgs"><div class="aya-ai-msg bot">Halo! Ada yang ingin ditanyakan seputar AyaSoft? Tulis pertanyaan kamu di bawah ya.</div></div>' +
      '<div class="aya-ai-chips">' +
        '<button type="button" data-q="Bagaimana cara mulai trial gratis 10 hari?">Trial gratis?</button>' +
        '<button type="button" data-q="Berapa harga paket WhatsApp, Telegram, dan Discord?">Harga paket?</button>' +
        '<button type="button" data-q="Bagaimana cara menghubungkan bot WhatsApp?">Koneksi WA?</button>' +
      '</div>' +
      '<form class="aya-ai-form" id="ayaAiForm"><input id="ayaAiIn" type="text" placeholder="Tanya sesuatu..." autocomplete="off" maxlength="600" /><button type="submit" id="ayaAiSend">Kirim</button></form>';

    document.body.appendChild(fab);
    document.body.appendChild(box);

    var msgs = box.querySelector("#ayaAiMsgs");
    var form = box.querySelector("#ayaAiForm");
    var inp = box.querySelector("#ayaAiIn");
    var sendBtn = box.querySelector("#ayaAiSend");
    var history = [];

    function addMsg(role, text) {
      var el = document.createElement("div");
      el.className = "aya-ai-msg " + (role === "user" ? "user" : "bot");
      el.textContent = text;
      msgs.appendChild(el);
      msgs.scrollTop = msgs.scrollHeight;
      return el;
    }

    function send(text) {
      text = String(text || "").trim();
      if (!text || sendBtn.disabled) return;
      addMsg("user", text);
      history.push({ role: "user", content: text });
      inp.value = "";
      sendBtn.disabled = true;
      var wait = addMsg("bot", "Mengetik...");
      fetch("/api/public/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-10) }),
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          var ans = res.ok && res.d && res.d.reply ? res.d.reply : (res.d && res.d.error ? res.d.error : "Maaf, AI sedang sibuk.");
          wait.textContent = ans;
          if (res.ok && res.d && res.d.reply) history.push({ role: "assistant", content: ans });
        })
        .catch(function () { wait.textContent = "Koneksi gagal. Coba lagi sebentar."; })
        .finally(function () { sendBtn.disabled = false; msgs.scrollTop = msgs.scrollHeight; });
    }

    fab.addEventListener("click", function () {
      box.classList.toggle("open");
      if (box.classList.contains("open")) inp.focus();
    });
    box.querySelector(".aya-ai-x").addEventListener("click", function () { box.classList.remove("open"); });
    box.querySelectorAll(".aya-ai-chips button").forEach(function (b) {
      b.addEventListener("click", function () { send(b.getAttribute("data-q")); });
    });
    form.addEventListener("submit", function (e) { e.preventDefault(); send(inp.value); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
