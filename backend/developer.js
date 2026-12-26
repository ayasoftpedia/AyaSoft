// Modul penyimpanan permanen & validasi untuk Manajemen Developer AyaSoft.
// Data disimpan di DATA_DIR/developer-content.json agar aman saat deploy ulang.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DATA_DIR } = require("./config");

const FILE = path.join(DATA_DIR, "developer-content.json");
const DEFAULTS_FILE = path.join(__dirname, "defaults.json");
const PKG_FILE = path.join(__dirname, "..", "package.json");
const CHANGELOG_FILE = path.join(__dirname, "..", "CHANGELOG.md");

const SECTION_KEYS = ["profile", "stats", "projects", "technologies", "changelogs", "contacts", "docs"];
const PROJECT_STATUSES = ["Aktif", "Dalam Pengembangan", "Pemeliharaan", "Diarsipkan"];
const TECH_CATEGORIES = ["Bahasa Pemrograman", "Framework", "Database", "API & Integrasi", "Infrastruktur", "Deployment", "Tools Pengembangan"];
const CHANGELOG_STATUSES = ["draft", "published", "archived"];
const DOC_STATUSES = ["draft", "published"];

function uid() {
  return crypto.randomBytes(6).toString("hex");
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function isValidUrl(u) {
  if (!u) return true;
  if (String(u).startsWith("/")) return true;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidEmail(e) {
  if (!e) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e).trim());
}

function isValidWa(w) {
  if (!w) return true;
  const digits = String(w).replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 16;
}

function parseSemver(v) {
  const m = String(v || "").match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}
function pickHighestVersion(list) {
  let best = "";
  let bestNum = [0, 0, 0];
  for (const raw of list) {
    const m = String(raw || "").match(/v?(\d+\.\d+\.\d+)/i);
    if (!m) continue;
    const cur = parseSemver(m[1]);
    if (cur[0] > bestNum[0] || (cur[0] === bestNum[0] && (cur[1] > bestNum[1] || (cur[1] === bestNum[1] && cur[2] > bestNum[2])))) {
      bestNum = cur;
      best = `v${m[1]}`;
    }
  }
  return best;
}

function getAutoStats() {
  let commandCount = 0;
  try {
    const def = JSON.parse(fs.readFileSync(DEFAULTS_FILE, "utf8"));
    if (Array.isArray(def.commands)) commandCount = def.commands.length;
  } catch {}
  const candidates = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG_FILE, "utf8"));
    if (pkg.version) candidates.push(`v${pkg.version}`);
  } catch {}
  try {
    const cl = fs.readFileSync(CHANGELOG_FILE, "utf8");
    const m = cl.match(/v(\d+\.\d+\.\d+)/i);
    if (m) candidates.push(`v${m[1]}`);
  } catch {}
  const latestVersion = pickHighestVersion(candidates) || "v2.5.0";
  return {
    commandCount,
    platformsCount: 3, // WhatsApp, Telegram, Discord
    platformsLabel: "WhatsApp, Telegram, Discord",
    latestVersion,
    computedAt: Date.now(),
  };
}

