import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as kit from '../../mygita-app/engine/js/content-kit.js';

const folder = 'book/bhagavad-gita/experience/gita-sara';
const rowsOf = async (name) => (await readFile(`${folder}/${name}`, 'utf8')).trimEnd().split('\n').slice(1).map((line) => line.split('#'));
const media = await kit.openMedia((logical) => readFile(logical, 'utf8'));
const view = (language) => kit.readNavigationView(media, 'bhagavad-gita', 'gita-sara', 'tattvamasi', language);
const outline = (groups) => groups.map((group) => (group.children.length ? [group.name, outline(group.children)] : [group.name, group.sids.length]));

test('Gita Sara offers its chapters first, then Tattvamasi, named in English and Kannada', async () => {
  const views = async (language) => (await kit.listNavigationViews(media, 'bhagavad-gita', 'gita-sara', language)).map(({ view_id: id, name, enabled }) => [id, name, enabled]);
  assert.deepEqual(await views('en'), [['chapters', 'By chapter', 'true'], ['tattvamasi', 'Tattvamasi', 'true']]);
  assert.deepEqual(await views('kn'), [['chapters', 'ಅಧ್ಯಾಯವಾರು', 'true'], ['tattvamasi', 'ತತ್ತ್ವಮಸಿ', 'true']]);
});

test('the views have no errors and nothing is left out or unnamed', async () => {
  assert.deepEqual(await kit.validateNavigationViews(media, 'bhagavad-gita', 'gita-sara'), { errors: [], warnings: [] });
});

test('Tattvamasi holds the 160 verses of Gita Sara, each once', async () => {
  const { sids } = await view('en');
  const sequence = (await rowsOf('sequence.csv')).map((row) => row[3]);
  assert.equal(sids.length, 160);
  assert.deepEqual([...sids].sort(), [...sequence].sort());
});

test('Tattvamasi has three parts of three topics between the prayers', async () => {
  assert.deepEqual(outline((await view('en')).groups), [
    ['Auspicious Prayers', 6],
    ['Dhyāna', 9],
    ['Tvam · You', [['My Battles', 13], ['Who am I?', 12], ['Body & mind', 19]]],
    ['Tat · That', [['What is everything?', 12], ['Where is the Divine?', 18], ['How are we connected?', 9]]],
    ['Asi · Are', [['How should I act?', 10], ['How can I contribute?', 11], ['How do I live wisdom?', 22]]],
    ['Gita Aarati', 10],
    ['Mangala Shlokas', 9]
  ]);
});

test('every topic opens with its anchor verses; prayers have no role', async () => {
  const roles = new Map();
  for (const [, group, , role] of await rowsOf('tattvamasi-order.csv')) roles.set(group, [...(roles.get(group) || []), role]);
  const chapters = new Set((await rowsOf('groups.csv')).filter((row) => row[3]).map((row) => row[1]));
  for (const [group, list] of roles) {
    if (chapters.has(group)) assert.ok(list.every((role) => role === ''), group);
    else assert.match(list.join(' '), /^(anchor ){2,4}(power ?)+$/, group);
  }
});
