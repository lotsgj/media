// Moves the product configuration to version 2 (S-25 stage B): which experiences each product offers gets its own file,
// registry/product-book-experiences.csv, and an experience's card on Home gets its picture. What readers see stays the
// same. Run once, when stage B goes live, on media as it is then:  node scripts/product-config-v2.mjs
// Then: pnpm validate && pnpm test. minimum_kit_version is not changed. Delete this script and its test afterwards.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The pictures MyGita shows on its cards today; the Suktas have none and get the app's own artwork.
const folder = 'image/bhagavad-gita/experience-card';
export const CARD_PICTURES = Object.freeze({
  'bhagavad-gita/gita-chant': `${folder}/gita-yoga.webp`,
  'bhagavad-gita/gita-yoga': `${folder}/gita-yoga.webp`,
  'bhagavad-gita/gita-sara': `${folder}/gita-sara.webp`,
  'bhagavad-gita/gita-700': `${folder}/gita-700.webp`
});
const ASSOCIATIONS = 'registry/product-book-experiences.csv';

const rowsOf = (text) => {
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  const names = header.split('#');
  return lines.filter(Boolean).map((line) => Object.fromEntries(line.split('#').map((value, index) => [names[index], value])));
};
const table = (names, rows) => `${[names, ...rows.map((row) => names.map((name) => row[name]))].map((fields) => fields.join('#')).join('\n')}\n`;

// The catalog and registry texts in version 2. The inventory build fills in the hashes.
export function toVersion2(catalog, texts, pictures = {}) {
  const config = catalog.product_config;
  if (config?.schema_version !== 1) throw new Error(config ? `The product configuration is already version ${config.schema_version}.` : 'catalog.json has no product_config.');
  const experiences = rowsOf(texts[config.book_experiences.path]);
  const unknown = Object.keys(pictures).filter((key) => !experiences.some((row) => `${row.book_id}/${row.experience_id}` === key));
  if (unknown.length) throw new Error(`Card pictures for unknown experiences: ${unknown.join(', ')}.`);
  const associations = rowsOf(texts[config.product_books.path]).flatMap(({ product_id, book_id }) => experiences.filter((row) => row.book_id === book_id)
    .map(({ experience_id, enabled }) => ({ product_id, book_id, experience_id, enabled })));
  return {
    catalog: { ...catalog, product_config: { ...config, schema_version: 2, product_book_experiences: { path: ASSOCIATIONS, hash: '' }, card_image_hashes: {} } },
    texts: {
      ...texts,
      [config.book_experiences.path]: table(['book_id', 'experience_id', 'template_id', 'order', 'card_image_url'], experiences.map((row) => ({ ...row, card_image_url: pictures[`${row.book_id}/${row.experience_id}`] || '' }))),
      [ASSOCIATIONS]: table(['product_id', 'book_id', 'experience_id', 'enabled'], associations)
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(import.meta.dirname, '..');
  const at = (logical) => path.join(root, logical);
  const catalog = JSON.parse(await readFile(at('catalog.json'), 'utf8'));
  const { product_books: books, book_experiences: experiences } = catalog.product_config || {};
  const before = Object.fromEntries(await Promise.all([books, experiences].filter(Boolean).map(async (reference) => [reference.path, await readFile(at(reference.path), 'utf8')])));
  const next = toVersion2(catalog, before, CARD_PICTURES);
  for (const [logical, text] of Object.entries(next.texts)) if (text !== before[logical]) await writeFile(at(logical), text);
  await writeFile(at('catalog.json'), `${JSON.stringify(next.catalog, null, 2)}\n`);
  for (const script of ['build-content-kit4', 'publish-media', 'build-content-kit4']) execFileSync(process.execPath, [`scripts/${script}.mjs`], { cwd: root, stdio: 'inherit' });
  console.log('The product configuration is now version 2.');
}
