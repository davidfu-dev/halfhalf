# HalfHalf Deployment Runbook

Production stack: `halfhalf` (app) + `nginx` (SSE-safe reverse proxy) + `certbot` (Let's Encrypt, opt-in). One `docker compose up -d` brings up the full public demo with zero keys and zero passwords. Target: a single Ubuntu Linux VPS (1–2 GB RAM) serving a public zero-key guest demo.

---

## 0. Server Requirements

- 1 CPU / **≥1 GB RAM** (2 GB swap strongly recommended to absorb Chromium render spikes; 2 GB RAM is more comfortable)
- Docker + docker compose plugin
- A domain name (required for HTTPS / remote AI)
- Ubuntu 22.04+ or equivalent Linux distribution

---

## 1. Privacy Checklist (Run Before Going Public)

| Item | Status |
|---|---|
| `samples/` (real names/student IDs) excluded from image | ✅ `.dockerignore` excludes it; runtime image only copies `dist` + `node_modules` |
| `test/fixtures/` real review material excluded from runtime image | ✅ Builder layer only; `/api/fixtures` returns 404 in `NODE_ENV=production` |
| Git history containing sample photos | ⚠️ Purge with BFG before pushing to a public remote; or build locally and push only the image |
| Access code | Optional. Set `HALFHALF_ACCESS_CODE` for a private deployment. Empty = public demo (no 401 gate) |
| HTTPS | Required before inviting users to paste BYOK keys or personal material. Plain HTTP exposes everything to MITM |
| Task history on disk | ⚠️ `HALFHALF_DATA_DIR` (set by default in compose) writes user-imported document content to a volume. Owners are recorded as SHA-256 hashes only — no client ID or IP. Original upload files are never written to disk. Purged after 7 days. Remove the env var and volume to keep nothing |
| Anonymous client ID | ⚠️ `x-halfhalf-client` is browser-generated and accepted as-is. It is used for task isolation and quotas only — **not authentication**. Anyone with the ID can read that client's task results. Do not treat it as a permission boundary |
| Server AI keys | Keep `HALFHALF_AI_*` empty. The public demo is strictly BYOK. Setting a server key turns your deployment into a shared LLM proxy at your expense |

---

## 2. Build & Push (Do This on Your Dev Machine)

Do not build on a 1 GB VPS. Build locally and push to a registry.

```bash
# On Apple Silicon, always specify the target platform:
docker build --platform linux/amd64 -t <registry>/halfhalf:latest .
docker push <registry>/halfhalf:latest
```

Playwright's Chromium is installed by the npm package at build time — the browser version always matches `pnpm-lock.yaml`. No manual browser version alignment needed.

---

## 3. Deploy on the VPS

```bash
mkdir halfhalf && cd halfhalf
# Copy docker-compose.yml, nginx/, scripts/, and .env.example to the server
cp .env.example .env && vim .env    # set DOMAIN and LETSENCRYPT_EMAIL at minimum

# If using a pre-built image, replace `build: .` with your image name in docker-compose.yml
docker compose up -d
curl http://localhost/api/health    # {"status":"ok",...} = running
```

### Key Environment Variables

Full reference: `.env.example`.

| Variable | Purpose |
|---|---|
| `DOMAIN` | Your domain name (used by `scripts/init-letsencrypt.sh`) |
| `LETSENCRYPT_EMAIL` | Contact email for Let's Encrypt expiry notices |
| `HALFHALF_ACCESS_CODE` | Optional access gate. Empty = public demo, no 401 prompt |
| `HALFHALF_AI_ENDPOINT` / `MODEL` / `KEY` | Server-side AI key (leave empty for BYOK-only public demo) |
| `HALFHALF_SCENE_RATE_LIMIT` | Layout requests per IP per 10 min (default 20) |
| `HALFHALF_SCENE_MAX_CHARS` | Max Markdown payload size (default 80,000 chars) |
| `HALFHALF_IMPORT_RATE_LIMIT` | Import requests per IP per 10 min (default 10) |
| `HALFHALF_MAX_PAGES` | Concurrent render page cap. Must be 1 on a 1 GB server |
| `HALFHALF_MEM_LIMIT` / `HALFHALF_MEMSWAP_LIMIT` | Container memory bounds (default 1500m / 2500m) |
| `HTTP_PORT` / `HTTPS_PORT` | Host ports for Nginx (default 80 / 443) |

---

## 4. HTTPS — Let's Encrypt via Nginx + Certbot

The stack ships with an HTTP-only Nginx config (`nginx/default.conf`) that serves the ACME challenge webroot. To enable HTTPS:

```bash
# 1. Point your domain's A record at the VPS public IP.
# 2. Verify HTTP is reachable:
curl http://<your-domain>/api/health

# 3. Run the Let's Encrypt bootstrap script:
bash scripts/init-letsencrypt.sh
```

The script reads `DOMAIN` and `LETSENCRYPT_EMAIL` from `.env`, requests a certificate via the webroot method, renders `nginx/https.conf.template` into `nginx/default.conf`, and reloads Nginx.

### What the Script Does

1. Starts the `certbot` service (behind the `tls` profile) to request the certificate.
2. Places the ACME challenge in `/var/www/certbot` (shared volume with Nginx).
3. Renders the HTTPS Nginx config with your domain and certificate paths.
4. Reloads Nginx to pick up the new config.

### Certificate Renewal

Let's Encrypt certificates expire after 90 days. Set up a cron job or systemd timer:

```bash
# Add to crontab -e:
0 3 * * 1 cd /path/to/halfhalf && docker compose --profile tls run --rm certbot renew && docker compose exec nginx nginx -s reload
```

### Without HTTPS

Do not invite users to enter BYOK keys or paste personal material over plain HTTP. The access code and all content are transmitted in cleartext.

---

## 5. Nginx Configuration

Two config files:

- `nginx/default.conf` — HTTP-only (active by default). Serves the app on `:80`, handles ACME challenges on `/.well-known/acme-challenge/`.
- `nginx/https.conf.template` — HTTPS template rendered by `scripts/init-letsencrypt.sh`. Adds TLS termination, HTTP→HTTPS redirect, and the same SSE-safe proxy rules.

Both configs include:

- `client_max_body_size 30m` — accommodates large document uploads
- `location /api/ai/` with `proxy_buffering off` and `proxy_cache off` — mandatory for SSE streaming
- `location /api/` with `proxy_read_timeout 90s` and `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` headers forwarded to `http://halfhalf:3000`
- Security headers: `X-Content-Type-Options "nosniff"`, `X-Frame-Options "SAMEORIGIN"`, `Referrer-Policy "strict-origin-when-cross-origin"`

The app container is never published directly to the host — only Nginx is exposed.

---

## 6. Upgrade & Troubleshooting

```bash
# Upgrade
docker compose pull && docker compose up -d

# Logs (first line should show "Server running")
docker compose logs -f --tail 100

# Restart after config changes
docker compose restart nginx
```

### Common Issues

| Symptom | Cause & Fix |
|---|---|
| Chinese PDF renders as boxes | Image missing `fonts-noto-cjk`. Use the repo Dockerfile (includes Noto CJK). |
| "browser has been closed" / OOM | Set `HALFHALF_MAX_PAGES=1`. Confirm swap is active (`swapon --show`). |
| "browser not found" | Old image built with Playwright base image. Rebuild with current Dockerfile (browser installed by npm package). |
| Code changes not reflected | Confirm you pushed and pulled a new image. Check container creation time with `docker ps`. |
| `PDF_VISUAL_RENDER_FAILED` | PyMuPDF worker failed. Run `docker compose exec halfhalf python3 -c "import fitz"` to verify. |
| `429 IMPORT_BUSY` | Import concurrency full (default 1). Intentional backpressure. Increase `HALFHALF_IMPORT_CONCURRENCY` if memory allows. |
| `IMPORT_INTERRUPTED` after restart | Expected. Interrupted imports are not auto-resumed. User must resubmit (never fake success). |
| `429 RATE_LIMITED` | Per-IP rate limit hit. Adjust `HALFHALF_SCENE_RATE_LIMIT` or `HALFHALF_IMPORT_RATE_LIMIT`. |
| `413 PAYLOAD_TOO_LARGE` | Markdown exceeds `HALFHALF_SCENE_MAX_CHARS`. Increase the limit or split the input. |

---

## 7. Task Data Retention & Cleanup

Each import job under `HALFHALF_DATA_DIR` produces two files: `<jobId>.json` (small snapshot) and `<jobId>.result.json` (finished result with original page images, up to several MB). Snapshots are read at startup; results are read only when a user opens a specific task — history never causes startup memory spikes.

Automatic cleanup: terminal-state jobs older than `HALFHALF_IMPORT_JOB_TTL_MS` (default 7 days) or exceeding `HALFHALF_IMPORT_HISTORY_LIMIT` per client (default 20) are deleted along with their result files.

To immediately purge all user content:

```bash
docker compose down && docker volume rm <project>_halfhalf-data
```

---

## 8. Pre-Launch Checklist

1. `pnpm test` passes on the dev machine.
2. With access code set: `curl /api/scene` succeeds with the code, returns 401 without it. `/api/fixtures` returns 404.
3. Import a real PDF, run `docker compose restart`, confirm the task is still accessible in recent history.
4. Run the 10-minute north-star drill from `EXPERIMENT.md` with a real unstructured document. Record timing in the drill log.
5. Verify HTTPS is active: `curl https://<your-domain>/api/health` returns 200.
6. Verify SSE streaming works through Nginx: trigger an AI Structurize or Chat request and confirm tokens arrive before completion.
7. Confirm `HALFHALF_AI_*` are empty in the running container without printing their values: `docker compose exec halfhalf node -e "const keys=['HALFHALF_AI_ENDPOINT','HALFHALF_AI_MODEL','HALFHALF_AI_KEY']; if(keys.some(k=>process.env[k])){console.error('Server AI variables are set'); process.exit(1)} console.log('Server AI variables are empty')"`.

---

## Build Platform Notes

On Apple Silicon, `docker build` produces an **arm64 image that will not run on x86 servers**. Always specify the platform:

```bash
docker build --platform linux/amd64 -t halfhalf:latest .
```

Both arm64 and amd64 are verified (2026-07-30): build succeeds, PyMuPDF 1.26.3 imports, 30 Noto CJK fonts present, `/api/health` returns 200 within 2 seconds, and Chinese PDFs render correctly with tables, code highlighting, and KaTeX formulas.

Image size: **~2.08 GB** uncompressed (~0.53 GB compressed pull) using `node:20-bookworm-slim` + Playwright's `--only-shell` Chromium headless shell (down from 4.24 GB with the full Playwright base image; see `RULES.md` §4.19).
