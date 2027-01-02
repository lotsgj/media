// The shared picture rules (scripts/illustrations.cjs), for every experience that shows pictures with its verses. Used by
// scripts/list-illustrations.mjs in Node and by media-admin in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nodeWorkspace } from '../scripts/node-workspace.mjs';

const illustrations = createRequire(import.meta.url)('../scripts/illustrations.cjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { checkMediaFileSize } = await import(pathToFileURL(path.join(root, '../mygita-app/engine/js/content-kit.js')).href);
const workspace = await nodeWorkspace();
const readText = (file) => readFile(path.join(root, file), 'utf8');
const targets = await illustrations.targets({ workspace, readText });
const sara = targets.find((target) => target.experience === 'gita-sara');
const FILES = { ...sara.files, ...sara.metadata };
const FOLDER = sara.folder;
const tables = Object.entries(FILES).filter(([name]) => name !== 'verses').map(([, file]) => file);
const real = new Map(await Promise.all(Object.values(FILES).map(async (file) => [file, await readText(file)])));
const picture = await readFile(path.join(root, FOLDER, 'A.3-1.webp'));
const rowsOf = (text) => text.trimEnd().split('\n').slice(1).map((line) => line.split('#'));

// The real tables without one verse's rows, and what those rows said.
function without(sid) {
  const texts = new Map(real);
  const dropped = {};
  for (const file of tables) {
    const lines = texts.get(file).split('\n');
    const at = lines[0].split('#').indexOf('sid');
    dropped[file] = lines.find((line, index) => index && line.split('#')[at] === sid)?.split('#');
    texts.set(file, lines.filter((line, index) => !index || line.split('#')[at] !== sid).join('\n'));
  }
  return { texts, dropped };
}
const request = (changes = {}) => ({ target: sara, texts: without('A.3').texts, sid: 'A.3', fileName: 'A.3-1.webp', bytes: picture, descriptions: { en: 'A boatman.', kn: 'ಅಂಬಿಗ.' }, checkMediaFileSize, ...changes });
const refused = (changes, pattern) => assert.throws(() => illustrations.add(request(changes)), pattern);

test('everything about a target comes from the experience and book setup', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(targets.map(({ experience, book, slot, collection }) => ({ experience, book, slot, collection })))),
    [{ experience: 'gita-sara', book: 'bhagavad-gita', slot: 'illustration', collection: 'gita-sara-illustrations' }]);
  assert.equal(sara.folder, 'image/bhagavad-gita/gita-sara/illustration');
  assert.equal(sara.briefs, 'docs/gita-sara-illustration-briefs');
  assert.deepEqual(Object.keys(sara.metadata), ['en', 'kn']);
});

// Gita Yoga given pictures of its own, set up unlike Gita Sara: every verse of the book, no mixed media table, its own
// column names and collection, and English descriptions only.
test('another experience works from its own setup, with no change to the rules', async () => {
  const other = JSON.parse(JSON.stringify({ products: workspace.products.map(({ id, order, config, productText }) => ({ id, order, config, productText })) }));
  const product = other.products.find((entry) => entry.productText['data/experiences/gita-yoga/experience.json']);
  const config = JSON.parse(product.productText['data/experiences/gita-yoga/experience.json']);
  config.bindings.scene = { contentType: 'image', part: 'image', resource: 'scenes', collectionField: 'scene_collection', orderField: 'scene_order', collections: ['yoga-scenes'] };
  config.resources.scenes = 'book/bhagavad-gita/experience/gita-yoga/scenes.csv';
  product.productText['data/experiences/gita-yoga/experience.json'] = JSON.stringify(config);
  const base = 'book/bhagavad-gita/illustration/yoga-scenes';
  const registry = 'book/bhagavad-gita/registry/image';
  const extra = new Map([
    [config.resources.scenes, 'cid#snum#sid#order#scene_collection#scene_order\n'],
    [`${base}/catalog.csv`, 'sid#order#image_url\n'],
    [`${base}/master_en.csv`, 'sid#order#alt_text#caption\n'],
    [`${registry}/image-variants.csv`, `${(await readText(`${registry}/image-variants.csv`)).trimEnd()}\nyoga-scenes#image-default#none#any#${base}/catalog.csv\n`],
    [`${registry}/metadata-variants.csv`, `${(await readText(`${registry}/metadata-variants.csv`)).trimEnd()}\nyoga-scenes#metadata-en#en#${base}/master_en.csv\n`],
    [`${registry}/defaults.csv`, `${(await readText(`${registry}/defaults.csv`)).trimEnd()}\nyoga-scenes#image#image-default\nyoga-scenes#metadata#metadata-en\n`]
  ]);
  const read = async (file) => extra.get(file) ?? readText(file);
  const found = await illustrations.targets({ workspace: other, readText: read });
  assert.deepEqual(found.map((target) => target.experience).sort(), ['gita-sara', 'gita-yoga']);
  const yoga = found.find((target) => target.experience === 'gita-yoga');
  assert.equal(yoga.folder, 'image/bhagavad-gita/gita-yoga/scene');
  assert.equal(yoga.briefs, 'docs/gita-yoga-scene-briefs');
  assert.equal(yoga.files.media, undefined);

  let texts = new Map(await Promise.all(illustrations.filesOf(yoga).map(async (file) => [file, await read(file)])));
  for (const sid of ['2.48', '1.2']) { // 1.2 is not in Gita Sara; it is in Gita Yoga
    const writes = illustrations.add({ target: yoga, texts, sid, fileName: `${sid}-1.webp`, bytes: picture, descriptions: { en: `Scene ${sid}.` }, checkMediaFileSize });
    assert.equal(writes.size, 3);
    texts = new Map([...texts, ...writes]);
  }
  assert.equal(texts.get(config.resources.scenes), 'cid#snum#sid#order#scene_collection#scene_order\n1#2#1.2#1#yoga-scenes#1\n2#48#2.48#1#yoga-scenes#1\n');
  assert.equal(texts.get(`${base}/catalog.csv`), 'sid#order#image_url\n1.2#1#image/bhagavad-gita/gita-yoga/scene/1.2-1.webp\n2.48#1#image/bhagavad-gita/gita-yoga/scene/2.48-1.webp\n');
  assert.equal(illustrations.listed(yoga, texts, '1.2'), true);
  assert.throws(() => illustrations.add({ target: yoga, texts, sid: '1.2', fileName: '1.2-2.webp', bytes: picture, descriptions: { en: 'Again.' }, checkMediaFileSize }), /1\.2 already has/);
});

