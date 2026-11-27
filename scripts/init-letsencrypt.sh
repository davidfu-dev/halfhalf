#!/usr/bin/env bash
# =============================================================================
# HalfHalf — Let's Encrypt bootstrap for an Ubuntu VPS (webroot + nginx).
# HalfHalf — Ubuntu VPS 上的 Let's Encrypt 引导脚本（webroot + nginx）。
#
# English
# 1. Reads DOMAIN and LETSENCRYPT_EMAIL from ./.env (or the environment).
# 2. Creates ./certbot/www and ./certbot/conf.
# 3. Starts the stack so nginx can answer the ACME HTTP-01 challenge.
# 4. Requests the certificate through the `tls`-profile certbot service.
# 5. Renders nginx/https.conf.template -> nginx/default.conf and reloads nginx.
#
# Prerequisites: Docker + docker compose, DNS A/AAAA record for DOMAIN pointing
# at this host, and ports 80/443 reachable from the internet.
#
# 中文
# 1. 从 ./.env（或环境变量）读取 DOMAIN 与 LETSENCRYPT_EMAIL。
# 2. 创建 ./certbot/www 与 ./certbot/conf。
# 3. 启动编排，让 nginx 能响应 ACME HTTP-01 挑战。
# 4. 通过 `tls` profile 的 certbot 服务申请证书。
# 5. 渲染 nginx/https.conf.template -> nginx/default.conf 并重载 nginx。
#
# 前置条件：Docker + docker compose、DOMAIN 的 DNS A/AAAA 记录指向本机、
# 公网可访问 80/443 端口。
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

ENV_FILE="${ROOT_DIR}/.env"
TEMPLATE="${ROOT_DIR}/nginx/https.conf.template"
TARGET="${ROOT_DIR}/nginx/default.conf"
CERT_DIR="${ROOT_DIR}/certbot/conf"
WEBROOT_DIR="${ROOT_DIR}/certbot/www"

log() { printf '[init-letsencrypt] %s\n' "$*"; }
die() { printf '[init-letsencrypt] ERROR: %s\n' "$*" >&2; exit 1; }

# ---- 1. Load DOMAIN / LETSENCRYPT_EMAIL from .env (environment wins) ----
# ---- 1. 从 .env 读取 DOMAIN / LETSENCRYPT_EMAIL（环境变量优先）----
if [ -f "${ENV_FILE}" ]; then
  # shellcheck disable=SC1090
  set -a
  . "${ENV_FILE}"
  set +a
else
  log "no .env found at ${ENV_FILE}; relying on exported environment variables"
fi

DOMAIN="${DOMAIN:-}"
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-}"
STAGING="${LETSENCRYPT_STAGING:-0}"

[ -n "${DOMAIN}" ] || die "DOMAIN is empty. Set DOMAIN=demo.example.com in .env"
[ -n "${LETSENCRYPT_EMAIL}" ] || die "LETSENCRYPT_EMAIL is empty. Set it in .env"
[ -f "${TEMPLATE}" ] || die "missing template: ${TEMPLATE}"

log "domain: ${DOMAIN}"
log "email:  ${LETSENCRYPT_EMAIL}"

# ---- 2. Prepare webroot + certificate directories ----
# ---- 2. 准备 webroot 与证书目录 ----
mkdir -p "${WEBROOT_DIR}" "${CERT_DIR}"
log "created ${WEBROOT_DIR} and ${CERT_DIR}"

# ---- 3. Bring up the stack so nginx serves the ACME challenge ----
# ---- 3. 启动编排，让 nginx 提供 ACME 挑战 ----
log "starting halfhalf + nginx"
docker compose up -d --remove-orphans

# ---- 4. Request the certificate (webroot mode) ----
# ---- 4. 申请证书（webroot 模式）----
CERTBOT_ARGS=(
  certonly
  --webroot -w /var/www/certbot
  -d "${DOMAIN}"
  --email "${LETSENCRYPT_EMAIL}"
  --agree-tos
  --no-eff-email
  --non-interactive
  --keep-until-expiring
)
if [ "${STAGING}" = "1" ]; then
  log "using the Let's Encrypt STAGING directory (test certificates)"
  CERTBOT_ARGS+=(--staging)
fi

log "requesting certificate for ${DOMAIN}"
docker compose --profile tls run --rm certbot "${CERTBOT_ARGS[@]}"

[ -f "${CERT_DIR}/live/${DOMAIN}/fullchain.pem" ] \
  || die "certificate not found at ${CERT_DIR}/live/${DOMAIN}/fullchain.pem"

# ---- 5. Render the HTTPS config and reload nginx ----
# ---- 5. 渲染 HTTPS 配置并重载 nginx ----
log "rendering ${TEMPLATE} -> ${TARGET}"
sed -e "s|__DOMAIN__|${DOMAIN}|g" \
    -e "s|__LETSENCRYPT_EMAIL__|${LETSENCRYPT_EMAIL}|g" \
    "${TEMPLATE}" > "${TARGET}.tmp"
# Overwrite in-place (not mv) to preserve the bind-mounted file inode inside nginx container.
cat "${TARGET}.tmp" > "${TARGET}"
rm -f "${TARGET}.tmp"

log "validating nginx configuration"
docker compose exec -T nginx nginx -t

log "reloading nginx"
docker compose exec -T nginx nginx -s reload

log "done. HTTPS is live at https://${DOMAIN}"
log "renewal: run this script again, or add a cron entry:"
log "  0 3 * * * cd ${ROOT_DIR} && docker compose --profile tls run --rm certbot renew --webroot -w /var/www/certbot && docker compose exec -T nginx nginx -s reload"
