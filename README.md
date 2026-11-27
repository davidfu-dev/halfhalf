English | [简体中文](./README.zh-CN.md)

# HalfHalf — Automated PDF Layout Solver & AI Document Compression Engine

[![Stack](https://img.shields.io/badge/stack-Node.js_%7C_React_%7C_Playwright_%7C_TypeScript-blue)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()
[![Docker](https://img.shields.io/badge/deploy-Docker_%2B_Nginx-2496ED?logo=docker&logoColor=white)](./DEPLOY.md)
[![BYOK](https://img.shields.io/badge/AI-BYOK%20zero--trust-orange)](#zero-trust-byok--public-demo-guardrails)

**Live Demo**: `https://<your-domain>` *(placeholder — deploy with one command, see [Quick Start](#quick-start))*

![HalfHalf 15s Demo](./docs/assets/demo-preview.gif)

> 15-second silent demo: preloaded sample → one-click PDF solve → 2-page multi-column output.
> Not recorded yet? Follow the exact storyboard in [`docs/DEMO_RECORDING.md`](./docs/DEMO_RECORDING.md).

---

## What It Does

HalfHalf takes Markdown and a target page count, then solves for the layout that fits: the largest font size that still fits the page budget, packed into a dense multi-column grid, exported as a print-ready PDF. No manual font twiddling, no "delete 90% of the content" shortcuts.

## Why Deterministic Layout Beats LLM Summarization

Fitting content into N pages has exactly two levers: **delete content** or **change layout**. An LLM can only do the first. On a single A4 sheet, 12pt single-column holds ~600 characters; 8pt four-column holds ~3,286. Asking an AI for "one page worth" costs you ~90% of the material. Changing the layout fits the same material in two pages with **0% deleted**.

Real benchmark — 6,572-character political-economy notes, A4:

| Approach | Result |
|---|---|
| Paste into Word, print | 11 pages |
| Manual tuning, font floor at 6pt | **5 pages — still can't reach 2** |
| HalfHalf | **2 pages, 8pt** |

Note the second row: this material **cannot** be compressed to 2 pages by hand. It's not slow — it's impossible. Layout is free capacity; deletion is paid capacity. The correct order is to exhaust layout first, then let AI compress what remains.

## Core Engineering Architecture

### Sub-2s Binary Font-Size Solver via Warm Playwright Chromium Pool

A binary search over 6–24pt (0.5pt precision) finds the largest font that fits the target page count. Each candidate is measured with real browser rendering — not estimated. A shared in-process Chromium pool (`browser-pool.ts`) eliminates cold-start overhead: a full search round on large documents drops from tens of seconds to under 2 seconds. Mermaid diagrams are pre-rendered once; subsequent iterations only adjust CSS variables and re-print.

### 24-Column 2D Skyline Bin-Packing & Stretch-Fill

Content is chunked by heading (images become standalone blocks; oversized blocks split recursively), measured at multiple width tiers, then packed onto a 24-column unit grid with skyline greedy placement plus in-page repack. `stretchFill` (on by default) widens and re-packs the final page and nudges each block's font up slightly — turning leftover whitespace into readable text. Atomic blocks (code, formulas, tables, diagrams) are never hard-split across pages; oversized atoms scale down as a whole instead of being clipped.

### Hallucination-Proof Atomic Masking

AI compression operates on prose only. `atom-mask.ts` masks formulas, code blocks, tables, images, and headings before any text reaches an LLM, then a 3-gate verification pass checks the result. The system **never auto-applies** AI edits — it produces suggestions and requires explicit human diff approval. The AI cannot hallucinate content it never sees.

### Zero-Trust BYOK & Public Demo Guardrails

In the public demo, LLM calls use client-supplied API keys (BYOK) because server-side `HALFHALF_AI_*` variables stay empty. The browser stores the key locally and forwards it to the server in memory for each request; the server does not persist or log it. Public layout and import routes enforce per-IP sliding-window rate limits and payload caps to protect Chromium memory. An optional `HALFHALF_ACCESS_CODE` gate supports private deployments.

## Quick Start

### 1-Command Docker Compose

```bash
git clone https://github.com/fu10085cong-ops/halfhalf.git
cd halfhalf
docker compose up -d
curl http://localhost/api/health   # {"status":"ok",...}
```

Nginx serves HTTP on `:80` out of the box — no domain, no secrets required. For HTTPS on a VPS, run `scripts/init-letsencrypt.sh` (see [`DEPLOY.md`](./DEPLOY.md)).

### Local Dev

Requires Node.js >= 20, pnpm >= 9.

```bash
pnpm install
cd packages/server && npx playwright install chromium && cd ../..
pnpm dev
```

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000

## API Overview

Full contract: [`packages/server/API.md`](./packages/server/API.md).

| Endpoint | Purpose |
|---|---|
| `POST /api/scene` | Layout solver: stats → rules → formula precheck → font search → render |
| `GET /api/download/:jobId/pdf` | Fetch generated PDF (in-memory, 30 min TTL) |
| `POST /api/ai/structurize` | Raw paste → structured Markdown (SSE) |
| `POST /api/ai/chat` | Multi-turn document chat (SSE, stateless) |
| `POST /api/ai/compress` | Semantic compression suggestions (suggestions only) |
| `POST /api/ai/proxy` | Generic BYOK forwarding (domain allowlist) |
| `POST /api/import/jobs` / `POST /api/import/url` | Async document import / web URL import |
| `POST /api/restructure/plan` / `…/materialize` | Auditable plan first, deterministic apply on confirm |

## Documentation Map

| Document | Covers |
|---|---|
| [`DESIGN.md`](./DESIGN.md) | Layered architecture (①structurize → ②compress → ③auto-layout → ④manual refine) |
| [`RULES.md`](./RULES.md) | Layout decision rules, case tables, evidence levels, defect ledger |
| [`EXPERIMENT.md`](./EXPERIMENT.md) | Engine-change experiment loop, attribution discipline, real-material workflow |
| [`TESTING.md`](./TESTING.md) | Test standards: output gates, behavior locks, quality benchmarks |
| [`PRODUCT.md`](./PRODUCT.md) | Product positioning, competitive analysis, moat, growth strategy |
| [`CHANGELOG.md`](./CHANGELOG.md) | Full history of completed work (cases, numbers, pitfalls) |
| [`packages/server/API.md`](./packages/server/API.md) | API contract (authoritative) |
| [`DEPLOY.md`](./DEPLOY.md) | Deployment: server requirements, HTTPS, environment variables |
| [`docs/DEMO_RECORDING.md`](./docs/DEMO_RECORDING.md) | 15s silent demo recording storyboard + GIF conversion |

## License

MIT
