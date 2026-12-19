/**
 * Demo sample format-gate lock (Milestone 1 · T2).
 *
 * `packages/web/src/lib/demoSample.ts` ships the built-in English sample that
 * every first-time visitor sees. If it drifts from `docs/FORMAT.md`, the very
 * first click on "Generate PDF" produces a bad layout — the worst possible
 * first impression. This test reads the web module as plain text (no bundler,
 * no React) and runs the same `checkStructure` gate the server applies to
 * AI-structured output.
 */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStructure } from '../../src/engine/ai-structurize.js';

const DEMO_SAMPLE_PATH = new URL('../../../../packages/web/src/lib/demoSample.ts', import.meta.url);

/** Pull the template-literal body of `export const DEMO_SAMPLE_MARKDOWN = \`...\`;` */
function extractMarkdown(source: string): string {
  const marker = 'export const DEMO_SAMPLE_MARKDOWN = `';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'demoSample.ts must export DEMO_SAMPLE_MARKDOWN as a template literal');
  const bodyStart = start + marker.length;
  const end = source.indexOf('`;', bodyStart);
  assert.ok(end > bodyStart, 'DEMO_SAMPLE_MARKDOWN template literal must be terminated');
  // Inside a template literal, backticks and `${` are escaped as \` and \${.
  return source
    .slice(bodyStart, end)
    .replace(/\r\n/g, '\n')
    .replace(/\\`/g, '`')
    .replace(/\\\$\{/g, '${')
    .replace(/\\\\/g, '\\');
}

const source = readFileSync(DEMO_SAMPLE_PATH, 'utf-8');
const markdown = extractMarkdown(source);

test('DEMO_SAMPLE_MARKDOWN passes the structure gate', async () => {
  const check = await checkStructure(markdown);
  assert.deepEqual(check.problems, []);
  assert.equal(check.ok, true);
});

test('DEMO_SAMPLE_MARKDOWN keeps the required showcase elements', () => {
  assert.ok(/^# /m.test(markdown), 'needs one H1 title');
  assert.ok(/^## /m.test(markdown), 'needs H2 sections');
  assert.ok(/^\|.*\|$/m.test(markdown), 'needs a GFM pipe table');
  assert.ok(/\$\$[\s\S]+?\$\$/.test(markdown), 'needs display KaTeX math');
  assert.ok(/\$[^$\n]+\$/.test(markdown), 'needs inline KaTeX math');
  assert.ok(/```[a-z]+\n[\s\S]+?```/.test(markdown), 'needs a fenced code block with a language');
});

test('DEMO_SAMPLE_MARKDOWN stays inside the FORMAT.md whitelist', () => {
  assert.ok(!/(?<!!)\[[^\]\n]*\]\(\s*https?:\/\//.test(markdown), 'no Markdown links');
  assert.ok(!/<https?:\/\//.test(markdown), 'no autolinks');
  assert.ok(!/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/m.test(markdown), 'no horizontal rules');
  assert.ok(!/<\/?(?:br|hr|b|i|u|em|strong|p|div|span|sub|sup|table|tr|td|th|ul|ol|li|img|a|code|pre|center|font)\s*\/?>/i.test(markdown), 'no HTML tags');
  assert.ok(!/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋ₐₑₓₙₘ]/u.test(markdown), 'no Unicode super/subscripts');
});