function defaultData() {
  const now = Date.now();
  const auto = getAutoStats();
  return {
    profile: {
      name: "Satya",
      role: "Founder & Lead Developer AyaSoft",
      avatar: "/assets/logo-ayasoft.png",
      shortBio: "Pengembang utama platform otomasi bot multi-platform AyaSoft (WhatsApp, Telegram, Discord).",
      fullBio: "AyaSoft dirancang dan dikembangkan oleh Satya di Indonesia untuk membantu pemilik komunitas, kreator, dan bisnis mengelola bot multi-platform secara stabil, aman, dan mudah melalui panel web terpadu.",
      focus: "Bot Multi-Platform, Real-time Automation, Sistem Dashboard & Keamanan",
      website: "https://ayasoft.my.id",
      contactUrl: "",
      published: true,
      updatedAt: now,
    },
    stats: {
      commandCount: { mode: "auto", manualValue: "", label: "Command Bot", source: "backend/defaults.json" },
      platformsCount: { mode: "auto", manualValue: "", label: "Platform Terintegrasi", source: "WhatsApp, Telegram, Discord" },
      latestVersion: { mode: "auto", manualValue: "", label: "Versi Terbaru", source: "package.json" },
      extras: [],
      updatedAt: now,
    },
    projects: [
      {
        id: "proj-ayasoft-dashboard",
        name: "AyaSoft Dashboard",
        slug: "ayasoft-dashboard",
        shortDesc: "Panel web terpadu untuk mengelola bot, konfigurasi, statistik, dan custom script.",
        fullDesc: "Antarmuka Soft UI responsif dengan manajemen sesi per pengguna, kontrol bot real-time, dan WhatsApp Web terintegrasi.",
        category: "Dashboard Web",
        logo: "/assets/logo-ayasoft.png",
        techs: ["Node.js", "Express", "Soft UI"],
        version: auto.latestVersion || "v2.4.0",
        status: "Aktif",
        productUrl: "/dashboard",
        docsUrl: "/changelog",
        repoUrl: "",
        order: 1,
        published: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "proj-ayasoft-wa",
        name: "AyaSoft WhatsApp Bot",
        slug: "ayasoft-whatsapp-bot",
        shortDesc: "Bot WhatsApp multi-device dengan ratusan command grup, utilitas, media, dan game.",
        fullDesc: "Dibangun di atas protokol WhatsApp multi-device dengan sistem proteksi grup, auto-respon, stiker, dan pairing cepat.",
        category: "WhatsApp Bot",
        logo: "/assets/logo-ayasoft.png",
        techs: ["Node.js", "Baileys", "Sharp"],
        version: auto.latestVersion || "v2.4.0",
        status: "Aktif",
        productUrl: "/dashboard",
        docsUrl: "/command",
        repoUrl: "",
        order: 2,
        published: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "proj-ayasoft-tg",
        name: "AyaSoft Telegram Bot",
        slug: "ayasoft-telegram-bot",
        shortDesc: "Otomasi bot Telegram dengan pengaturan command dan menu langsung dari dashboard.",
        fullDesc: "Terintegrasi dengan panel web AyaSoft untuk pengelolaan token bot, command aktif, dan menu Telegram.",
        category: "Telegram Bot",
        logo: "/assets/logo-ayasoft.png",
        techs: ["Node.js", "Telegram Bot API"],
        version: auto.latestVersion || "v2.4.0",
        status: "Aktif",
        productUrl: "/telegram",
        docsUrl: "/command-telegram",
        repoUrl: "",
        order: 3,
        published: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "proj-ayasoft-dc",
        name: "AyaSoft Discord Bot",
        slug: "ayasoft-discord-bot",
        shortDesc: "Bot Discord untuk moderasi dan utilitas server yang dikelola dari satu akun AyaSoft.",
        fullDesc: "Mendukung pengaturan command, menu, dan pemantauan status bot Discord secara terpusat.",
        category: "Discord Bot",
        logo: "/assets/logo-ayasoft.png",
        techs: ["Node.js", "Discord.js"],
        version: auto.latestVersion || "v2.4.0",
        status: "Aktif",
        productUrl: "/discord",
        docsUrl: "/command-discord",
        repoUrl: "",
        order: 4,
        published: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    technologies: [
      { id: "tech-node", name: "Node.js", category: "Bahasa Pemrograman", desc: "Runtime JavaScript sisi server untuk backend dan engine bot.", icon: "JS", usage: "Backend & Bot Engine", order: 1, published: true, updatedAt: now },
      { id: "tech-express", name: "Express.js", category: "Framework", desc: "Framework REST API dan routing halaman web AyaSoft.", icon: "EX", usage: "Web & API Server", order: 2, published: true, updatedAt: now },
      { id: "tech-baileys", name: "Baileys", category: "API & Integrasi", desc: "Integrasi protokol WhatsApp multi-device secara langsung.", icon: "WA", usage: "WhatsApp Bot", order: 3, published: true, updatedAt: now },
      { id: "tech-cloudflare", name: "Cloudflare Tunnel", category: "Infrastruktur", desc: "Koneksi aman dan proteksi trafik untuk layanan web.", icon: "CF", usage: "Networking & Security", order: 4, published: true, updatedAt: now },
    ],
    changelogs: [
      {
        id: "cl-dev-panel",
        version: auto.latestVersion || "v2.0.0",
        title: "Integrasi Manajemen Developer & Pembaruan Ekosistem",
        date: new Date().toISOString().slice(0, 10),
        category: "Pembaruan Platform",
        features: ["Halaman Tentang Developer terintegrasi dengan data dinamis", "Modul Manajemen Developer di Panel Admin"],
        fixes: ["Perbaikan format info grup dan cek saluran WhatsApp"],
        security: ["Validasi sesi dan hak akses admin pada API manajemen konten"],
        notes: "Pembaruan dikelola langsung melalui Panel Admin AyaSoft.",
        status: "published",
        updatedAt: now,
      },
    ],
    contacts: {
      whatsapp: "",
      email: "notify@ayasoft.my.id",
      whatsappChannel: "",
      website: "https://ayasoft.my.id",
      repoUrl: "",
      docsUrl: "/dokumentasi",
      updatedAt: now,
    },
    docs: [
      { id: "doc-guide", title: "Dokumentasi Pengguna", slug: "dokumentasi-pengguna", summary: "Panduan lengkap setup bot, command, custom script, dan troubleshooting.", content: "", category: "Dokumentasi", url: "/dokumentasi", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-ticket", title: "Tiket Bantuan", slug: "tiket-bantuan", summary: "Kirim laporan kendala atau pertanyaan langsung ke tim AyaSoft.", content: "", category: "Pusat Bantuan", url: "/ticket", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-changelog", title: "Riwayat Pembaruan", slug: "riwayat-pembaruan", summary: "Catatan rilis fitur baru dan perbaikan bug terbaru.", content: "", category: "Dokumentasi", url: "/changelog", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-pricing", title: "Paket & Harga", slug: "paket-harga", summary: "Informasi paket langganan multi-platform AyaSoft.", content: "", category: "Layanan", url: "/pricing", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-terms", title: "Syarat & Ketentuan", slug: "syarat-ketentuan", summary: "Ketentuan penggunaan layanan dan kebijakan akun.", content: "", category: "Legal", url: "/terms", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-privacy", title: "Kebijakan Privasi", slug: "kebijakan-privasi", summary: "Penjelasan perlindungan data dan privasi pengguna.", content: "", category: "Legal", url: "/privacy", status: "published", publishedAt: now, updatedAt: now },
      { id: "doc-faq", title: "FAQ", slug: "faq", summary: "Pertanyaan yang sering diajukan seputar penggunaan bot.", content: "", category: "Pusat Bantuan", url: "/faq", status: "published", publishedAt: now, updatedAt: now },
    ],
    publication: {
      sectionOrder: [...SECTION_KEYS],
      sectionVisibility: {
        profile: true,
        stats: true,
        projects: true,
        technologies: true,
        changelogs: true,
        contacts: true,
        docs: true,
      },
      updatedAt: now,
    },
    updatedAt: now,
  };
}

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      const init = defaultData();
      save(init);
      return init;
    }
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const def = defaultData();
    const contacts = { ...def.contacts, ...(raw.contacts || {}) };
    if (String(contacts.whatsapp || "").replace(/\D/g, "") === "6283182359943") contacts.whatsapp = "";
    if (String(contacts.whatsappChannel || "").includes("0029VbEFLqrA89MfVnQlnQ3M")) contacts.whatsappChannel = "";
    const profile = { ...def.profile, ...(raw.profile || {}) };
    if (String(profile.contactUrl || "").includes("6283182359943")) profile.contactUrl = "";
    if (!contacts.docsUrl || contacts.docsUrl === "/changelog") contacts.docsUrl = "/dokumentasi";
    return {
      ...def,
      ...raw,
      profile,
      stats: { ...def.stats, ...(raw.stats || {}) },
      contacts,
      publication: {
        sectionOrder: Array.isArray(raw.publication?.sectionOrder) && raw.publication.sectionOrder.length
          ? raw.publication.sectionOrder.filter((k) => SECTION_KEYS.includes(k))
          : [...SECTION_KEYS],
        sectionVisibility: { ...def.publication.sectionVisibility, ...(raw.publication?.sectionVisibility || {}) },
        updatedAt: raw.publication?.updatedAt || def.publication.updatedAt,
      },
      projects: Array.isArray(raw.projects) ? raw.projects : def.projects,
      technologies: Array.isArray(raw.technologies) ? raw.technologies : def.technologies,
      changelogs: Array.isArray(raw.changelogs) ? raw.changelogs : def.changelogs,
      docs: Array.isArray(raw.docs) ? raw.docs : def.docs,
    };
  } catch {
    return defaultData();
  }
}

