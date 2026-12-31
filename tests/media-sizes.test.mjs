import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { sizeUseOf, sizeProblems } from '../scripts/media-sizes.mjs';

const kit = await import(pathToFileURL(path.resolve(import.meta.dirname, '../../mygita-app/engine/js/content-kit.js')).href);

test('each media file is checked against the kit limit for its use; other files are not', () => {
  assert.equal(sizeUseOf({ path: 'image/profile/acharya/GJ-09VX-E4D8-1.webp', mime_type: 'image/webp' }), 'acharya-portrait');
  assert.equal(sizeUseOf({ path: 'image/bhagavad-gita/experience-card/gita-sara.webp', mime_type: 'image/webp' }), 'experience-card');
  assert.equal(sizeUseOf({ path: 'image/bhagavad-gita/gita-sara/illustration/1.1-1.webp', mime_type: 'image/webp' }), 'image');
  assert.equal(sizeUseOf({ path: 'audio/bhagavad-gita/chanting-swami-brahmananda/sa/chapter-01/01-001.mp3', mime_type: 'audio/mpeg' }), 'audio');
  assert.equal(sizeUseOf({ path: 'deck/bhagavad-gita/gita-sara/1.1.json', mime_type: 'application/json' }), 'deck');
  assert.equal(sizeUseOf({ path: 'audio/conversion-report.tsv', mime_type: 'text/tab-separated-values' }), null, 'a report next to the recordings is not a recording');
  const problems = sizeProblems([
    { path: 'image/profile/acharya/GJ-TEST-0001-1.webp', mime_type: 'image/webp', size: 200 * 1024 },
    { path: 'deck/bhagavad-gita/gita-sara/big.json', mime_type: 'application/json', size: 2 * 1024 * 1024 },
    { path: 'image/bhagavad-gita/x.bmp', mime_type: 'image/bmp', size: 10 },
    { path: 'audio/bhagavad-gita/ok.mp3', mime_type: 'audio/mpeg', size: 1024 },
    { path: 'audio/conversion-report.tsv', mime_type: 'text/tab-separated-values', size: 99 * 1024 * 1024 }
  ], kit.checkMediaFileSize);
  assert.deepEqual(problems.map((problem) => problem.split(':')[0]), ['image/profile/acharya/GJ-TEST-0001-1.webp', 'deck/bhagavad-gita/gita-sara/big.json', 'image/bhagavad-gita/x.bmp']);
  assert.match(problems[0], /153600-byte limit/);
});

test('every media file in the inventory is within the kit limits', async () => {
  const inventory = JSON.parse(await readFile('files.json', 'utf8'));
  assert.deepEqual(sizeProblems(inventory.files, kit.checkMediaFileSize), []);
});
