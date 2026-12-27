(function () {
  if (window.__ayaLogsUiLoaded) return;
  window.__ayaLogsUiLoaded = true;

  function enhance() {
    var terms = document.querySelectorAll(".card.terminal");
    if (!terms.length) return;

    if (!document.getElementById("ayaLogsUiStyle")) {
      var st = document.createElement("style");
      st.id = "ayaLogsUiStyle";
      st.textContent = `
        .aya-logs-stage {
          display: flex;
          align-items: flex-end;
          gap: 0;
          width: 100%;
          margin-top: 14px;
          position: relative;
        }
        .aya-logs-mascot {
          flex: 0 0 230px;
          max-width: 230px;
          margin-right: -26px;
          margin-bottom: -6px;
          position: relative;
          z-index: 3;
          pointer-events: none;
          user-select: none;
          -webkit-user-drag: none;
          filter: drop-shadow(0 14px 28px rgba(109, 40, 217, 0.35));
        }
        .aya-logs-mascot img {
          width: 100%;
          height: auto;
          display: block;
          object-fit: contain;
        }
        .aya-logs-stage > .card.terminal {
          flex: 1 1 auto;
          min-width: 0;
          margin-top: 0 !important;
          position: relative;
          z-index: 2;
          background: linear-gradient(155deg, rgba(20, 14, 42, 0.96) 0%, rgba(11, 10, 26, 0.98) 100%) !important;
          border: 1.5px solid rgba(139, 92, 246, 0.72) !important;
          border-radius: 20px !important;
          box-shadow: 0 0 0 1px rgba(167, 139, 250, 0.18) inset, 0 0 28px rgba(124, 58, 237, 0.28), 0 18px 40px rgba(0, 0, 0, 0.45) !important;
          overflow: hidden;
        }
        .aya-logs-stage > .card.terminal .term-head {
          background: linear-gradient(90deg, rgba(76, 29, 149, 0.45), rgba(30, 27, 75, 0.55)) !important;
          border-bottom: 1px solid rgba(139, 92, 246, 0.28) !important;
          padding: 14px 18px !important;
          gap: 10px !important;
        }
        .aya-logs-stage > .card.terminal .term-title {
          font-family: Inter, system-ui, sans-serif !important;
          font-size: 16px !important;
          font-weight: 800 !important;
          color: #f5f3ff !important;
          letter-spacing: -0.01em;
        }
        .aya-logs-stage > .card.terminal .term-head .live {
          background: rgba(34, 197, 94, 0.18) !important;
          color: #4ade80 !important;
          border: 1px solid rgba(74, 222, 128, 0.35) !important;
          border-radius: 999px !important;
          padding: 3px 10px !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          text-transform: uppercase;
        }
        .aya-logs-stage > .card.terminal .term-head .clear-btn {
          background: rgba(139, 92, 246, 0.18) !important;
          color: #ddd6fe !important;
          border: 1px solid rgba(167, 139, 250, 0.35) !important;
          border-radius: 9px !important;
          padding: 4px 10px !important;
          font-weight: 600 !important;
        }
        .aya-logs-stage > .card.terminal .term-body {
          background: transparent !important;
          padding: 14px 16px !important;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
          font-size: 12.5px !important;
          line-height: 1.6 !important;
          color: #e2e8f0 !important;
        }
        .aya-logs-stage > .card.terminal .term-body .line {
          padding: 5px 8px;
          border-radius: 8px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.08);
        }
        .aya-logs-stage > .card.terminal .term-body .line:hover {
          background: rgba(139, 92, 246, 0.09);
        }
        @media (max-width: 760px) {
          .aya-logs-stage {
            flex-direction: column;
            align-items: center;
          }
          .aya-logs-mascot {
            flex: none;
            width: 175px;
            max-width: 55vw;
            margin-right: 0;
            margin-bottom: -18px;
          }
          .aya-logs-stage > .card.terminal {
            width: 100%;
          }
        }
      `;
      document.head.appendChild(st);
    }

    terms.forEach(function (term) {
      if (term.parentElement && term.parentElement.classList.contains("aya-logs-stage")) return;
      var stage = document.createElement("div");
      stage.className = "aya-logs-stage";
      var mascot = document.createElement("div");
      mascot.className = "aya-logs-mascot";
      mascot.setAttribute("aria-hidden", "true");
      mascot.innerHTML = '<img src="/assets/velzaria-logs.png" alt="" loading="eager" decoding="async" />';
      term.parentNode.insertBefore(stage, term);
      stage.appendChild(mascot);
      stage.appendChild(term);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enhance);
  else enhance();
})();
