// The shared inventory builder (scripts/inventory.cjs) is used by scripts/build-content-kit4.mjs in Node and by
// media-admin in the browser. Both must produce exactly the committed inventory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { nodeFolder } from '../scripts/node-folder.mjs';

const require = createRequire(import.meta.url);
const inventory = require('../scripts/inventory.cjs');
const root = new URL('..', import.meta.url).pathname;
const sha256 = async (bytes) => createHash('sha256').update(bytes).digest('hex');
const kitVersion = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8')).content_kit_version;

test('the inventory builder reproduces the committed manifests, files.json, catalog.json and media.ver', async () => {
  const folder = nodeFolder(root);
  const { writes, count } = await inventory.build({ kitVersion, ...folder, sha256 });
  assert.equal(count, JSON.parse(await readFile(new URL('../files.json', import.meta.url), 'utf8')).files.length);
  assert.ok(writes.has('files.json') && writes.has('catalog.json') && writes.has('media.ver'));
  for (const [path, text] of writes) assert.equal(text, await readFile(new URL(`../${path}`, import.meta.url), 'utf8'), `${path} is current`);
});

test('reusing recorded hashes gives the same inventory, and changed files are always hashed again', async () => {
  const folder = nodeFolder(root);
  const full = await inventory.build({ kitVersion, ...folder, sha256 });
  let hashed = 0;
  const counting = async (bytes) => { hashed += 1; return sha256(bytes); };
  const reused = await inventory.build({ kitVersion, ...folder, sha256: counting, reuseHashes: true });
  assert.deepEqual([...reused.writes], [...full.writes]);
  assert.ok(hashed < 10, `only the rewritten manifests are hashed again (${hashed})`);

  // An edited registry file must not keep its recorded hash, even at the same size.
  const edited = 'registry/contributors.csv';
  const original = await folder.read(edited);
  const changedBytes = Buffer.from(original); changedBytes[changedBytes.length - 2] ^= 1;
  const changed = await inventory.build({ kitVersion, ...folder, read: async (path) => (path === edited ? changedBytes : folder.read(path)), sha256, reuseHashes: true, changed: new Set([edited]) });
  const entry = JSON.parse(changed.writes.get('files.json')).files.find((file) => file.path === edited);
  assert.equal(entry.hash, await sha256(changedBytes));
});

test('a build keeps the minimum Kit version in catalog.json, and rejects one it cannot use', async () => {
  const folder = nodeFolder(root);
  const committed = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8'));
  const build = (catalog, version = kitVersion) => inventory.build({ kitVersion: version, ...folder, read: async (path) => (path === 'catalog.json' ? Buffer.from(JSON.stringify(catalog)) : folder.read(path)), sha256, reuseHashes: true });

  // A newer Kit is recorded, but it does not make installed apps update.
  const newer = '4.20991231-000000';
  const catalog = JSON.parse((await build(committed, newer)).writes.get('catalog.json'));
  assert.equal(catalog.content_kit_version, newer);
  assert.equal(catalog.minimum_kit_version, committed.minimum_kit_version);

  await assert.rejects(build({ ...committed, minimum_kit_version: newer }), /newer than the Content-Kit in use/);
  await assert.rejects(build({ ...committed, minimum_kit_version: 'latest' }), /minimum_kit_version/);
  const { minimum_kit_version: _, ...missing } = committed;
  await assert.rejects(build(missing), /minimum_kit_version/);
});

test('product, book and experience registries map to the kit platform contracts', async () => {
  const expected = {
    'registry/products.csv': 'platform-products',
    'registry/product-books.csv': 'platform-product-books',
    'registry/book-experiences.csv': 'platform-book-experiences',
    'registry/product-book-experiences.csv': 'platform-product-book-experiences',
    'registry/products_en.csv': 'platform-product-names',
    'registry/books_sa.csv': 'platform-book-names',
    'registry/experiences_kn.csv': 'platform-experience-names',
    'book/bhagavad-gita/experience/gita-sara/configuration.json': 'platform-experience-config'
  };
  const { describe } = await import('../../mygita-app/engine/js/content-kit.js');
  for (const [path, contract] of Object.entries(expected)) {
    assert.equal(inventory.contractFor(path), contract);
    assert.ok(describe().contracts[contract], `the kit knows ${contract}`);
  }
  for (const path of ['registry/shelves.csv', 'registry/products.json', 'registry/sub/products.csv', 'book/bhagavad-gita/configuration.json', 'book/bhagavad-gita/experience/gita-sara/settings.json']) assert.throws(() => inventory.contractFor(path), /explicit contract/, path);
});