function save(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  data.updatedAt = Date.now();
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2), "utf8");
  return data;
}

function resolveStats(data) {
  const auto = getAutoStats();
  const st = data.stats || {};
  const pick = (key, autoVal, defaultLabel) => {
    const cfg = st[key] || { mode: "auto", manualValue: "", label: defaultLabel };
    const isManual = cfg.mode === "manual";
    const val = isManual ? String(cfg.manualValue || "").trim() : String(autoVal ?? "");
    return {
      key,
      label: cfg.label || defaultLabel,
      value: val || "-",
      mode: isManual ? "manual" : "auto",
      source: isManual ? "Manual (Admin)" : (cfg.source || "Otomatis"),
    };
  };
  const items = [
    pick("commandCount", auto.commandCount ? `${auto.commandCount}+` : "", "Command Bot"),
    pick("platformsCount", auto.platformsCount, "Platform Terintegrasi"),
    pick("latestVersion", auto.latestVersion, "Versi Terbaru"),
  ];
  for (const ex of (Array.isArray(st.extras) ? st.extras : [])) {
    if (ex && ex.label && ex.value) {
      items.push({
        key: ex.id || uid(),
        label: String(ex.label).trim(),
        value: String(ex.value).trim(),
        mode: "manual",
        source: ex.source ? String(ex.source).trim() : "Manual (Admin)",
      });
    }
  }
  return { items, auto };
}

