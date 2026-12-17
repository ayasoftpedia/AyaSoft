// Auto-sync kode terbaru dari GitHub saat server dijalankan di container Pterodactyl.
// Tidak berjalan di Windows / lingkungan lokal agar perubahan lokal tidak tertimpa.
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const isPterodactyl =
  process.platform === "linux" &&
  (process.cwd() === "/home/container" || Boolean(process.env.P_SERVER_UUID));

if (!isPterodactyl) {
  process.exit(0);
}

const repoDir = process.cwd();
const gitDir = path.join(repoDir, ".git");
const repoUrl = process.env.GIT_ADDRESS || "https://github.com/Raflyrap/ayasoft.git";
const branch = process.env.BRANCH || "main";

function run(cmd) {
  return execSync(cmd, { cwd: repoDir, stdio: "inherit" });
}

function out(cmd) {
  return execSync(cmd, { cwd: repoDir, encoding: "utf8" }).trim();
}

try {
  if (!fs.existsSync(gitDir)) {
    console.log("[ptero-sync] Folder .git belum ada, inisialisasi repo dari", repoUrl);
    run("git init");
    run(`git remote add origin ${repoUrl}`);
  } else {
    try {
      run(`git remote set-url origin ${repoUrl}`);
    } catch {}
  }

  let beforePkg = "";
  try {
    beforePkg = fs.readFileSync(path.join(repoDir, "package.json"), "utf8");
  } catch {}

  console.log(`[ptero-sync] Mengambil commit terbaru (${branch})...`);
  run(`git fetch origin ${branch} --depth=1`);
  run(`git reset --hard origin/${branch}`);

  const commit = out("git rev-parse --short HEAD");
  console.log(`[ptero-sync] Sinkron ke commit ${commit}.`);

  let afterPkg = "";
  try {
    afterPkg = fs.readFileSync(path.join(repoDir, "package.json"), "utf8");
  } catch {}

  if (beforePkg && afterPkg && beforePkg !== afterPkg) {
    console.log("[ptero-sync] package.json berubah, menjalankan npm install...");
    run("npm install --omit=dev");
  }

  // Pastikan Chrome Puppeteer terpasang untuk /api/iqc (3scode/iqc-generator)
  const chromeCacheDir = path.join(process.env.HOME || "/home/container", ".cache", "puppeteer", "chrome");
  if (!fs.existsSync(chromeCacheDir)) {
    console.log("[ptero-sync] Memasang Chrome Puppeteer untuk renderer iQC...");
    try { run("npx puppeteer browsers install chrome"); } catch (e) { console.error("[ptero-sync] Gagal install Chrome:", e.message); }
  }
} catch (err) {
  console.error("[ptero-sync] Gagal auto-sync:", err && err.message ? err.message : err);
  // Jangan gagalkan startup jika jaringan GitHub sementara bermasalah
  process.exit(0);
}
