// Fails when a source file contains invisible characters (NBSP, BOM, zero-width,
// control chars) typed literally. Write them as escapes instead, so they are
// visible in code review. Run: node scripts/check-invisible-chars.mjs [--fix]
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const fix = process.argv.includes('--fix');
const roots = [
  'apps/web/src',
  'apps/web/e2e',
  'apps/web/scripts',
  'apps/api/src',
  'apps/api/test',
  'apps/api/testing',
  'apps/api/scripts',
  'packages/domain/src',
  'scripts',
];
let found = 0;

function isInvisible(code) {
  return (
    (code < 0x20 && code !== 0x0a && code !== 0x09) ||
    (code >= 0x7f && code <= 0xa0) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202f) ||
    code === 0xfeff
  );
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx|mjs|css)$/.test(name)) check(path);
  }
}

function check(path) {
  const text = readFileSync(path, 'utf8');
  let count = 0;
  let fixed = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (isInvisible(code)) {
      count++;
      fixed += `${String.fromCharCode(92)}u${code.toString(16).padStart(4, '0')}`;
    } else {
      fixed += ch;
    }
  }
  if (count === 0) return;
  found += count;
  console.log(`${path}: ${count} invisible character(s)`);
  if (fix) writeFileSync(path, fixed);
}

roots.forEach(walk);
if (found > 0 && !fix) process.exit(1);
