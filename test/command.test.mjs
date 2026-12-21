import test from 'node:test';
import assert from 'node:assert/strict';
import { commandItems } from '../public/command.mjs';

const actions = [{ label: 'Add introduction', action: 'intro-add' }, { label: 'New engagement', action: 'ws-new' }];
const pages = [{ label: 'Overview', href: '/introductions' }, { label: 'Pipelines', href: '/work/solutions' }];
const intros = [{ person: 'Harper Hayes', company: 'Elm Street Eats', client: 'Grove Kitchen', client_id: 'c2', key: 'n1' },
  { person: '', company: 'Rivermere BBQ', client: 'Northline', client_id: 'c1', key: 'n2' }];
const clients = [{ id: 'c1', name: 'Northline' }];
const deals = [{ id: 'd1', company: 'Kite Kitchen', title: 'Market entry advisory' }];
const titles = groups => groups.map(g => g.title);

test('With no query the menu lists actions and pages only', () => {
  const groups = commandItems({ actions, pages, intros, clients, deals });
  assert.deepEqual(titles(groups), ['Actions', 'Go to']);
  assert.equal(groups[0].items[0].action, 'intro-add');
});

test('Typing searches introductions, clients and deals and links to each', () => {
  const groups = commandItems({ q: 'kitchen', actions, pages, intros, clients, deals });
  assert.deepEqual(titles(groups), ['Introductions', 'Deals']);
  assert.equal(groups[0].items[0].href, '/introductions?open=c2~n1');
  assert.equal(groups[0].items[0].sub, 'Elm Street Eats · for Grove Kitchen');
  assert.equal(groups[1].items[0].href, '/work/solutions/d1');
  const north = commandItems({ q: 'North', actions, pages, intros, clients, deals });
  assert.deepEqual(titles(north), ['Introductions', 'Clients']);
  assert.equal(north[0].items[0].label, 'Rivermere BBQ');
  assert.equal(north[1].items[0].href, '/clients/c1');
});

test('Actions and pages are filtered by the query too', () => {
  assert.deepEqual(titles(commandItems({ q: 'pipe', actions, pages })), ['Go to']);
  assert.deepEqual(commandItems({ q: 'zzz', actions, pages, intros, clients, deals }), []);
});