test('product_config hashes in catalog.json follow the registry files', async () => {
  const folder = nodeFolder(root);
  const committed = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8'));
  // contributors.csv stands in for a registry file, so this test does not depend on which names are published.
  const edited = 'registry/contributors.csv';
  const changedBytes = Buffer.concat([await folder.read(edited), Buffer.from('\n')]);
  const build = (path) => {
    const catalog = { ...committed, product_config: { schema_version: 1, products: { path, hash: '' }, product_names: { en: { path, hash: '' } } } };
    const read = async (file) => (file === 'catalog.json' ? Buffer.from(JSON.stringify(catalog)) : file === edited ? changedBytes : folder.read(file));
    return inventory.build({ kitVersion, ...folder, read, sha256, reuseHashes: true, changed: new Set([edited]) });
  };
  const config = JSON.parse((await build(edited)).writes.get('catalog.json')).product_config;
  const hash = await sha256(changedBytes);
  assert.deepEqual(config, { schema_version: 1, products: { path: edited, hash }, product_names: { en: { path: edited, hash } } });
  await assert.rejects(build('registry/missing.csv'), /registry\/missing\.csv, which is not in the media folder/);
});

test('in product configuration 2, catalog.json holds the hash of every experience card picture in use, and only those', async () => {
  const folder = nodeFolder(root);
  const committed = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8'));
  // Two files that media has stand in for card pictures; the registry names one of them twice.
  const [first, second] = ['image/bhagavad-gita/chapter-icons/chapter-01.svg', 'image/bhagavad-gita/chapter-icons/chapter-02.svg'];
  const registry = 'registry/book-experiences.csv';
  const build = (pictures, version = 2) => {
    const catalog = { ...committed, product_config: { schema_version: version, book_experiences: { path: registry, hash: '' }, ...(version === 2 ? { card_image_hashes: { 'image/old.webp': 'x' } } : {}) } };
    const rows = pictures.map((picture, index) => `book#experience-${index}#player-1#${index + 1}#${picture}`);
    const text = ['book_id#experience_id#template_id#order#card_image_url', ...rows, ''].join('\n');
    const read = async (file) => (file === 'catalog.json' ? Buffer.from(JSON.stringify(catalog)) : file === registry ? Buffer.from(text) : folder.read(file));
    return inventory.build({ kitVersion, ...folder, read, sha256, reuseHashes: true, changed: new Set([registry]) });
  };
  const hashes = async (...options) => JSON.parse((await build(...options)).writes.get('catalog.json')).product_config.card_image_hashes;
  assert.deepEqual(await hashes([second, first, '', first]), { [first]: await sha256(await folder.read(first)), [second]: await sha256(await folder.read(second)) });
  assert.deepEqual(await hashes(['']), {});
  assert.equal(await hashes([first], 1), undefined, 'configuration 1 has no card pictures');
  await assert.rejects(build(['image/missing.webp']), /image\/missing\.webp, which is not in the media folder/);
});

test('which files belong to the inventory', () => {
  assert.equal(inventory.includes('audio/bhagavad-gita/x.mp3'), true);
  assert.equal(inventory.includes('image/profile/acharya/GJ-09VX-E4D8-1.webp'), true);
  assert.equal(inventory.includes('scripts/build-content-kit4.mjs'), false);
  assert.equal(inventory.includes('files.json'), false);
  assert.equal(inventory.includes('image/.DS_Store'), false);
  assert.equal(inventory.includes('book/.git/x'), false);
});

test('navigation view files map to the kit navigation contracts', async () => {
  const folder = 'book/bhagavad-gita/experience/gita-sara';
  const expected = {
    'views.csv': 'navigation-views',
    'views_en.csv': 'navigation-view-names',
    'groups.csv': 'navigation-groups',
    'groups_kn.csv': 'navigation-group-names',
    'tattvamasi-order.csv': 'navigation-sequence'
  };
  for (const [name, contract] of Object.entries(expected)) assert.equal(inventory.contractFor(`${folder}/${name}`), contract);
  const { describe } = await import('../../mygita-app/engine/js/content-kit.js');
  for (const contract of Object.values(expected)) assert.ok(describe().contracts[contract], `the kit knows ${contract}`);
  assert.throws(() => inventory.contractFor('book/bhagavad-gita/registry/views.csv'), /explicit contract/);
  assert.throws(() => inventory.contractFor(`${folder}/topics.csv`), /explicit contract/);
});

test('book chapter registries map to the kit chapter contracts', () => {
  assert.equal(inventory.contractFor('book/bhagavad-gita/registry/chapters.csv'), 'book-chapters');
  assert.equal(inventory.contractFor('book/bhagavad-gita/registry/chapters_en.csv'), 'book-chapter-names');
  assert.equal(inventory.contractFor('book/purusha-sukta/registry/chapters_sa.csv'), 'book-chapter-names');
  assert.throws(() => inventory.contractFor('book/bhagavad-gita/registry/verse/chapters.csv'), /explicit contract/);
});

test('a changed book file outside the registry gets its new hash in the book manifest', async () => {
  const folder = nodeFolder(root);
  const edited = 'book/bhagavad-gita/verses/master_en.csv';
  const changedBytes = Buffer.concat([await folder.read(edited), Buffer.from('\n')]);
  for (const reuseHashes of [false, true]) {
    const result = await inventory.build({ kitVersion, ...folder, read: async (path) => (path === edited ? changedBytes : folder.read(path)), sha256, reuseHashes, changed: new Set([edited]) });
    const manifest = JSON.parse(result.writes.get('book/bhagavad-gita/manifest.json'));
    assert.equal(manifest.files.find((file) => file.path === edited).hash, await sha256(changedBytes), `reuseHashes ${reuseHashes}`);
  }
});
