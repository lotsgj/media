// The rules for giving a verse its own picture, for every experience that shows pictures with its verses. Shared by
// scripts/list-illustrations.mjs (Node) and media-admin (browser, as a classic script: globalThis.MediaIllustrations).
// Nothing here names an experience: the tables, columns, collection and languages come from the experience's
// experience.json (through MyGita's local workspace) and the book's image registry. It writes no files.
//
//   targets({ workspace, readText }) → one target per experience, book and picture collection. An experience takes part
//                        when experience.json has an image binding that lists its `collections`. Chapter icons do not:
//                        there is one per chapter, shared by the experiences, not one per verse.
//   filesOf(target)    → the paths add() needs in `texts`, a Map<path, text>.
//   listed(target, texts, sid) → whether the verse already shows a picture (or a deck, where the experience mixes media).
//   freeVerses(target, texts) → the verses with neither, in reading order.
//   nextFileName(target, texts, sid, paths) → the name for a new picture, past every number used in `paths` or the tables.
//   add({ target, texts, sid, fileName, bytes, descriptions: { <language>: text }, checkMediaFileSize })
//                      → Map<path, new text>, or throws an Error saying what is wrong. `texts` is not changed.
//                        checkMediaFileSize is Content-Kit's: the size limit is the kit's, not ours.
//   readBrief(text, languages), markListed(text, title, fileName) → the picture briefs in docs/.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MediaIllustrations = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  // One shape for all verse pictures, so any experience can show any of them.
  const WIDTH = 1122;
  const HEIGHT = 1402;
  const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

  function parse(text, file, columns = null) {
    const [header = '', ...lines] = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').filter(Boolean);
    if (columns && header !== columns.join('#')) throw new Error(`${file} does not have the expected columns: ${columns.join('#')}.`);
    const names = header.split('#');
    const cell = (line, name) => line.split('#')[names.indexOf(name)];
    return { header, lines, cell, rows: () => lines.map((line) => Object.fromEntries(names.map((name) => [name, cell(line, name)]))) };
  }

  async function targets({ workspace, readText }) {
    const catalog = JSON.parse(await readText('catalog.json'));
    const found = [];
    for (const product of workspace.products) {
      for (const { id: experience } of product.config?.experiences || []) {
        const config = JSON.parse(product.productText[`data/experiences/${experience}/experience.json`]);
        const books = config.verseCollections?.length ? config.verseCollections : [config.verseCollection];
        for (const [slot, binding] of Object.entries(config.bindings || {})) {
          if (binding.contentType !== 'image') continue;
          const collections = (binding.collections || []).filter((id) => id !== config.fallbacks?.[slot]?.collection);
          for (const book of books) for (const collection of collections) {
            const resources = { ...config.resources, ...config.collectionResources?.[book] };
            const manifest = JSON.parse(await readText(catalog.books.find((entry) => entry.book_id === book).manifest));
            const registry = manifest.collections.find((entry) => entry.content_type === 'image');
            const variants = async (part) => (registry?.parts[part] ? parse(await readText(registry.parts[part].variants)).rows().filter((row) => row.collection_id === collection) : []);
            const defaults = registry ? parse(await readText(registry.defaults)).rows() : [];
            const defaultId = defaults.find((row) => row.collection_id === collection && row.part === binding.part)?.default_variant_id;
            const pictures = (await variants(binding.part)).find((row) => row.variant_id === defaultId);
            if (!pictures || !resources[binding.resource]) throw new Error(`${experience}: the picture collection ${collection} is not set up in ${book}.`);
            const [first] = parse(await readText(pictures.content_url)).rows();
            const files = {
              verses: resources.sequence || Object.values(manifest.runtime_view.verses.masters)[0],
              pictures: resources[binding.resource],
              catalog: pictures.content_url
            };
            if (resources.media) files.media = resources.media;
            found.push(Object.freeze({
              experience, title: config.title, book, slot, collection,
              columns: Object.freeze([binding.collectionField, binding.orderField]),
              files: Object.freeze(files),
              metadata: Object.freeze(Object.fromEntries((await variants('metadata')).map((row) => [row.languages, row.content_url]))),
              folder: first ? first.image_url.slice(0, first.image_url.lastIndexOf('/')) : `image/${book}/${experience}/${slot}`,
              briefs: `docs/${experience}-${slot}-briefs`
            }));
          }
        }
      }
    }
    return found;
  }
  const filesOf = (target) => [...Object.values(target.files), ...Object.values(target.metadata)];

  const COLUMNS = {
    pictures: (target) => ['cid', 'snum', 'sid', 'order', ...target.columns],
    media: () => ['cid', 'snum', 'sid', 'order', 'media_type', 'collection', 'asset_order'],
    catalog: () => ['sid', 'order', 'image_url']
  };
  const METADATA = ['sid', 'order', 'alt_text', 'caption'];
  const open = (target, texts, name) => parse(texts.get(target.files[name]), target.files[name], COLUMNS[name]?.(target));

  // Where an experience mixes media, its media table decides what a verse shows; otherwise its picture table does.
  function listed(target, texts, sid) {
    const table = open(target, texts, target.files.media ? 'media' : 'pictures');
    return table.lines.some((line) => table.cell(line, 'sid') === sid);
  }

  function freeVerses(target, texts) {
    const verses = open(target, texts, 'verses');
    const shown = open(target, texts, target.files.media ? 'media' : 'pictures');
    const taken = new Set(shown.lines.map((line) => shown.cell(line, 'sid')));
    return verses.lines.map((line) => verses.cell(line, 'sid')).filter((sid) => !taken.has(sid));
  }

  function nextFileName(target, texts, sid, paths) {
    const prefix = `${target.folder}/${sid}-`;
    const catalog = open(target, texts, 'catalog');
    const used = [
      ...[...paths].filter((file) => file.startsWith(prefix)).map((file) => /^(\d+)\./.exec(file.slice(prefix.length))?.[1]),
      ...catalog.lines.filter((line) => catalog.cell(line, 'sid') === sid).map((line) => catalog.cell(line, 'order'))
    ];
    return `${sid}-${Math.max(0, ...used.map((number) => Number(number) || 0)) + 1}.webp`;
  }

  // Width, height and transparency from a WebP file's first chunk, or null when the bytes are not WebP.
  function webpInfo(bytes) {
    const text = (at) => String.fromCharCode(...bytes.slice(at, at + 4));
    if (!bytes || bytes.length < 30 || text(0) !== 'RIFF' || text(8) !== 'WEBP') return null;
    const u16 = (at) => bytes[at] | (bytes[at + 1] << 8);
    const u24 = (at) => u16(at) | (bytes[at + 2] << 16);
    if (text(12) === 'VP8X') return { width: u24(24) + 1, height: u24(27) + 1, alpha: Boolean(bytes[20] & 0x10) };
    if (text(12) === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) return { width: u16(26) & 0x3fff, height: u16(28) & 0x3fff, alpha: false };
    if (text(12) === 'VP8L' && bytes[20] === 0x2f) {
      return { width: 1 + (u16(21) & 0x3fff), height: 1 + ((bytes[22] >> 6) | (bytes[23] << 2) | ((bytes[24] & 0x0f) << 10)), alpha: Boolean(bytes[24] & 0x10) };
    }
    return null;
  }

  function checkPicture(fileName, bytes, checkMediaFileSize) {
    if (!bytes) throw new Error(`There is no picture ${fileName}.`);
    const info = webpInfo(bytes);
    if (!info) throw new Error(`${fileName} is not a WebP picture.`);
    const size = checkMediaFileSize({ use: 'image', mimeType: 'image/webp', sizeBytes: bytes.length });
    if (!size.ok) throw new Error(`${fileName}: ${size.message}`);
    if (info.width !== WIDTH || info.height !== HEIGHT) throw new Error(`${fileName} is ${info.width} × ${info.height}; it must be ${WIDTH} × ${HEIGHT}.`);
    if (info.alpha) throw new Error(`${fileName} must not have transparency.`);
  }

  function checkDescription(language, value) {
    const text = String(value ?? '').trim();
    const name = languageNames.of(language);
    if (!text) throw new Error(`The ${name} description is missing.`);
    if (/[#\\\r\n]/.test(text)) throw new Error(`The ${name} description must be one line, without # or \\.`);
    return text;
  }

  function add({ target, texts, sid, fileName, bytes, descriptions = {}, checkMediaFileSize }) {
    const verses = open(target, texts, 'verses');
    const place = new Map(verses.lines.map((line, index) => [verses.cell(line, 'sid'), index]));
    if (!place.has(sid)) throw new Error(`${sid} is not in ${target.experience}.`);
    if (listed(target, texts, sid)) throw new Error(`${sid} already has a picture or a deck.`);
    const name = String(fileName ?? '');
    const number = name.startsWith(`${sid}-`) ? /^([1-9]\d*)\.webp$/.exec(name.slice(sid.length + 1))?.[1] : null;
    if (!number) throw new Error(`${name || 'The picture'} must be named ${sid}-<number>.webp.`);
    const catalog = open(target, texts, 'catalog');
    if (catalog.lines.some((line) => line.startsWith(`${sid}#${number}#`))) throw new Error(`${sid}: picture number ${number} is already used.`);
    checkPicture(name, bytes, checkMediaFileSize);

    const verse = verses.lines[place.get(sid)];
    const identity = [verses.cell(verse, 'cid'), verses.cell(verse, 'snum'), sid];
    const rows = [
      [target.files.pictures, open(target, texts, 'pictures'), [...identity, 1, target.collection, number]],
      [target.files.catalog, catalog, [sid, number, `${target.folder}/${name}`]]
    ];
    if (target.files.media) rows.push([target.files.media, open(target, texts, 'media'), [...identity, 1, 'image', target.collection, number]]);
    for (const [language, file] of Object.entries(target.metadata)) rows.push([file, parse(texts.get(file), file, METADATA), [sid, number, checkDescription(language, descriptions[language]), '']]);

    const writes = new Map();
    for (const [file, { header, lines, cell }, row] of rows) {
      const next = lines.findIndex((line) => place.get(cell(line, 'sid')) > place.get(sid));
      lines.splice(next < 0 ? lines.length : next, 0, row.join('#'));
      writes.set(file, `${[header, ...lines].join('\n')}\n`);
    }
    return writes;
  }

  function readBrief(text, languages) {
    const find = (pattern, what) => { const match = pattern.exec(text); if (!match) throw new Error(`The brief has no ${what}.`); return match[1].trim(); };
    return {
      fileName: find(/\*\*Save as\*\* \| `([^`]+)`/, '"Save as" file name'),
      descriptions: Object.fromEntries(languages.map((language) => [language, find(new RegExp(`^- \\*\\*${languageNames.of(language)}.*?:\\*\\* (.+)$`, 'm'), `${languageNames.of(language)} description`)]))
    };
  }
  const markListed = (text, title, fileName) => text.replace(/(\| \*\*Status\*\* \| ).*? \|/, (match, start) => `${start}Listed in ${title} (\`${fileName}\`) |`);

  return { WIDTH, HEIGHT, targets, filesOf, listed, freeVerses, nextFileName, add, webpInfo, readBrief, markListed };
});
