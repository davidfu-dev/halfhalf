import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

function activeLines(source: string): string[] {
  return source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
}

test('Docker and Git exclude private inputs and certificate state', () => {
  for (const file of ['.dockerignore', '.gitignore']) {
    const lines = new Set(activeLines(read(file)).map((line) => line.replace(/\/$/, '')));
    for (const entry of ['samples', '.env', '.ai', 'AGENTS.md', 'certbot']) {
      assert.ok(lines.has(entry), `${file} must exclude ${entry}`);
    }
  }
});

test('deployment templates have no mandatory secret gate or active API key', () => {
  const compose = read('docker-compose.yml');
  const example = read('.env.example');
  for (const [file, source] of [['docker-compose.yml', compose], ['.env.example', example]] as const) {
    assert.doesNotMatch(source, /:\?/, `${file} must not require a secret to start`);
    assert.doesNotMatch(activeLines(source).join('\n'), /\bsk-[A-Za-z0-9_-]{8,}\b/i, `${file} must not contain an active sk- key`);
  }
  for (const key of ['HALFHALF_ACCESS_CODE', 'HALFHALF_AI_ENDPOINT', 'HALFHALF_AI_MODEL', 'HALFHALF_AI_KEY']) {
    assert.match(compose, new RegExp(`^\\s*${key}:\\s*["']?\\$\\{${key}:-\\}["']?\\s*$`, 'm'), `${key} must default to empty in Compose`);
    assert.match(example, new RegExp(`^${key}=\\s*$`, 'm'), `${key} must be empty in .env.example`);
  }
  assert.doesNotMatch(activeLines(example).join('\n'), /^HALFHALF_SEARCH_KEY=\S+/m);
});

test('both Nginx configs keep AI streaming unbuffered and uncached', () => {
  for (const file of ['nginx/default.conf', 'nginx/https.conf.template']) {
    const source = read(file).replace(/^\s*#.*$/gm, '');
    const block = source.match(/location\s+\/api\/ai\/\s*\{([^}]*)\}/)?.[1];
    assert.ok(block, `${file} needs an /api/ai/ location`);
    assert.match(block, /\bproxy_buffering\s+off\s*;/);
    assert.match(block, /\bproxy_cache\s+off\s*;/);
  }
});

test("Let's Encrypt script has LF endings and preserves the mounted Nginx inode", () => {
  const script = read('scripts/init-letsencrypt.sh');
  assert.ok(script.startsWith('#!/usr/bin/env bash\n'));
  assert.ok(!script.includes('\r'), 'shell script must use LF line endings');
  assert.match(script, /cat\s+"\$\{TARGET\}\.tmp"\s*>\s*"\$\{TARGET\}"/);
  assert.doesNotMatch(activeLines(script).join('\n'), /\bmv\s+[^\n]*\$\{TARGET\}/);
});

test('English is the strict default locale', () => {
  const source = read('packages/web/src/lib/i18n.tsx');
  assert.match(source, /LOCALE_STORAGE_KEY\s*=\s*'hh\.locale'/);
  assert.match(source, /localStorage\.getItem\(LOCALE_STORAGE_KEY\)\s*===\s*'zh'\s*\?\s*'zh'\s*:\s*'en'/);
  assert.match(source, /catch\s*\{[^}]*return\s+'en';/s);
  assert.match(source, /document\.documentElement\.lang\s*=\s*locale\s*===\s*'zh'\s*\?\s*'zh-CN'\s*:\s*'en'/);
});
