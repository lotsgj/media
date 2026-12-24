// What must always hold for the views of Gita Sara. Names, order, topics and anchors are content, edited in the admin,
// so they are not checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as kit from '../../mygita-app/engine/js/content-kit.js';

const folder = 'book/bhagavad-gita/experience/gita-sara';
const languages = ['en', 'kn'];
const rowsOf = async (name) => (await readFile(`${folder}/${name}`, 'utf8')).trimEnd().split('\n').slice(1).map((line) => line.split('#'));
const media = await kit.openMedia((logical) => readFile(logical, 'utf8'));
const views = await kit.listNavigationViews(media, 'bhagavad-gita', 'gita-sara');
const shown = views.filter((view) => view.enabled === 'true');

test('Gita Sara has views, at least one shown, and the kit finds no errors in them', async () => {
  assert.ok(shown.length >= 1);
  assert.deepEqual((await kit.validateNavigationViews(media, 'bhagavad-gita', 'gita-sara')).errors, []);
});

test('every view that is shown, and every group in it, is named in English and Kannada', async () => {
  const groups = (await rowsOf('groups.csv')).filter(([, , , chapter]) => !chapter); // the others take their chapter's name
  for (const language of languages) {
    const viewNames = new Map(await rowsOf(`views_${language}.csv`));
    const groupNames = new Map((await rowsOf(`groups_${language}.csv`)).map(([view, group, name]) => [`${view}/${group}`, name]));
    for (const { view_id: id } of shown) {
      assert.ok(viewNames.get(id)?.trim(), `${id} has no ${language} name`);
      for (const [view, group] of groups) if (view === id) assert.ok(groupNames.get(`${id}/${group}`)?.trim(), `${id}, ${group} has no ${language} name`);
    }
  }
});

test('every view that is shown holds each verse of Gita Sara exactly once', async () => {
  const sequence = (await rowsOf('sequence.csv')).map((row) => row[3]).sort();
  for (const { view_id: id } of shown) {
    assert.deepEqual([...(await kit.readNavigationView(media, 'bhagavad-gita', 'gita-sara', id)).sids].sort(), sequence, id);
  }
});