test('adding a picture reproduces the committed rows, in Gita Sara order', () => {
  for (const sid of ['A.1', 'A.2', 'A.3', 'A.4', 'A.5', 'A.6']) {
    const { texts, dropped } = without(sid);
    const [, , url] = dropped[FILES.catalog];
    const before = new Map(texts);
    const writes = illustrations.add(request({ texts, sid, fileName: url.split('/').at(-1), descriptions: { en: dropped[FILES.en][2], kn: dropped[FILES.kn][2] } }));
    assert.deepEqual([...writes.keys()].sort(), [...tables].sort());
    // Everything but the caption, which is written later: a new picture starts without one.
    const uncaptioned = (file) => ([FILES.en, FILES.kn].includes(file) ? real.get(file).split('\n').map((line) => (line.startsWith(`${sid}#`) ? line.replace(/#[^#]*$/, '#') : line)).join('\n') : real.get(file));
    for (const file of tables) assert.equal(writes.get(file), uncaptioned(file), `${file} after adding ${sid}`);
    assert.deepEqual(texts, before, 'the texts passed in are not changed');
  }
});

test('a verse with its own prefix keeps its full number', () => {
  const writes = illustrations.add(request({ texts: without('R.B.1').texts, sid: 'R.B.1', fileName: 'R.B.1-1.webp' }));
  assert.deepEqual(rowsOf(writes.get(FILES.media)).find((row) => row[2] === 'R.B.1'), ['R', 'B.1', 'R.B.1', '1', 'image', 'gita-sara-illustrations', '1']);
});

test('a verse that already shows a picture or a deck is refused, so nothing is listed twice', () => {
  refused({ texts: real }, /A\.3 already has/);
  refused({ texts: real, sid: '2.47', fileName: '2.47-1.webp' }, /2\.47 already has/);
  assert.equal(illustrations.listed(sara, real, 'A.3'), true);
  assert.equal(illustrations.listed(sara, real, 'A.3x'), false);
});

test('the verse, the file name and the picture number are checked', () => {
  refused({ sid: '1.2', fileName: '1.2-1.webp' }, /1\.2 is not in gita-sara/);
  for (const fileName of ['A.4-1.webp', 'A.3.webp', 'A.3-0.webp', 'A.3-01.webp', 'A.3-1.png', 'x/A.3-1.webp']) refused({ fileName }, /must be named A\.3-<number>\.webp/);
  const texts = without('A.3').texts;
  texts.set(FILES.catalog, `${texts.get(FILES.catalog)}A.3#1#${FOLDER}/A.3-1.webp\n`);
  refused({ texts }, /number 1 is already used/);
});

test('a new picture takes the next number, past every file and row already there', () => {
  const texts = without('A.3').texts;
  assert.equal(illustrations.nextFileName(sara, texts, 'A.3', []), 'A.3-1.webp');
  assert.equal(illustrations.nextFileName(sara, texts, 'A.3', [`${FOLDER}/A.3-1.webp`, `${FOLDER}/A.3-10.webp`, `${FOLDER}/A.31-99.webp`, 'image/other/A.3-50.webp']), 'A.3-11.webp');
  texts.set(FILES.catalog, `${texts.get(FILES.catalog)}A.3#4#${FOLDER}/A.3-4.webp\n`);
  assert.equal(illustrations.nextFileName(sara, texts, 'A.3', []), 'A.3-5.webp');
});

test('the verses still without a picture or deck are listed in order', () => {
  const free = illustrations.freeVerses(sara, without('A.3').texts);
  assert.equal(free[0], 'A.3');
  assert.ok(!free.includes('A.1') && !free.includes('2.47') && free.includes('2.48') === rowsOf(real.get(FILES.verses)).some((row) => row[3] === '2.48'));
});

test('the picture is checked from its bytes', () => {
  refused({ bytes: null }, /no picture/i);
  refused({ bytes: Buffer.from('not a picture') }, /not a WebP/);
  refused({ bytes: Buffer.concat([picture, Buffer.alloc(6 * 1024 * 1024)]) }, /exceeds/);
  const sized = Buffer.from(picture);
  const start = sized.indexOf(Buffer.from([0x9d, 0x01, 0x2a]));
  assert.ok(start > 0, 'the test picture is a lossy WebP');
  sized.writeUInt16LE(998, start + 3);
  refused({ bytes: sized }, /998 × 1402.*1122 × 1402/);
  const extended = Buffer.from('RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x10\0\0\0\0\0\0\0\0\0', 'latin1');
  extended.writeUIntLE(1121, 24, 3); extended.writeUIntLE(1401, 27, 3);
  assert.deepEqual(illustrations.webpInfo(extended), { width: 1122, height: 1402, alpha: true });
  refused({ bytes: extended }, /transparen/);
  assert.deepEqual(illustrations.webpInfo(picture), { width: 1122, height: 1402, alpha: false });
});

test('both descriptions are required, on one line, without the column separator', () => {
  refused({ descriptions: { en: 'A boatman.', kn: ' ' } }, /Kannada description/);
  refused({ descriptions: { kn: 'ಅಂಬಿಗ.' } }, /English description/);
  for (const en of ['One # two', 'One\ntwo', 'One \\n two']) refused({ descriptions: { en, kn: 'ಅಂಬಿಗ.' } }, /English description/);
});

test('a table with unexpected columns stops the change', () => {
  const texts = without('A.3').texts;
  texts.set(FILES.kn, texts.get(FILES.kn).replace('#caption', ''));
  refused({ texts }, /master_kn\.csv/);
});

test('a brief gives the picture name and descriptions, and is marked when listed', async () => {
  const text = await readFile(path.join(root, 'docs/gita-sara-illustration-briefs/A.3.md'), 'utf8');
  const brief = illustrations.readBrief(text, ['en', 'kn']);
  assert.equal(brief.fileName, 'A.3-1.webp');
  assert.match(brief.descriptions.en, /^A smiling boatman/);
  assert.match(brief.descriptions.kn, /^ಅಲೆ/);
  assert.match(illustrations.markListed(text, 'Gita Sara', 'A.3-9.webp'), /\| \*\*Status\*\* \| Listed in Gita Sara \(`A\.3-9\.webp`\) \|/);
  assert.throws(() => illustrations.readBrief('# Nothing here', ['en']), /Save as/);
});

test('the command lists new pictures once, and writes nothing when a brief is wrong', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'illustrations-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const item of ['catalog.json', 'book/bhagavad-gita', 'book/ganesha-atharva', 'book/purusha-sukta', sara.briefs, FOLDER]) await cp(path.join(root, item), path.join(folder, item), { recursive: true });
  const { texts } = without('A.3');
  const restore = async () => { for (const [file, text] of texts) await writeFile(path.join(folder, file), text); };
  const run = () => execFileSync(process.execPath, [path.join(root, 'scripts/list-illustrations.mjs'), folder], { encoding: 'utf8', stdio: 'pipe' });
  const media = () => readFile(path.join(folder, FILES.media), 'utf8');

  await restore();
  assert.match(run(), /gita-sara A\.3: listed A\.3-1\.webp/);
  assert.equal(await media(), real.get(FILES.media));
  assert.match(run(), /gita-sara A\.3: already listed/);
  assert.equal(await media(), real.get(FILES.media));

  await restore();
  await rm(path.join(folder, FOLDER, 'A.3-1.webp'));
  assert.match(run(), /gita-sara A\.3: no picture yet/);
  await writeFile(path.join(folder, FOLDER, 'A.3-1.webp'), 'broken');
  assert.throws(run, (error) => /gita-sara A\.3: .*not a WebP/.test(error.stderr));
  assert.equal(await media(), texts.get(FILES.media));
});
