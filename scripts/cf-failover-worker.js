/**
 * Cloudflare Worker: Zero-Downtime Origin Failover for AyaSoft
 *
 * Cara pakai di Cloudflare Dashboard:
 * 1. Workers & Pages -> Create Worker -> tempel kode ini.
 * 2. Ganti PRIMARY_ORIGIN & BACKUP_ORIGIN dengan IP:PORT / subdomain masing-masing server Pterodactyl.
 *    - Primary: server 03866eb6
 *    - Backup : server 28d9659e
 * 3. Tambahkan Route: ayasoft.my.id/* -> Worker ini.
 */

const PRIMARY_ORIGIN = "https://primary.ayasoft.my.id";
const BACKUP_ORIGIN = "https://backup.ayasoft.my.id";

async function forwardTo(origin, request, timeoutMs = 5000) {
  const url = new URL(request.url);
  const target = new URL(origin);
  url.protocol = target.protocol;
  url.hostname = target.hostname;
  url.port = target.port;

  const init = {
    method: request.method,
    headers: request.headers,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.clone().arrayBuffer();
  }
  return fetch(url.toString(), init);
}

export default {
  async fetch(request) {
    try {
      const res = await forwardTo(PRIMARY_ORIGIN, request, 5000);
      if (res.status !== 502 && res.status !== 503 && res.status !== 504) {
        return res;
      }
    } catch (_) {
      // Primary sedang restart / timeout -> lanjut ke backup
    }
    return forwardTo(BACKUP_ORIGIN, request, 15000);
  },
};
