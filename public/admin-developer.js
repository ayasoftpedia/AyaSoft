// Modul Manajemen Developer untuk Panel Admin AyaSoft yang sudah ada.
// Terintegrasi langsung ke VIEWS.developer di public/admin.html & public/admin-baru.html.
(function () {
  window.registerAdminDeveloper = function (ctx) {
    const { V, $, esc, fd, api, toast, dlg, run, badge, stat, table } = ctx;

    const SUBS = [
      ["summary", "Ringkasan Developer"],
      ["profile", "Profil Developer"],
      ["stats", "Statistik Ekosistem"],
      ["projects", "Proyek & Produk"],
      ["technologies", "Teknologi & Arsitektur"],
      ["changelogs", "Riwayat Pengembangan"],
      ["contacts", "Kontak & Kanal Resmi"],
      ["docs", "Dokumentasi & Bantuan"],
      ["publication", "Pengaturan Publikasi"],
    ];

    const SEC_LABELS = {
      profile: "Profil Developer",
      stats: "Statistik Ekosistem",
      projects: "Proyek & Produk",
      technologies: "Teknologi & Arsitektur",
      changelogs: "Riwayat Pengembangan",
      contacts: "Kontak & Kanal Resmi",
      docs: "Dokumentasi & Pusat Bantuan",
    };

    let tab = "summary";
    let state = null;
    let projQ = "";
    let projSt = "";
    let projPg = 1;

    async function load() {
      state = await api("GET", "/developer");
      return state;
    }

    function shell(bodyHtml) {
      V.innerHTML = `
        <div class="bar" style="margin-bottom:14px">
          <div class="chips" id="devTabs">
            ${SUBS.map(([k, l]) => `<button class="chip ${tab === k ? "on" : ""}" data-dtab="${k}">${esc(l)}</button>`).join("")}
          </div>
          <a class="btn sm" href="/developer?preview=1" target="_blank" rel="noopener">Pratinjau Halaman</a>
        </div>
        <div id="devBody">${bodyHtml}</div>`;
      $("#devTabs").onclick = (e) => {
        const b = e.target.closest("[data-dtab]");
        if (!b) return;
        tab = b.dataset.dtab;
        render();
      };
    }

    function render() {
      if (!state) return;
      if (tab === "summary") return renderSummary();
      if (tab === "profile") return renderProfile();
      if (tab === "stats") return renderStats();
      if (tab === "projects") return renderProjects();
      if (tab === "technologies") return renderTechnologies();
      if (tab === "changelogs") return renderChangelogs();
      if (tab === "contacts") return renderContacts();
      if (tab === "docs") return renderDocs();
      if (tab === "publication") return renderPublication();
    }

    // 1. RINGKASAN DEVELOPER
    function renderSummary() {
      const s = state.summary;
      shell(`
        <div class="grid g4">
          ${stat("Kelengkapan Profil", s.profileCompleteness + "%", s.profilePublished ? "Terbit di publik" : "Disembunyikan", "users", "#45C9E8")}
          ${stat("Proyek Tersimpan", s.totalProjects, `${s.publishedProjects} terbit · ${s.inDevProjects} pengembangan`, "act", "#648BFF")}
          ${stat("Riwayat Rilis", s.totalChangelogs, `${s.publishedChangelogs} terbit · ${s.draftChangelogs} draft`, "cal", "#A78BFA")}
          ${stat("Bagian Aktif", `${s.activeSections}/${s.totalSections}`, "Update: " + fd(s.lastUpdatedAt), "shield", "#35C98A")}
        </div>
        <div class="card" style="margin-top:16px">
          <h3 style="margin-top:0">Shortcut Pengelolaan</h3>
          <div class="grid g4" style="margin-top:10px">
            ${SUBS.filter(([k]) => k !== "summary").map(([k, l]) => `
              <button class="btn" type="button" data-go="${k}" style="justify-content:flex-start;padding:12px 14px">${esc(l)}</button>
            `).join("")}
          </div>
        </div>
      `);
      document.querySelectorAll("[data-go]").forEach((b) => {
        b.onclick = () => { tab = b.dataset.go; render(); };
      });
    }

    // 2. PROFIL DEVELOPER
    function renderProfile() {
      const p = state.data.profile;
      shell(`
        <div class="card">
          <div class="row2" style="justify-content:space-between;align-items:center;margin-bottom:12px">
            <div><h3 style="margin:0">Profil Utama Developer</h3><div class="sub">Status: ${p.published ? badge("Terbit", "ok") : badge("Disembunyikan", "warn")} · Terakhir diubah ${fd(p.updatedAt)}</div></div>
            <div class="row2">
              <button class="btn sm" id="pToggle" type="button">${p.published ? "Sembunyikan" : "Publikasikan"}</button>
              <a class="btn sm" href="/developer?preview=1" target="_blank" rel="noopener">Pratinjau</a>
            </div>
          </div>
          <div class="grid g2">
            <div class="fld"><label>Nama Developer *</label><input id="pName" value="${esc(p.name)}"></div>
            <div class="fld"><label>Jabatan / Peran</label><input id="pRole" value="${esc(p.role)}"></div>
            <div class="fld"><label>URL Avatar / Foto Profil</label><input id="pAvatar" value="${esc(p.avatar)}" placeholder="/assets/logo-ayasoft.png"></div>
            <div class="fld"><label>Fokus Pengembangan</label><input id="pFocus" value="${esc(p.focus)}"></div>
            <div class="fld"><label>Website Resmi</label><input id="pWeb" value="${esc(p.website)}" placeholder="https://ayasoft.my.id"></div>
            <div class="fld"><label>Tautan Kontak Utama</label><input id="pContact" value="${esc(p.contactUrl)}" placeholder="https://wa.me/628..."></div>
          </div>
          <div class="fld"><label>Deskripsi Singkat</label><input id="pShort" value="${esc(p.shortBio)}"></div>
          <div class="fld"><label>Deskripsi Lengkap</label><textarea id="pFull" rows="4" style="width:100%">${esc(p.fullBio)}</textarea></div>
          <div class="row2" style="margin-top:12px">
            <button class="btn pri" id="pSave" type="button">Simpan Profil</button>
            <button class="btn" id="pCancel" type="button">Batalkan Perubahan</button>
          </div>
        </div>
      `);
      const payload = (pub) => ({
        name: $("#pName").value.trim(),
        role: $("#pRole").value.trim(),
        avatar: $("#pAvatar").value.trim(),
        focus: $("#pFocus").value.trim(),
        website: $("#pWeb").value.trim(),
        contactUrl: $("#pContact").value.trim(),
        shortBio: $("#pShort").value.trim(),
        fullBio: $("#pFull").value.trim(),
        published: pub !== undefined ? pub : p.published,
      });
      $("#pSave").onclick = (e) => run(e.currentTarget, async () => {
        await api("PUT", "/developer/profile", payload());
        await load(); render();
      }, "Profil developer disimpan.");
      $("#pToggle").onclick = (e) => run(e.currentTarget, async () => {
        await api("PUT", "/developer/profile", payload(!p.published));
        await load(); render();
      }, p.published ? "Profil disembunyikan." : "Profil dipublikasikan.");
      $("#pCancel").onclick = () => render();
    }

    // 3. STATISTIK EKOSISTEM
    function renderStats() {
      const st = state.data.stats;
      const auto = state.resolvedStats.auto;
      let extras = Array.isArray(st.extras) ? st.extras.map((x) => ({ ...x })) : [];
      const row = (k, lbl, autoVal) => {
        const c = st[k] || { mode: "auto", manualValue: "", label: lbl };
        return `<div class="card" style="margin-bottom:12px">
          <div class="row2" style="justify-content:space-between;align-items:center">
            <b>${esc(lbl)}</b>
            <span class="sub">Nilai otomatis: <code>${esc(autoVal || "-")}</code></span>
          </div>
          <div class="grid g2" style="margin-top:8px">
            <div class="fld"><label>Metode</label>
              <select id="st_${k}_m">
                <option value="auto" ${c.mode !== "manual" ? "selected" : ""}>Otomatis (dari sistem)</option>
                <option value="manual" ${c.mode === "manual" ? "selected" : ""}>Manual (atur sendiri)</option>
              </select>
            </div>
            <div class="fld"><label>Nilai Manual (jika mode Manual)</label><input id="st_${k}_v" value="${esc(c.manualValue || "")}" placeholder="Kosongkan jika otomatis"></div>
          </div>
        </div>`;
      };
      shell(`
        ${row("commandCount", "Jumlah Command Bot", auto.commandCount ? auto.commandCount + "+" : "-")}
        ${row("platformsCount", "Platform Terintegrasi", `${auto.platformsCount} (${auto.platformsLabel})`)}
        ${row("latestVersion", "Versi Terbaru", auto.latestVersion)}
        <div class="card">
          <div class="row2" style="justify-content:space-between;align-items:center;margin-bottom:8px">
            <h3 style="margin:0">Statistik Tambahan (Manual)</h3>
            <button class="btn sm" id="stAddEx" type="button">+ Tambah</button>
          </div>
          <div id="stExtras"></div>
          <div class="row2" style="margin-top:12px"><button class="btn pri" id="stSave" type="button">Simpan Statistik</button></div>
        </div>
      `);
      const drawEx = () => {
        const box = $("#stExtras");
        box.innerHTML = extras.length ? extras.map((x, i) => `
          <div class="row2" style="margin-bottom:8px">
            <input data-exi="${i}" data-exk="label" value="${esc(x.label || "")}" placeholder="Label (mis. Uptime)" style="flex:2">
            <input data-exi="${i}" data-exk="value" value="${esc(x.value || "")}" placeholder="Nilai (mis. 99.9%)" style="flex:1">
            <input data-exi="${i}" data-exk="source" value="${esc(x.source || "Manual")}" placeholder="Sumber" style="flex:1">
            <button class="btn sm err" type="button" data-exd="${i}">Hapus</button>
          </div>`).join("") : `<div class="sub">Belum ada statistik tambahan.</div>`;
      };
      drawEx();
      $("#stExtras").oninput = (e) => {
        const t = e.target;
        if (t.dataset.exk) extras[+t.dataset.exi][t.dataset.exk] = t.value;
      };
      $("#stExtras").onclick = (e) => {
        const b = e.target.closest("[data-exd]");
        if (!b) return;
        extras.splice(+b.dataset.exd, 1);
        drawEx();
      };
      $("#stAddEx").onclick = () => { extras.push({ label: "", value: "", source: "Manual" }); drawEx(); };
      $("#stSave").onclick = (e) => run(e.currentTarget, async () => {
        await api("PUT", "/developer/stats", {
          commandCount: { mode: $("#st_commandCount_m").value, manualValue: $("#st_commandCount_v").value.trim(), label: "Command Bot" },
          platformsCount: { mode: $("#st_platformsCount_m").value, manualValue: $("#st_platformsCount_v").value.trim(), label: "Platform Terintegrasi" },
          latestVersion: { mode: $("#st_latestVersion_m").value, manualValue: $("#st_latestVersion_v").value.trim(), label: "Versi Terbaru" },
          extras,
        });
        await load(); render();
      }, "Pengaturan statistik disimpan.");
    }

    // 4. PROYEK & PRODUK
    function renderProjects() {
      const list = (state.data.projects || []).filter((p) =>
        (!projQ || (p.name + " " + p.slug + " " + p.category).toLowerCase().includes(projQ)) &&
        (!projSt || p.status === projSt)
      ).sort((a, b) => (a.order || 0) - (b.order || 0));
      const statuses = ["", "Aktif", "Dalam Pengembangan", "Pemeliharaan", "Diarsipkan"];
      const stB = (s) => badge(s, { Aktif: "ok", "Dalam Pengembangan": "pri", Pemeliharaan: "warn", Diarsipkan: "err" }[s] || "");
      shell(`
        <div class="bar">
          <input id="pq" type="search" placeholder="Cari proyek..." value="${esc(projQ)}" style="flex:1;min-width:160px">
          <div class="chips">${statuses.map((s) => `<button class="chip ${projSt === s ? "on" : ""}" data-pst="${esc(s)}">${s || "Semua"}</button>`).join("")}</div>
          <button class="btn pri sm" id="pAdd" type="button">+ Tambah Proyek</button>
        </div>
        <div class="card">
          ${table([
            ["Urutan", (p) => `<code>#${p.order || 0}</code>`],
            ["Proyek", (p) => `<b>${esc(p.name)}</b> <span class="sub">${esc(p.version || "")}</span><br><span class="sub">${esc(p.category)} · /${esc(p.slug)}</span>`],
            ["Status", (p) => stB(p.status) + " " + (p.published ? badge("Terbit", "ok") : badge("Tersembunyi", "warn"))],
            ["Diperbarui", (p) => fd(p.updatedAt)],
            ["Aksi", (p) => `<button class="btn sm" data-pe="${esc(p.id)}">Edit</button> <button class="btn sm" data-pt="${esc(p.id)}">${p.published ? "Sembunyikan" : "Terbitkan"}</button> ${p.status !== "Diarsipkan" ? `<button class="btn sm err" data-pa="${esc(p.id)}">Arsipkan</button>` : ""}`],
          ], list, { page: projPg, size: 10 })}
        </div>
      `);
      $("#pq").oninput = (e) => { projQ = e.target.value.toLowerCase(); projPg = 1; renderProjects(); };
      document.querySelectorAll("[data-pst]").forEach((b) => b.onclick = () => { projSt = b.dataset.pst; projPg = 1; renderProjects(); });
      $("#pAdd").onclick = () => openProjectForm(null);
      document.querySelectorAll("[data-pe]").forEach((b) => b.onclick = () => openProjectForm(state.data.projects.find((x) => x.id === b.dataset.pe)));
      document.querySelectorAll("[data-pt]").forEach((b) => b.onclick = () => {
        const p = state.data.projects.find((x) => x.id === b.dataset.pt);
        run(b, async () => { await api("PUT", "/developer/projects/" + p.id, { ...p, published: !p.published }); await load(); renderProjects(); }, p.published ? "Proyek disembunyikan." : "Proyek diterbitkan.");
      });
      document.querySelectorAll("[data-pa]").forEach((b) => b.onclick = async () => {
        const p = state.data.projects.find((x) => x.id === b.dataset.pa);
        if (!await dlg({ title: "Arsipkan proyek?", body: `Proyek <b>${esc(p.name)}</b> akan diarsipkan dan disembunyikan dari halaman publik.`, ok: "Arsipkan", danger: true })) return;
        run(b, async () => { await api("POST", "/developer/projects/" + p.id + "/archive"); await load(); renderProjects(); }, "Proyek diarsipkan.");
      });
    }

    async function openProjectForm(p) {
      const v = await dlg({
        title: p ? "Edit Proyek" : "Tambah Proyek Baru",
        ok: "Simpan",
        fields: [
          { id: "name", label: "Nama Proyek *", value: p?.name || "", req: 1 },
          { id: "slug", label: "Slug Unik", value: p?.slug || "", ph: "otomatis jika kosong" },
          { id: "category", label: "Kategori", value: p?.category || "Produk" },
          { id: "version", label: "Versi", value: p?.version || "" },
          { id: "status", label: "Status Proyek", type: "select", value: p?.status || "Aktif", opts: state.meta.PROJECT_STATUSES.map((s) => [s, s]) },
          { id: "logo", label: "URL Logo / Gambar (opsional)", value: p?.logo || "", ph: "/assets/logo-ayasoft.png" },
          { id: "shortDesc", label: "Deskripsi Singkat", value: p?.shortDesc || "" },
          { id: "fullDesc", label: "Deskripsi Lengkap", value: p?.fullDesc || "" },
          { id: "techs", label: "Teknologi (pisahkan koma)", value: (p?.techs || []).join(", ") },
          { id: "productUrl", label: "URL Produk", value: p?.productUrl || "" },
          { id: "docsUrl", label: "URL Dokumentasi", value: p?.docsUrl || "" },
          { id: "repoUrl", label: "URL Repositori Publik", value: p?.repoUrl || "" },
          { id: "order", label: "Urutan Tampilan", type: "number", value: String(p?.order || (state.data.projects.length + 1)) },
        ],
      });
      if (!v) return;
      await run(null, async () => {
        const payload = { ...v, published: p ? p.published : true };
        if (p) await api("PUT", "/developer/projects/" + p.id, payload);
        else await api("POST", "/developer/projects", payload);
        await load(); renderProjects();
      }, p ? "Proyek diperbarui." : "Proyek ditambahkan.");
    }

    // 5. TEKNOLOGI & ARSITEKTUR
    function renderTechnologies() {
      const list = (state.data.technologies || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
      shell(`
        <div class="bar"><div class="sub">Tampilkan hanya teknologi yang benar-benar digunakan dalam ekosistem AyaSoft.</div><button class="btn pri sm" id="tAdd" type="button">+ Tambah Teknologi</button></div>
        <div class="card">
          ${table([
            ["Urutan", (t) => `<code>#${t.order || 0}</code>`],
            ["Teknologi", (t) => `<b>${esc(t.name)}</b> <span class="sub">${esc(t.usage || "")}</span><br><span class="sub">${esc(t.desc || "")}</span>`],
            ["Kategori", (t) => badge(t.category, "pri")],
            ["Status", (t) => t.published ? badge("Terbit", "ok") : badge("Tersembunyi", "warn")],
            ["Aksi", (t) => `<button class="btn sm" data-te="${esc(t.id)}">Edit</button> <button class="btn sm" data-tt="${esc(t.id)}">${t.published ? "Sembunyikan" : "Terbitkan"}</button> <button class="btn sm err" data-td="${esc(t.id)}">Hapus</button>`],
          ], list, { size: 15 })}
        </div>
      `);
      $("#tAdd").onclick = () => openTechForm(null);
      document.querySelectorAll("[data-te]").forEach((b) => b.onclick = () => openTechForm(list.find((x) => x.id === b.dataset.te)));
      document.querySelectorAll("[data-tt]").forEach((b) => b.onclick = () => {
        const t = list.find((x) => x.id === b.dataset.tt);
        run(b, async () => { await api("PUT", "/developer/technologies/" + t.id, { ...t, published: !t.published }); await load(); renderTechnologies(); }, t.published ? "Teknologi disembunyikan." : "Teknologi diterbitkan.");
      });
      document.querySelectorAll("[data-td]").forEach((b) => b.onclick = async () => {
        const t = list.find((x) => x.id === b.dataset.td);
        if (!await dlg({ title: "Hapus teknologi?", body: esc(t.name), ok: "Hapus", danger: true })) return;
        run(b, async () => { await api("DELETE", "/developer/technologies/" + t.id); await load(); renderTechnologies(); }, "Teknologi dihapus.");
      });
    }

    async function openTechForm(t) {
      const v = await dlg({
        title: t ? "Edit Teknologi" : "Tambah Teknologi",
        ok: "Simpan",
        fields: [
          { id: "name", label: "Nama Teknologi *", value: t?.name || "", req: 1 },
          { id: "category", label: "Kategori", type: "select", value: t?.category || state.meta.TECH_CATEGORIES[0], opts: state.meta.TECH_CATEGORIES.map((c) => [c, c]) },
          { id: "usage", label: "Fungsi / Penggunaan", value: t?.usage || "" },
          { id: "desc", label: "Deskripsi", value: t?.desc || "" },
          { id: "icon", label: "Label Ikon Singkat (mis. JS, WA)", value: t?.icon || "" },
          { id: "order", label: "Urutan", type: "number", value: String(t?.order || (state.data.technologies.length + 1)) },
        ],
      });
      if (!v) return;
      await run(null, async () => {
        const payload = { ...v, published: t ? t.published : true };
        if (t) await api("PUT", "/developer/technologies/" + t.id, payload);
        else await api("POST", "/developer/technologies", payload);
        await load(); renderTechnologies();
      }, t ? "Teknologi diperbarui." : "Teknologi ditambahkan.");
    }

    // 6. RIWAYAT PENGEMBANGAN
    function renderChangelogs() {
      const list = (state.data.changelogs || []).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      const stB = (s) => badge(s, { published: "ok", draft: "warn", archived: "err" }[s] || "");
      shell(`
        <div class="bar"><div class="sub">Draft tidak tampil di halaman publik. Mengedit changelog tidak mengubah versi aplikasi.</div><button class="btn pri sm" id="cAdd" type="button">+ Tambah Rilis</button></div>
        <div class="card">
          ${table([
            ["Versi", (c) => `<code>${esc(c.version)}</code><br><span class="sub">${esc(c.date)}</span>`],
            ["Judul Pembaruan", (c) => `<b>${esc(c.title)}</b><br><span class="sub">${esc(c.category)} · ${(c.features || []).length} fitur · ${(c.fixes || []).length} fix</span>`],
            ["Status", (c) => stB(c.status)],
            ["Aksi", (c) => `<button class="btn sm" data-ce="${esc(c.id)}">Edit</button> <button class="btn sm" data-cp="${esc(c.id)}">${c.status === "published" ? "Draft" : "Terbitkan"}</button> ${c.status !== "archived" ? `<button class="btn sm err" data-ca="${esc(c.id)}">Arsipkan</button>` : ""}`],
          ], list, { size: 12 })}
        </div>
      `);
      $("#cAdd").onclick = () => openChangelogForm(null);
      document.querySelectorAll("[data-ce]").forEach((b) => b.onclick = () => openChangelogForm(list.find((x) => x.id === b.dataset.ce)));
      document.querySelectorAll("[data-cp]").forEach((b) => b.onclick = () => {
        const c = list.find((x) => x.id === b.dataset.cp);
        const next = c.status === "published" ? "draft" : "published";
        run(b, async () => { await api("PUT", "/developer/changelogs/" + c.id, { ...c, status: next }); await load(); renderChangelogs(); }, next === "published" ? "Changelog diterbitkan." : "Changelog dijadikan draft.");
      });
      document.querySelectorAll("[data-ca]").forEach((b) => b.onclick = async () => {
        const c = list.find((x) => x.id === b.dataset.ca);
        if (!await dlg({ title: "Arsipkan entri?", body: esc(c.version + " — " + c.title), ok: "Arsipkan", danger: true })) return;
        run(b, async () => { await api("POST", "/developer/changelogs/" + c.id + "/archive"); await load(); renderChangelogs(); }, "Entri diarsipkan.");
      });
    }

    async function openChangelogForm(c) {
      const v = await dlg({
        title: c ? "Edit Riwayat Pengembangan" : "Tambah Riwayat Pengembangan",
        ok: "Simpan",
        fields: [
          { id: "version", label: "Versi Rilis *", value: c?.version || "", req: 1, ph: "v2.4.0" },
          { id: "title", label: "Judul Pembaruan *", value: c?.title || "", req: 1 },
          { id: "date", label: "Tanggal Rilis", type: "date", value: c?.date || new Date().toISOString().slice(0, 10) },
          { id: "category", label: "Kategori Perubahan", value: c?.category || "Pembaruan" },
          { id: "features", label: "Fitur Baru (pisahkan dengan ; )", value: (c?.features || []).join("; ") },
          { id: "fixes", label: "Perbaikan Bug (pisahkan dengan ; )", value: (c?.fixes || []).join("; ") },
          { id: "security", label: "Peningkatan Keamanan (pisahkan dengan ; )", value: (c?.security || []).join("; ") },
          { id: "notes", label: "Catatan Tambahan", value: c?.notes || "" },
          { id: "status", label: "Status", type: "select", value: c?.status || "draft", opts: [["draft", "Draft"], ["published", "Terbit"]] },
        ],
      });
      if (!v) return;
      const split = (s) => String(s || "").split(";").map((x) => x.trim()).filter(Boolean);
      const payload = { ...v, features: split(v.features), fixes: split(v.fixes), security: split(v.security) };
      await run(null, async () => {
        if (c) await api("PUT", "/developer/changelogs/" + c.id, payload);
        else await api("POST", "/developer/changelogs", payload);
        await load(); renderChangelogs();
      }, "Riwayat pengembangan disimpan.");
    }

    // 7. KONTAK & KANAL RESMI
    function renderContacts() {
      const c = state.data.contacts;
      shell(`
        <div class="card">
          <h3 style="margin-top:0">Kontak & Kanal Resmi</h3>
          <p class="sub">Kolom yang dikosongkan tidak akan ditampilkan di halaman publik.</p>
          <div class="grid g2">
            <div class="fld"><label>WhatsApp Developer / CS (angka, mis. 62831...)</label><input id="cWa" value="${esc(c.whatsapp)}"></div>
            <div class="fld"><label>Email Resmi</label><input id="cMail" value="${esc(c.email)}"></div>
            <div class="fld"><label>Saluran WhatsApp (URL)</label><input id="cCh" value="${esc(c.whatsappChannel)}"></div>
            <div class="fld"><label>Website Utama (URL)</label><input id="cWeb" value="${esc(c.website)}"></div>
            <div class="fld"><label>Repositori Publik (URL, opsional)</label><input id="cRepo" value="${esc(c.repoUrl)}"></div>
            <div class="fld"><label>Tautan Dokumentasi (URL, opsional)</label><input id="cDocs" value="${esc(c.docsUrl)}"></div>
          </div>
          <div class="row2" style="margin-top:12px"><button class="btn pri" id="cSave" type="button">Simpan Kontak</button></div>
        </div>
      `);
      $("#cSave").onclick = (e) => run(e.currentTarget, async () => {
        await api("PUT", "/developer/contacts", {
          whatsapp: $("#cWa").value.trim(),
          email: $("#cMail").value.trim(),
          whatsappChannel: $("#cCh").value.trim(),
          website: $("#cWeb").value.trim(),
          repoUrl: $("#cRepo").value.trim(),
          docsUrl: $("#cDocs").value.trim(),
        });
        await load(); renderContacts();
      }, "Kontak & kanal resmi disimpan.");
    }

    // 8. DOKUMENTASI & PUSAT BANTUAN
    function renderDocs() {
      const list = state.data.docs || [];
      shell(`
        <div class="bar"><div class="sub">Kelola tautan pusat bantuan (Tiket, Changelog, Pricing, Syarat, Privasi, FAQ) atau artikel dokumentasi.</div><button class="btn pri sm" id="dAdd" type="button">+ Tambah Dokumen</button></div>
        <div class="card">
          ${table([
            ["Judul", (d) => `<b>${esc(d.title)}</b><br><span class="sub">${esc(d.summary || "")}</span>`],
            ["Kategori", (d) => badge(d.category, "pri")],
            ["Tautan / Slug", (d) => `<code>${esc(d.url || "/" + d.slug)}</code>`],
            ["Status", (d) => d.status === "published" ? badge("Terbit", "ok") : badge("Draft", "warn")],
            ["Aksi", (d) => `<button class="btn sm" data-de="${esc(d.id)}">Edit</button> <button class="btn sm err" data-dd="${esc(d.id)}">Hapus</button>`],
          ], list, { size: 15 })}
        </div>
      `);
      $("#dAdd").onclick = () => openDocForm(null);
      document.querySelectorAll("[data-de]").forEach((b) => b.onclick = () => openDocForm(list.find((x) => x.id === b.dataset.de)));
      document.querySelectorAll("[data-dd]").forEach((b) => b.onclick = async () => {
        const d = list.find((x) => x.id === b.dataset.dd);
        if (!await dlg({ title: "Hapus dokumen?", body: esc(d.title), ok: "Hapus", danger: true })) return;
        run(b, async () => { await api("DELETE", "/developer/docs/" + d.id); await load(); renderDocs(); }, "Dokumen dihapus.");
      });
    }

    async function openDocForm(d) {
      const v = await dlg({
        title: d ? "Edit Dokumentasi" : "Tambah Dokumentasi",
        ok: "Simpan",
        fields: [
          { id: "title", label: "Judul *", value: d?.title || "", req: 1 },
          { id: "slug", label: "Slug", value: d?.slug || "" },
          { id: "category", label: "Kategori", value: d?.category || "Dokumentasi" },
          { id: "url", label: "URL Tautan (mis. /ticket, /faq)", value: d?.url || "" },
          { id: "summary", label: "Ringkasan", value: d?.summary || "" },
          { id: "content", label: "Isi Konten (opsional)", value: d?.content || "" },
          { id: "status", label: "Status", type: "select", value: d?.status || "published", opts: [["published", "Terbit"], ["draft", "Draft"]] },
        ],
      });
      if (!v) return;
      await run(null, async () => {
        if (d) await api("PUT", "/developer/docs/" + d.id, v);
        else await api("POST", "/developer/docs", v);
        await load(); renderDocs();
      }, "Dokumen disimpan.");
    }

    // 9. PENGATURAN PUBLIKASI
    function renderPublication() {
      const pub = state.data.publication;
      let order = pub.sectionOrder.slice();
      let vis = { ...pub.sectionVisibility };
      const draw = () => {
        shell(`
          <div class="card">
            <div class="row2" style="justify-content:space-between;align-items:center;margin-bottom:10px">
              <div><h3 style="margin:0">Urutan & Visibilitas Bagian Halaman Developer</h3><div class="sub">Terakhir diperbarui: ${fd(pub.updatedAt)}</div></div>
              <a class="btn sm" href="/developer?preview=1" target="_blank" rel="noopener">Pratinjau</a>
            </div>
            <div id="pubList">
              ${order.map((k, i) => `
                <div class="row2" style="justify-content:space-between;align-items:center;padding:10px 12px;margin-bottom:8px;border-radius:12px;background:var(--bg2);border:1px solid var(--line)">
                  <div><b>${i + 1}. ${esc(SEC_LABELS[k] || k)}</b> ${vis[k] !== false ? badge("Tampil", "ok") : badge("Tersembunyi", "warn")}</div>
                  <div class="row2">
                    <button class="btn sm" type="button" data-up="${i}" ${i === 0 ? "disabled" : ""}>Naik</button>
                    <button class="btn sm" type="button" data-dn="${i}" ${i === order.length - 1 ? "disabled" : ""}>Turun</button>
                    <button class="btn sm" type="button" data-vis="${k}">${vis[k] !== false ? "Sembunyikan" : "Tampilkan"}</button>
                  </div>
                </div>
              `).join("")}
            </div>
            <div class="row2" style="margin-top:12px"><button class="btn pri" id="pubSave" type="button">Simpan Publikasi</button></div>
          </div>
        `);
        document.querySelectorAll("[data-up]").forEach((b) => b.onclick = () => {
          const i = +b.dataset.up; [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw();
        });
        document.querySelectorAll("[data-dn]").forEach((b) => b.onclick = () => {
          const i = +b.dataset.dn; [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw();
        });
        document.querySelectorAll("[data-vis]").forEach((b) => b.onclick = () => {
          const k = b.dataset.vis; vis[k] = vis[k] === false; draw();
        });
        $("#pubSave").onclick = (e) => run(e.currentTarget, async () => {
          await api("PUT", "/developer/publication", { sectionOrder: order, sectionVisibility: vis });
          await load(); renderPublication();
        }, "Pengaturan publikasi disimpan.");
      };
      draw();
    }

    async function renderDeveloperModule() {
      await load();
      render();
    }
    renderDeveloperModule.onPage = (p) => { projPg = p; if (tab === "projects") renderProjects(); };
    return renderDeveloperModule;
  };
})();
