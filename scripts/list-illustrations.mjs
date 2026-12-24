// Lists the picture of each brief in docs/<experience>-<slot>-briefs/ in the tables its experience reads, when the
// picture exists and the verse has none yet. It covers every experience that shows pictures with its verses. The rules
// live in scripts/illustrations.cjs, written to be shared with media-admin.
// Nothing is written if any brief or picture is wrong. Rebuild the inventory afterwards.
//   node scripts/list-illustrations.mjs [media folder]
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { nodeWorkspace } from './node-workspace.mjs';

const illustrations = createRequire(import.meta.url)('./illustrations.cjs');
const media = path.resolve(import.meta.dirname, '..');
const { checkMediaFileSize } = await import(pathToFileURL(path.resolve(media, '../mygita-app/engine/js/content-kit.js')).href);
const root = path.resolve(process.argv[2] || media);
const orMissing = (missing) => (error) => { if (error.code === 'ENOENT') return missing; throw error; };

const writes = new Map();
const readText = async (logical) => writes.get(logical) ?? readFile(path.join(root, logical), 'utf8');
const report = [];
const problems = [];
for (const target of await illustrations.targets({ workspace: await nodeWorkspace(), readText })) {
  const names = (await readdir(path.join(root, target.briefs)).catch(orMissing([]))).filter((name) => name.endsWith('.md'));
  if (!names.length) { report.push(`${target.experience}: no briefs in ${target.briefs}`); continue; }
  const texts = new Map();
  for (const file of illustrations.filesOf(target)) texts.set(file, await readText(file));
  for (const name of names.sort((left, right) => left.localeCompare(right, 'en', { numeric: true }))) {
    const sid = name.slice(0, -3);
    const label = `${target.experience} ${sid}`;
    try {
      if (illustrations.listed(target, texts, sid)) { report.push(`${label}: already listed`); continue; }
      const text = await readText(`${target.briefs}/${name}`);
      const { fileName, descriptions } = illustrations.readBrief(text, Object.keys(target.metadata));
      const bytes = await readFile(path.join(root, target.folder, path.basename(fileName))).catch(orMissing(null));
      if (!bytes) { report.push(`${label}: no picture yet (${fileName})`); continue; }
      for (const [file, next] of illustrations.add({ target, texts, sid, fileName, bytes, descriptions, checkMediaFileSize })) { texts.set(file, next); writes.set(file, next); }
      writes.set(`${target.briefs}/${name}`, illustrations.markListed(text, target.title, fileName));
      report.push(`${label}: listed ${fileName}`);
    } catch (error) { problems.push(`${label}: ${error.message}`); }
  }
}
if (problems.length) {
  console.error([...problems, 'Nothing was written.'].join('\n'));
  process.exitCode = 1;
} else {
  for (const [file, text] of writes) await writeFile(path.join(root, file), text);
  console.log(report.join('\n'));
}
