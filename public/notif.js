// Notifikasi otomatis balasan tiket untuk semua halaman user.
// Cek /api/tickets/unread tiap 30 detik: titik merah di lonceng, daftar di popover, dan toast saat ada balasan baru.
(function () {
  var bell = document.getElementById("bellBtn"), pop = document.getElementById("notifPop");
  if (!bell || !pop) return;
  var st = document.createElement("style");
  st.textContent =
    "#bellBtn{position:relative}#bellBtn .tk-dot{position:absolute;top:5px;right:5px;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#f0566a;color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;box-shadow:0 0 0 2px var(--bg,#fff)}" +
    "#notifPop{overflow:visible!important;margin-top:96px!important}" +
    "#notifPop .vz-notif-peek{position:absolute;left:50%;bottom:calc(100% - 4px);transform:translateX(-50%);width:158px;max-width:72%;height:auto;pointer-events:none;z-index:-1;display:block;filter:drop-shadow(0 6px 12px rgba(0,0,0,.32));user-select:none;-webkit-user-drag:none}" +
    "#notifPop .tk-n{display:block;text-decoration:none;color:inherit}#notifPop .tk-n h4{display:flex;align-items:center;gap:6px}#notifPop .tk-n h4::before{content:'';width:8px;height:8px;border-radius:50%;background:#f0566a;flex:none}";
  document.head.appendChild(st);
  if (!pop.querySelector(".vz-notif-peek")) {
    var peek = document.createElement("img");
    peek.className = "vz-notif-peek";
    peek.src = "/assets/velzaria-notif.png";
    peek.alt = "";
    peek.setAttribute("aria-hidden", "true");
    peek.decoding = "async";
    pop.appendChild(peek);
  }
  var dot = document.createElement("span");
  dot.className = "tk-dot"; dot.hidden = true; bell.appendChild(dot);
  var holder = document.createElement("div");
  holder.id = "tkNotifs";
  var head = pop.querySelector(".pop-head");
  if (head) head.after(holder); else pop.prepend(holder);

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function getSeen() { try { return JSON.parse(sessionStorage.getItem("tkSeen") || "{}"); } catch (_) { return {}; } }
  function setSeen(o) { try { sessionStorage.setItem("tkSeen", JSON.stringify(o)); } catch (_) {} }

  function render(d) {
    var items = d.items || [];
    dot.hidden = !items.length;
    dot.textContent = d.count > 9 ? "9+" : String(d.count || "");
    holder.innerHTML = items.map(function (t) {
      return '<a class="notif tk-n" href="ticket#' + esc(t.id) + '"><h4>Tiket dibalas admin</h4><p>' + esc(t.subject) + '</p><span class="time">' +
        new Date(t.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) + "</span></a>";
    }).join("");
    var seen = getSeen(), fresh = items.filter(function (t) { return seen[t.id] !== t.at; });
    if (fresh.length && typeof window.ayaNotify === "function" && !/\/ticket(\.html)?$/.test(location.pathname)) {
      window.ayaNotify(fresh.length === 1 ? 'Admin membalas tiket "' + fresh[0].subject + '"' : fresh.length + " tiket baru dibalas admin");
    }
    items.forEach(function (t) { seen[t.id] = t.at; });
    setSeen(seen);
  }
  var stopped = false;
  function poll() {
    if (stopped || document.hidden) return;
    fetch("/api/tickets/unread", { cache: "no-store" }).then(function (r) {
      if (r.status === 401) { stopped = true; return null; }
      return r.ok ? r.json() : null;
    }).then(function (d) { if (d) render(d); }).catch(function () {});
  }
  poll();
  setInterval(poll, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });
  window.ayaTicketNotifRefresh = poll;
})();