function getSummary(data) {
  const p = data.profile || {};
  const profileFields = [p.name, p.role, p.avatar, p.shortBio, p.fullBio, p.focus, p.website];
  const filled = profileFields.filter((v) => String(v || "").trim().length > 0).length;
  const profileCompleteness = Math.round((filled / profileFields.length) * 100);
  const projects = data.projects || [];
  const changelogs = data.changelogs || [];
  const vis = data.publication?.sectionVisibility || {};
  const activeSections = SECTION_KEYS.filter((k) => vis[k] !== false).length;
  return {
    profileCompleteness,
    profilePublished: !!p.published,
    totalProjects: projects.length,
    publishedProjects: projects.filter((x) => x.published && x.status !== "Diarsipkan").length,
    inDevProjects: projects.filter((x) => x.status === "Dalam Pengembangan").length,
    archivedProjects: projects.filter((x) => x.status === "Diarsipkan").length,
    totalTechnologies: (data.technologies || []).length,
    totalChangelogs: changelogs.length,
    publishedChangelogs: changelogs.filter((x) => x.status === "published").length,
    draftChangelogs: changelogs.filter((x) => x.status === "draft").length,
    totalDocs: (data.docs || []).length,
    activeSections,
    totalSections: SECTION_KEYS.length,
    lastUpdatedAt: data.updatedAt || Date.now(),
  };
}

function getAdminData() {
  const data = load();
  return {
    data,
    summary: getSummary(data),
    resolvedStats: resolveStats(data),
    meta: { SECTION_KEYS, PROJECT_STATUSES, TECH_CATEGORIES, CHANGELOG_STATUSES, DOC_STATUSES },
  };
}

function getPublicData(allowDraft = false) {
  const data = load();
  const pub = data.publication || {};
  const vis = pub.sectionVisibility || {};
  const order = (pub.sectionOrder || SECTION_KEYS).filter((k) => SECTION_KEYS.includes(k));
  for (const k of SECTION_KEYS) if (!order.includes(k)) order.push(k);

  const profileOk = allowDraft || !!data.profile.published;
  const projects = (data.projects || [])
    .filter((x) => allowDraft ? x.status !== "Diarsipkan" : (x.published && x.status !== "Diarsipkan"))
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const technologies = (data.technologies || [])
    .filter((x) => allowDraft || x.published)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const changelogs = (data.changelogs || [])
    .filter((x) => allowDraft ? x.status !== "archived" : x.status === "published")
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const docs = (data.docs || [])
    .filter((x) => allowDraft || x.status === "published");

  const c = data.contacts || {};
  const contacts = {
    whatsapp: String(c.whatsapp || "").trim(),
    email: String(c.email || "").trim(),
    whatsappChannel: String(c.whatsappChannel || "").trim(),
    website: String(c.website || "").trim(),
    repoUrl: String(c.repoUrl || "").trim(),
    docsUrl: String(c.docsUrl || "").trim(),
  };

  const resolved = resolveStats(data);
  return {
    preview: !!allowDraft,
    sectionOrder: order,
    sectionVisibility: vis,
    profile: profileOk ? data.profile : null,
    stats: resolved.items,
    devInfo: {
      startDate: "November 2026",
      latestRelease: changelogs[0]?.date || new Date(data.updatedAt || Date.now()).toISOString().slice(0, 10),
      latestVersion: resolved.auto.latestVersion || "-",
      timezone: "Indonesia (WIB · UTC+7)",
      devStatus: "Aktif & Berkelanjutan",
    },
    projects,
    technologies,
    changelogs,
    contacts,
    docs,
    updatedAt: data.updatedAt,
  };
}

