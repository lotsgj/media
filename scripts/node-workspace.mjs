// MyGita's products and experiences, as Node scripts need them: the generated local workspace media-admin also loads.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

export async function nodeWorkspace(mygita = path.resolve(import.meta.dirname, '../../mygita-app')) {
  const file = path.join(mygita, 'engine/js/local-workspace.js');
  const context = { document: { currentScript: { src: pathToFileURL(file).href } }, URL };
  context.globalThis = context;
  vm.runInNewContext(await readFile(file, 'utf8'), context);
  return context.__MYGITA_LOCAL_WORKSPACE__;
}
