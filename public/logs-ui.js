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
          align-items: flex-start;
          gap: 14px;
          width: 100%;
          max-width: 100%;
          margin-top: 14px;
          position: relative;
          box-sizing: border-box;
        }
        .aya-logs-mascot {
          flex: 0 0 210px;
          max-width: 210px;
          margin-right: -28px;
          margin-top: 4px;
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
          width: 100%;
          max-width: 100%;
          min-width: 0;
          margin-top: 0 !important;
          position: relative;
          z-index: 2;
          box-sizing: border-box;
          background: linear-gradient(155deg, rgba(20, 14, 42, 0.96) 0%, rgba(11, 10, 26, 0.98) 100%) !important;
          border: 1.5px solid rgba(139, 92, 246, 0.72) !important;
          border-radius: 20px !important;
          box-shadow: 0 0 0 1px rgba(167, 139, 250, 0.18) inset, 0 0 28px rgba(124, 58, 237, 0.28), 0 18px 40px rgba(0, 0, 0, 0.45) !important;
          overflow: hidden;
        }
        .aya-logs-stage > .card.terminal .term-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          background: linear-gradient(90deg, rgba(76, 29, 149, 0.45), rgba(30, 27, 75, 0.55)) !important;
          border-bottom: 1px solid rgba(139, 92, 246, 0.28) !important;
          padding: 12px 14px !important;
          gap: 8px !important;
        }
        .aya-logs-stage > .card.terminal .term-title {
          font-family: Inter, system-ui, sans-serif !important;
          font-size: 15px !important;
          font-weight: 800 !important;
          color: #f5f3ff !important;
          letter-spacing: -0.01em;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .aya-logs-stage > .card.terminal .term-head .live {
          background: rgba(34, 197, 94, 0.18) !important;
          color: #4ade80 !important;
          border: 1px solid rgba(74, 222, 128, 0.35) !important;
          border-radius: 999px !important;
          padding: 3px 9px !important;
          font-size: 10.5px !important;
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
          font-size: 12px !important;
        }
        .aya-logs-stage > .card.terminal .term-body {
          background: transparent !important;
          padding: 12px 14px !important;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
          font-size: 12px !important;
          line-height: 1.55 !important;
          color: #e2e8f0 !important;
          max-width: 100%;
          overflow-x: auto;
          overflow-wrap: anywhere;
          word-break: break-word;
          box-sizing: border-box;
        }
        .aya-logs-stage > .card.terminal .term-body .line {
          padding: 5px 6px;
          border-radius: 8px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.08);
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        .aya-logs-stage > .card.terminal .term-body .line:hover {
          background: rgba(139, 92, 246, 0.09);
        }
        @media (max-width: 759px) {
          .aya-logs-stage {
            flex-direction: column;
            align-items: center;
            gap: 0;
          }
          .aya-logs-mascot {
            flex: none;
            width: 150px;
            max-width: 48vw;
            margin: 0 auto -18px;
          }
          .aya-logs-stage > .card.terminal {
            width: 100%;
            border-radius: 16px !important;
          }
        }
        @media (max-width: 430px) {
          .aya-logs-mascot {
            width: 132px;
            margin: 0 auto -14px;
          }
          .aya-logs-stage > .card.terminal .term-head {
            padding: 10px 12px !important;
          }
          .aya-logs-stage > .card.terminal .term-title {
            font-size: 14px !important;
          }
          .aya-logs-stage > .card.terminal .term-body {
            padding: 10px 10px !important;
            font-size: 11.5px !important;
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