// ---------- Mutators with server-side validation ----------

function updateProfile(body) {
  const data = load();
  const name = String(body.name || "").trim().slice(0, 80);
  const role = String(body.role || "").trim().slice(0, 120);
  const avatar = String(body.avatar || "").trim().slice(0, 300);
  const shortBio = String(body.shortBio || "").trim().slice(0, 300);
  const fullBio = String(body.fullBio || "").trim().slice(0, 2000);
  const focus = String(body.focus || "").trim().slice(0, 300);
  const website = String(body.website || "").trim().slice(0, 200);
  const contactUrl = String(body.contactUrl || "").trim().slice(0, 200);
  if (!name) throw new Error("Nama developer wajib diisi.");
  if (!isValidUrl(website)) throw new Error("Format URL website resmi tidak valid.");
  if (!isValidUrl(contactUrl)) throw new Error("Format URL tautan kontak tidak valid.");
  if (avatar && !isValidUrl(avatar)) throw new Error("Format URL avatar tidak valid.");

  data.profile = {
    name,
    role,
    avatar: avatar || "/assets/logo-ayasoft.png",
    shortBio,
    fullBio,
    focus,
    website,
    contactUrl,
    published: body.published !== undefined ? !!body.published : data.profile.published,
    updatedAt: Date.now(),
  };
  save(data);
  return data.profile;
}

function updateStats(body) {
  const data = load();
  const cleanMetric = (key, fallbackLabel) => {
    const src = body[key] || {};
    const mode = src.mode === "manual" ? "manual" : "auto";
    return {
      mode,
      manualValue: String(src.manualValue || "").trim().slice(0, 40),
      label: String(src.label || fallbackLabel).trim().slice(0, 60) || fallbackLabel,
      source: String(src.source || data.stats[key]?.source || "").trim().slice(0, 80),
    };
  };
  const extras = Array.isArray(body.extras)
    ? body.extras.slice(0, 8).map((x) => ({
        id: x.id || uid(),
        label: String(x.label || "").trim().slice(0, 60),
        value: String(x.value || "").trim().slice(0, 40),
        source: String(x.source || "Manual").trim().slice(0, 80),
      })).filter((x) => x.label && x.value)
    : (data.stats.extras || []);

  data.stats = {
    commandCount: cleanMetric("commandCount", "Command Bot"),
    platformsCount: cleanMetric("platformsCount", "Platform Terintegrasi"),
    latestVersion: cleanMetric("latestVersion", "Versi Terbaru"),
    extras,
    updatedAt: Date.now(),
  };
  save(data);
  return resolveStats(data);
}

