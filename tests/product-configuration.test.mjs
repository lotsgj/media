// Products, their books and experiences (S-25 stage A). Readers still see MyGita's own settings, so everything here
// except the names must match them; stage B makes this configuration the one readers see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listMediaBooks, listMediaExperiences, listMediaProducts, openMedia, readMediaExperience, validateProductConfiguration } from '../../mygita-app/engine/js/content-kit.js';
import { compareStageAExperienceConfigurations, compareStageAStructure } from '../../mygita-app/engine/js/stage-a-reader.js';

const readText = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const app = new URL('../../mygita-app/products/', import.meta.url);
const media = await openMedia(readText);
const config = media.catalog.product_config;

async function appProducts() {
  const [, ...lines] = (await readFile(new URL('collection.csv', app), 'utf8')).trim().split(/\r?\n/);
  return Promise.all(lines.map((line) => line.split('#')).filter(([, , enabled]) => enabled === 'true').map(async ([id, folder, , order]) => {
    const distribution = JSON.parse(await readFile(new URL(`${folder}/data/distribution.json`, app), 'utf8'));
    const productText = {};
    for (const { id: experience } of distribution.experiences) {
      const path = `data/experiences/${experience}/experience.json`;
      productText[path] = await readFile(new URL(`${folder}/${path}`, app), 'utf8');
    }
    return { id, order: Number(order), config: distribution, productText };
  }));
}

test('the product configuration is declared and the kit finds no problem in it', async () => {
  assert.ok(config, 'catalog.json declares product_config');
  assert.deepEqual(media.problems, []);
  const report = await validateProductConfiguration(media, { capabilities: { templates: ['player-1', 'player-2', 'player-3', 'player-4'] } });
  assert.deepEqual(report, { blocking: [], warnings: [] });
});

test('products, books, experiences and their settings match the app', async () => {
  const products = await appProducts();
  const files = new Map();
  for (const reference of [config.products, config.product_books, config.book_experiences]) files.set(reference.path, await readText(reference.path));
  const snapshot = { catalog: media.catalog, files };
  assert.deepEqual(compareStageAStructure(snapshot, products), []);
  const source = { readText, loadBook: async (id) => media.books.find((book) => book.id === id).manifest };
  assert.deepEqual(await compareStageAExperienceConfigurations({ snapshot, products, source }), []);
});

test('every product, book and experience has an English name, and each book experience has its own configuration', async () => {
  const paths = new Set();
  let count = 0;
  for (const product of await listMediaProducts(media)) {
    assert.notEqual(product.name, product.product_id);
    for (const book of await listMediaBooks(media, product.product_id)) {
      assert.notEqual(book.name, book.book_id);
      for (const { experience_id: experienceId, name } of await listMediaExperiences(media, { productId: product.product_id, bookId: book.book_id })) {
        assert.notEqual(name, experienceId);
        const experience = await readMediaExperience(media, { productId: product.product_id, bookId: book.book_id, experienceId });
        count += 1;
        paths.add(experience.path);
        for (const path of Object.values(experience.resources)) assert.ok(path.startsWith(`book/${book.book_id}/`), `${path} belongs to ${book.book_id}`);
      }
    }
  }
  assert.ok(count > 0);
  assert.equal(paths.size, count);
});
