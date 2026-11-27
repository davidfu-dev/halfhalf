# Demo Recording — 15-Second Silent GIF

This document defines the exact storyboard and conversion command for the 15-second silent demo GIF used in `README.md` (`docs/assets/demo-preview.gif`).

## Requirements

- **Duration**: exactly 15 seconds
- **Audio**: none (silent)
- **Resolution**: 1280px wide capture, output GIF at 1280w
- **Frame rate**: 15fps
- **File size**: under 5 MB
- **Browser**: Chromium at 1280×800 viewport, no bookmarks bar, no extensions visible
- **Locale**: English (`EN`) at start

## Storyboard (Second by Second)

### 00–03s — Preloaded English Sample

The Studio loads with the built-in English sample document (*Distributed Systems & Consensus Reference*) already in the left source rail. The center panel shows the ready state. No typing. Hold for 2 seconds so the viewer registers the starting state.

### 03–07s — One-Click Generate PDF (Binary Search)

Click **Generate PDF**. The solver runs the binary font-size search. Show the progress indicator cycling through candidate font sizes. The result panel appears with the solved font size and page count. Do not scroll or click anything else during this segment.

### 07–12s — 2-Page Multi-Column PDF Preview

The PDF preview opens showing a 2-page A4 output with multi-column layout. Scroll slowly through both pages so the viewer sees: KaTeX equations, a GFM comparison table, and a highlighted code block — all packed densely across columns. Pause briefly on page 2.

### 12–15s — Optional: EN/中文 Toggle + BYOK AI Compress Glimpse

Click the `EN | 中文` header toggle to switch to Chinese, then back to English. Open the AI Compress panel briefly to show the diff view (suggestions only, no auto-apply). Close the panel. End on the PDF preview.

## Recording Setup

1. Start the dev stack: `pnpm dev` (or `docker compose up -d` for the production stack).
2. Open Chromium at 1280×800. Clear localStorage to trigger the first-visit auto-seed of the demo sample.
3. Use a screen recorder at 15fps (e.g., OBS Studio, Kazam, or `ffmpeg` x11grab).
4. Record exactly 15 seconds following the storyboard above.
5. Save the raw recording as `docs/assets/demo-raw.mp4` (or `.mkv`).

## GIF Conversion (Two-Pass ffmpeg)

Run from the repository root. The two-pass `palettegen`/`paletteuse` approach produces a high-quality GIF under 5 MB at 1280w / 15fps.

```bash
# Pass 1: generate an optimized palette
ffmpeg -y -i docs/assets/demo-raw.mp4 \
  -vf "fps=15,scale=1280:-1:flags=lanczos,palettegen=stats_mode=diff" \
  docs/assets/palette.png

# Pass 2: apply the palette to produce the final GIF
ffmpeg -y -i docs/assets/demo-raw.mp4 -i docs/assets/palette.png \
  -lavfi "fps=15,scale=1280:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
  docs/assets/demo-preview.gif
```

### Verify Output

```bash
ls -lh docs/assets/demo-preview.gif   # must be < 5 MB
ffprobe docs/assets/demo-preview.gif  # confirm 1280w, ~15fps, 15s duration
```

If the file exceeds 5 MB, reduce `bayer_scale` to `4` or lower the fps to `12` and re-run pass 2.

## Checklist Before Committing

- [ ] GIF is exactly 15 seconds
- [ ] GIF is silent (no audio track)
- [ ] GIF width is 1280px
- [ ] GIF file size is under 5 MB
- [ ] GIF shows all four storyboard segments
- [ ] `docs/assets/demo-preview.gif` is committed
- [ ] `docs/assets/demo-raw.mp4` and `docs/assets/palette.png` are gitignored (not committed)