function upsertProject(id, body) {
  const data = load();
  const name = String(body.name || "").trim().slice(0, 100);
  if (!name) throw new Error("Nama proyek wajib diisi.");
  const slug = slugify(body.slug || name);
  if (!slug) throw new Error("Slug proyek tidak valid.");
  const dup = data.projects.find((p) => p.slug === slug && p.id !== id);
  if (dup) throw new Error(`Slug "${slug}" sudah digunakan oleh proyek lain.`);
  for (const [k, lbl] of [["logo", "Logo"], ["productUrl", "URL Produk"], ["docsUrl", "URL Dokumentasi"], ["repoUrl", "URL Repositori"]]) {
    if (body[k] && !isValidUrl(body[k])) throw new Error(`Format ${lbl} tidak valid.`);
  }
  const status = PROJECT_STATUSES.includes(body.status) ? body.status : "Aktif";
  const techs = Array.isArray(body.techs)
    ? body.techs.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
    : String(body.techs || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12);
  const now = Date.now();
  const existing = id ? data.projects.find((p) => p.id === id) : null;
  const item = {
    id: existing ? existing.id : `proj-${uid()}`,
    name,
    slug,
    shortDesc: String(body.shortDesc || "").trim().slice(0, 240),
    fullDesc: String(body.fullDesc || "").trim().slice(0, 2000),
    category: String(body.category || "Produk").trim().slice(0, 60),
    logo: String(body.logo || "").trim().slice(0, 300),
    techs,
    version: String(body.version || "").trim().slice(0, 30),
    status,
    productUrl: String(body.productUrl || "").trim().slice(0, 300),
    docsUrl: String(body.docsUrl || "").trim().slice(0, 300),
    repoUrl: String(body.repoUrl || "").trim().slice(0, 300),
    order: Number.isFinite(Number(body.order)) ? Number(body.order) : (existing ? existing.order : data.projects.length + 1),
    published: body.published !== undefined ? !!body.published : (existing ? existing.published : true),
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };
  if (existing) {
    const idx = data.projects.findIndex((p) => p.id === existing.id);
    data.projects[idx] = item;
  } else {
    data.projects.push(item);
  }
  save(data);
  return item;
}

function archiveProject(id) {
  const data = load();
  const item = data.projects.find((p) => p.id === id);
  if (!item) throw new Error("Proyek tidak ditemukan.");
  item.status = "Diarsipkan";
  item.published = false;
  item.updatedAt = Date.now();
  save(data);
  return item;
}

function upsertTechnology(id, body) {
  const data = load();
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) throw new Error("Nama teknologi wajib diisi.");
  const category = TECH_CATEGORIES.includes(body.category) ? body.category : TECH_CATEGORIES[0];
  const existing = id ? data.technologies.find((t) => t.id === id) : null;
  const item = {
    id: existing ? existing.id : `tech-${uid()}`,
    name,
    category,
    desc: String(body.desc || "").trim().slice(0, 300),
    icon: String(body.icon || "").trim().slice(0, 200),
    usage: String(body.usage || "").trim().slice(0, 100),
    order: Number.isFinite(Number(body.order)) ? Number(body.order) : (existing ? existing.order : data.technologies.length + 1),
    published: body.published !== undefined ? !!body.published : (existing ? existing.published : true),
    updatedAt: Date.now(),
  };
  if (existing) {
    const idx = data.technologies.findIndex((t) => t.id === existing.id);
    data.technologies[idx] = item;
  } else {
    data.technologies.push(item);
  }
  save(data);
  return item;
}

function deleteTechnology(id) {
  const data = load();
  const before = data.technologies.length;
  data.technologies = data.technologies.filter((t) => t.id !== id);
  if (data.technologies.length === before) throw new Error("Teknologi tidak ditemukan.");
  save(data);
  return true;
}

