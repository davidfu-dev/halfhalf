English | [简体中文](./README.zh-CN.md)

# HalfHalf · AI-assisted editing for page-limited PDFs

**How much of a semester’s notes can you fit on two A4 pages without cutting a single line?**

HalfHalf turns Markdown notes, equations, and code into printable reference sheets. Set a page limit and the layout engine measures font sizes and column widths in Chromium. If the document still runs long, you can ask an LLM for shorter versions of individual sections and approve each edit.

**Example** · A 6,572-character set of Chinese political economy notes took 11 pages when pasted into Word. HalfHalf fit the full text on **2 A4 pages at 8pt**.

[Quick start](#quick-start) · [Architecture](#core-engineering-architecture) · [Evaluation](./TESTING.md) · [Deployment](./DEPLOY.md)

## How the workflow handles model output

| Stage | Implementation |
| --- | --- |
| [Structure and repair](./packages/server/src/engine/ai-structurize.ts) | Validate streamed Markdown and equations. Feed validation errors back to the model for one corrective pass. |
| [Section editing](./packages/server/src/engine/ai-compress.ts) | Protect equations, code, and tables with placeholders. Keep the original when checks fail and let users review edits block by block. |
| [Web research](./packages/server/src/engine/research-pipeline.ts) | Filter and deduplicate sources, summarize retrieved snippets, and retain links for review. Stop if no usable sources remain. |
| [Layout verification](./packages/server/src/engine/grid-layout.ts) | Measure rendered blocks with Playwright, record trial page counts, and report whether the layout meets the page limit. |

Local layout and PDF export work without an API key. AI features use your own model key.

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
git clone https://github.com/davidfu-dev/halfhalf.git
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
