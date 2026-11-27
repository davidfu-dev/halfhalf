# =============================================================================
# HalfHalf — single-container production image (Express API + built web assets).
# HalfHalf — 单容器生产镜像（Express 同源 /api + 前端静态产物）。
#
# English
# - Base: node:20-bookworm-slim. Chromium is installed by the project's own
#   `playwright` CLI, so the browser build always matches pnpm-lock.yaml.
#   Only the Chromium headless shell is installed (`--only-shell`): the browser
#   pool always runs headless, and skipping full Chromium + Firefox + WebKit
#   saves roughly 2 GB of dead weight.
# - The official Playwright image was dropped: it ships three browsers and its
#   tag has to be hand-aligned with the npm package version (mismatch =>
#   "browser not found").
# - Do NOT build on a 1 GB box (vite build + install will OOM). Build on a dev
#   machine / CI, push the image, and only `docker pull` + `up -d` on the server.
# - Zero secrets: no API keys, tokens or access codes are baked into the image.
#   All runtime configuration is injected through environment variables
#   (see .env.example). The public demo runs with HALFHALF_AI_* unset (BYOK).
#
# 中文
# - 基底 node:20-bookworm-slim；浏览器由项目自己的 playwright CLI 安装，版本
#   天然与 pnpm-lock 一致。只装 Chromium headless shell（--only-shell）：浏览器池
#   固定 headless，省掉完整版 Chromium 与 Firefox/WebKit 约 2GB 死重。
# - 不再使用官方 Playwright 镜像：它捎带三个浏览器，且 tag 必须人肉对齐 npm 包
#   版本（对不齐就报 "browser not found"）。
# - 1G 内存机器不要在本机 build（vite build + 依赖会顶爆内存）：开发机/CI
#   docker build → docker push，服务器只 docker pull + up -d。
# - 零秘密：镜像内不烤任何 API key、token 或访问口令；运行时配置全部由环境变量
#   注入（见 .env.example）。公开 Demo 默认 HALFHALF_AI_* 为空（纯 BYOK）。
# =============================================================================

# ---- builder: install deps, build server(dist) and web(dist) ----
# ---- builder：装依赖 + 构建 server(dist) 与 web(dist) ----
FROM node:20-bookworm-slim AS builder
RUN npm install -g pnpm@9
WORKDIR /app

# Copy manifests first to maximise Docker layer caching (source edits skip reinstall).
# 先拷清单装依赖，最大化利用 Docker 层缓存（源码变动不必重装依赖）。
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile

COPY . .
# server: tsc + copy templates -> dist; web: tsc -b && vite build -> packages/web/dist
RUN pnpm build

# ---- runtime: slim base + on-demand Chromium headless shell ----
# ---- runtime：slim 基底 + 按需安装 Chromium headless shell ----
FROM node:20-bookworm-slim
# CJK fonts are mandatory (otherwise Chinese PDFs render as tofu boxes);
# fonts-liberation is the Latin fallback (the slim base ships almost no fonts).
# python3 powers the PDF page-fidelity worker (only spawned when a page has
# broken fonts and must fall back to an original-page image).
# 中文字体必装，否则中文 PDF 全是方块；fonts-liberation 是拉丁兜底。
# python3 给 PDF 原页保真 Worker 用（坏字体页回退成原页图像时才会拉起）。
RUN apt-get update && apt-get install -y --no-install-recommends \
      fonts-noto-cjk fonts-noto-color-emoji fonts-liberation python3 python3-pip \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/packages/server/src/workers/requirements.txt /tmp/parser-requirements.txt
# bookworm pip enforces PEP 668 (refuses system installs); the container itself
# is the isolation boundary, so opt out explicitly.
# bookworm 的 pip 有 PEP 668 保护（拒绝装进系统环境）；容器整个就是隔离环境，直接放行。
RUN python3 -m pip install --no-cache-dir --break-system-packages -r /tmp/parser-requirements.txt \
    && rm /tmp/parser-requirements.txt

WORKDIR /app
# Safe public-demo defaults only — no secrets, no operator keys.
# HALFHALF_TRUST_PROXY=1 lets Express read the single-hop Nginx X-Forwarded-For
# client IP (required for correct per-IP rate limiting behind the proxy).
# 仅安全公开 Demo 默认值——不含任何秘密或运营方 key。
# HALFHALF_TRUST_PROXY=1 让 Express 读取 Nginx 单跳 X-Forwarded-For 客户端 IP
# （反代后按 IP 限流必须依赖它）。
ENV NODE_ENV=production \
    PORT=3000 \
    HALFHALF_TRUST_PROXY=1 \
    HALFHALF_MAX_PAGES=1 \
    HALFHALF_CHROMIUM_NO_SANDBOX=1 \
    HALFHALF_WEB_DIST=/app/web/dist \
    HALFHALF_PYTHON=/usr/bin/python3 \
    HALFHALF_IMPORT_CONCURRENCY=1 \
    HALFHALF_IMPORT_OWNER_LIMIT=3 \
    HALFHALF_DATA_DIR=/app/data

# Keep the monorepo layout so pnpm symlinks resolve (/app paths must match).
# All deps are pure JS (playwright talks CDP, no native addon), so copying
# across distros is safe.
# 保持 monorepo 布局照搬 node_modules（pnpm 的符号链接依赖 /app 路径一致才解析得开）。
# 依赖全是纯 JS（playwright 走 CDP 无原生 addon），跨发行版照搬安全。
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/server/node_modules ./packages/server/node_modules

# Install the browser with the project's own playwright CLI: the version always
# matches pnpm-lock. --with-deps pulls Chromium system libraries; --only-shell
# installs just the headless shell (334 MB instead of 624 MB) — the browser pool
# is pinned to headless:true and Playwright defaults to the shell there.
# Placed before the dist copy so source-only rebuilds reuse this cached layer.
# 用项目自己的 playwright CLI 装浏览器：版本永远和 pnpm-lock 一致。
# --with-deps 顺带装 Chromium 系统库；--only-shell 只装 headless shell（334MB，
# 完整版 624MB）——browser-pool 固定 headless:true，无头默认走 shell。
# 放在 dist 拷贝之前：源码改动重打镜像时，浏览器层走缓存不重下。
RUN apt-get update \
    && ./packages/server/node_modules/.bin/playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/web/dist ./web/dist

EXPOSE 3000
# init: true in docker-compose reaps the Chromium child processes; the server
# also closes the shared browser on SIGTERM/SIGINT.
# docker-compose 的 init: true 负责回收 Chromium 子进程；服务端自身也在
# SIGTERM/SIGINT 时关闭共享浏览器。
CMD ["node", "packages/server/dist/index.js"]