function upsertChangelog(id, body) {
  const data = load();
  const version = String(body.version || "").trim().slice(0, 40);
  const title = String(body.title || "").trim().slice(0, 140);
  if (!version || !title) throw new Error("Versi rilis dan judul pembaruan wajib diisi.");
  const status = CHANGELOG_STATUSES.includes(body.status) ? body.status : "draft";
  const toList = (v) => Array.isArray(v)
    ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
    : String(v || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
  const existing = id ? data.changelogs.find((c) => c.id === id) : null;
  const item = {
    id: existing ? existing.id : `cl-${uid()}`,
    version,
    title,
    date: String(body.date || new Date().toISOString().slice(0, 10)).trim().slice(0, 20),
    category: String(body.category || "Pembaruan").trim().slice(0, 60),
    features: toList(body.features),
    fixes: toList(body.fixes),
    security: toList(body.security),
    notes: String(body.notes || "").trim().slice(0, 1000),
    status,
    updatedAt: Date.now(),
  };
  if (existing) {
    const idx = data.changelogs.findIndex((c) => c.id === existing.id);
    data.changelogs[idx] = item;
  } else {
    data.changelogs.unshift(item);
  }
  save(data);
  return item;
}

function archiveChangelog(id) {
  const data = load();
  const item = data.changelogs.find((c) => c.id === id);
  if (!item) throw new Error("Entri changelog tidak ditemukan.");
  item.status = "archived";
  item.updatedAt = Date.now();
  save(data);
  return item;
}

function updateContacts(body) {
  const data = load();
  const whatsapp = String(body.whatsapp || "").trim();
  const email = String(body.email || "").trim();
  const whatsappChannel = String(body.whatsappChannel || "").trim();
  const website = String(body.website || "").trim();
  const repoUrl = String(body.repoUrl || "").trim();
  const docsUrl = String(body.docsUrl || "").trim();

  if (!isValidWa(whatsapp)) throw new Error("Format nomor WhatsApp tidak valid (gunakan 8–16 digit angka).");
  if (!isValidEmail(email)) throw new Error("Format email resmi tidak valid.");
  if (!isValidUrl(whatsappChannel)) throw new Error("Format URL Saluran WhatsApp tidak valid.");
  if (!isValidUrl(website)) throw new Error("Format URL Website Utama tidak valid.");
  if (!isValidUrl(repoUrl)) throw new Error("Format URL Repositori Publik tidak valid.");
  if (!isValidUrl(docsUrl)) throw new Error("Format URL Dokumentasi tidak valid.");

  data.contacts = {
    whatsapp: whatsapp ? whatsapp.replace(/\D/g, "") : "",
    email,
    whatsappChannel,
    website,
    repoUrl,
    docsUrl,
    updatedAt: Date.now(),
  };
  save(data);
  return data.contacts;
}

function upsertDoc(id, body) {
  const data = load();
  const title = String(body.title || "").trim().slice(0, 120);
  if (!title) throw new Error("Judul dokumen wajib diisi.");
  const slug = slugify(body.slug || title);
  if (!slug) throw new Error("Slug dokumen tidak valid.");
  const dup = data.docs.find((d) => d.slug === slug && d.id !== id);
  if (dup) throw new Error(`Slug "${slug}" sudah dipakai dokumen lain.`);
  const url = String(body.url || "").trim().slice(0, 300);
  if (url && !isValidUrl(url)) throw new Error("Format URL tautan dokumen tidak valid.");
  const status = DOC_STATUSES.includes(body.status) ? body.status : "draft";
  const now = Date.now();
  const existing = id ? data.docs.find((d) => d.id === id) : null;
  const item = {
    id: existing ? existing.id : `doc-${uid()}`,
    title,
    slug,
    summary: String(body.summary || "").trim().slice(0, 300),
    content: String(body.content || "").trim().slice(0, 10000),
    category: String(body.category || "Dokumentasi").trim().slice(0, 60),
    url,
    status,
    publishedAt: status === "published" ? (existing?.publishedAt || now) : (existing?.publishedAt || 0),
    updatedAt: now,
  };
  if (existing) {
    const idx = data.docs.findIndex((d) => d.id === existing.id);
    data.docs[idx] = item;
  } else {
    data.docs.push(item);
  }
  save(data);
  return item;
}

function deleteDoc(id) {
  const data = load();
  const before = data.docs.length;
  data.docs = data.docs.filter((d) => d.id !== id);
  if (data.docs.length === before) throw new Error("Dokumen tidak ditemukan.");
  save(data);
  return true;
}

function updatePublication(body) {
  const data = load();
  const order = Array.isArray(body.sectionOrder)
    ? body.sectionOrder.filter((k) => SECTION_KEYS.includes(k))
    : data.publication.sectionOrder;
  for (const k of SECTION_KEYS) if (!order.includes(k)) order.push(k);
  const vis = { ...data.publication.sectionVisibility };
  if (body.sectionVisibility && typeof body.sectionVisibility === "object") {
    for (const k of SECTION_KEYS) {
      if (body.sectionVisibility[k] !== undefined) vis[k] = !!body.sectionVisibility[k];
    }
  }
  data.publication = {
    sectionOrder: order,
    sectionVisibility: vis,
    updatedAt: Date.now(),
  };
  save(data);
  return data.publication;
}

module.exports = {
  getAdminData,
  getPublicData,
  updateProfile,
  updateStats,
  upsertProject,
  archiveProject,
  upsertTechnology,
  deleteTechnology,
  upsertChangelog,
  archiveChangelog,
  updateContacts,
  upsertDoc,
  deleteDoc,
  updatePublication,
};
