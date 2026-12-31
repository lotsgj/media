// scripts/product-config-v2.mjs, which moves the product configuration to version 2 (S-25 stage B). Delete both once
// version 2 is live.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as kit from '../../mygita-app/engine/js/content-kit.js';
import { nodeFolder } from '../scripts/node-folder.mjs';
import { toVersion2 } from '../scripts/product-config-v2.mjs';

const inventory = createRequire(import.meta.url)('../scripts/inventory.cjs');
const root = path.resolve(import.meta.dirname, '..');
const sha256 = async (bytes) => createHash('sha256').update(bytes).digest('hex');
const committed = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));

const v1 = {
  catalog: { product_config: { schema_version: 1, products: { path: 'registry/products.csv' }, product_books: { path: 'registry/product-books.csv' }, book_experiences: { path: 'registry/book-experiences.csv', hash: 'old' } } },
  texts: {
    'registry/product-books.csv': 'product_id#book_id#enabled#order\none#gita#true#1\ntwo#gita#false#1\ntwo#sukta#true#2\n',
    'registry/book-experiences.csv': 'book_id#experience_id#template_id#enabled#order\ngita#yoga#player-2#true#1\ngita#sara#player-3#false#2\nsukta#chant#player-4#true#1\n'
  }
};

test('every product keeps the experiences its books had, shown or hidden as before', () => {
  const { catalog, texts } = toVersion2(v1.catalog, v1.texts, { 'gita/yoga': 'image/gita/experience-card/yoga.webp' });
  assert.equal(texts['registry/book-experiences.csv'], 'book_id#experience_id#template_id#order#card_image_url\ngita#yoga#player-2#1#image/gita/experience-card/yoga.webp\ngita#sara#player-3#2#\nsukta#chant#player-4#1#\n');
  assert.equal(texts['registry/product-book-experiences.csv'], 'product_id#book_id#experience_id#enabled\none#gita#yoga#true\none#gita#sara#false\ntwo#gita#yoga#true\ntwo#gita#sara#false\ntwo#sukta#chant#true\n');
  assert.equal(catalog.product_config.schema_version, 2);
  assert.equal(catalog.product_config.product_book_experiences.path, 'registry/product-book-experiences.csv');
  assert.deepEqual(catalog.product_config.card_image_hashes, {});
  assert.equal(v1.catalog.product_config.schema_version, 1, 'the input is not changed');
});

test('a card picture for an unknown experience, and media already moved, are refused', () => {
  assert.throws(() => toVersion2(v1.catalog, v1.texts, { 'gita/none': 'image/x.webp' }), /gita\/none/);
  const { catalog, texts } = toVersion2(v1.catalog, v1.texts, {});
  assert.throws(() => toVersion2(catalog, texts, {}), /already version 2/);
});

test('this media, moved to version 2, opens without problems and shows readers the same experiences', { skip: committed.product_config.schema_version !== 1 }, async () => {
  const { CARD_PICTURES } = await import('../scripts/product-config-v2.mjs');
  const folder = nodeFolder(root);
  const disk = async (logical) => (await folder.read(logical)).toString('utf8');
  const before = Object.fromEntries(await Promise.all(['registry/product-books.csv', 'registry/book-experiences.csv'].map(async (logical) => [logical, await disk(logical)])));
  const { catalog, texts } = toVersion2(committed, before, CARD_PICTURES);
  const overlay = new Map([...Object.entries(texts), ['catalog.json', JSON.stringify(catalog)]].map(([logical, text]) => [logical, Buffer.from(text)]));
  const read = async (logical) => overlay.get(logical) || folder.read(logical);
  const list = async () => { const files = (await folder.list()).filter((file) => !overlay.has(file.path)); return [...files, ...[...overlay].map(([logical, bytes]) => ({ path: logical, size: bytes.length }))]; };
  const { writes } = await inventory.build({ kitVersion: kit.KIT_VERSION, list, read, sha256, reuseHashes: true, changed: new Set(overlay.keys()) });
  for (const [logical, text] of writes) overlay.set(logical, Buffer.from(text));

  const after = await kit.openMedia(async (logical) => (await read(logical)).toString('utf8'));
  assert.deepEqual(after.problems, []);
  assert.deepEqual(await kit.validateProductConfiguration(after, { capabilities: { templates: kit.SUPPORTED_PLAYER_TEMPLATES } }), { blocking: [], warnings: [] });
  assert.equal(after.catalog.minimum_kit_version, committed.minimum_kit_version, 'installed apps are not made to update');

  const shown = async (media) => {
    const result = [];
    for (const { product_id: productId } of await kit.listMediaProducts(media)) {
      const { resolved } = await kit.resolveProductAvailability(media, { productId });
      const experiences = [];
      for (const { book_id: bookId } of await kit.listMediaBooks(media, productId)) for (const entry of await kit.listMediaExperiences(media, { productId, bookId })) experiences.push([bookId, entry.experience_id, entry.template_id, entry.name, entry.description, entry.features]);
      result.push({ productId, resolved, experiences });
    }
    return result;
  };
  assert.deepEqual(await shown(after), await shown(await kit.openMedia(disk)));

  // The cards readers see today: Gita Chant has the picture of Gita Yoga, and the Suktas have none.
  const cards = Object.fromEntries((await kit.listMediaExperiences(after, { productId: 'bhagavad-gita', bookId: 'bhagavad-gita' })).map((entry) => [entry.experience_id, entry.card_image_url]));
  assert.ok(Object.values(cards).every(Boolean));
  assert.equal(cards['gita-chant'], cards['gita-yoga']);
  assert.equal(new Set(Object.values(cards)).size, 3);
  assert.deepEqual(Object.keys(after.catalog.product_config.card_image_hashes).sort(), [...new Set(Object.values(cards))].sort());
  assert.equal((await kit.listMediaExperiences(after, { productId: 'sukta', bookId: 'purusha-sukta' }))[0].card_image_url, '');
});
