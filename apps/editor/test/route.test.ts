import { expect, test } from 'vitest';
import { addressOf, folderOf, nameOf, routeOf, topicRoute, type Route } from '../src/route.ts';

const NAMES = ['Plan', 'v1.2 100% #1?', 'Caf\u00e9', 'Cafe\u0301', '🚀', 'a+b&c=d', '%2F', "it's", 'x.xmind', 'folder', 'map'];

test.each(NAMES)('every address leads back to %s', name => {
  const routes: Route[] = [`${name}.xmind`, `${name}.XMIND`, `Work/${name}/${name}.xmind`].map(path => ({ page: 'map', path }));
  routes.push({ page: 'home', folder: name }, { page: 'home', folder: `Work/${name}` }, { page: 'home', folder: '' });
  routes.push({ page: 'home', folder: '', find: name }, { page: 'home', folder: 'Work', find: ` ${name} x` });
  routes.push({ page: 'map', path: `${name}.xmind`, topic: { name } }, { page: 'map', path: 'x.xmind', topic: { name: 'r.0.s1', sheet: 12 } });
  routes.push({ page: 'due' });
  for (const route of routes) {
    const { pathname, search, hash } = new URL(addressOf(route), 'http://localhost');
    expect(hash).toBe('');
    expect(search === '').toBe(!('find' in route || 'topic' in route));
    expect(routeOf(pathname, search)).toEqual(route);
  }
});

test('addresses are short', () => {
  expect(addressOf({ page: 'map', path: 'Work/Plan.xmind' })).toBe('/map/Work/Plan');
  expect(addressOf({ page: 'home', folder: 'Work' })).toBe('/folder/Work');
  expect(addressOf({ page: 'due' })).toBe('/due');
  expect(addressOf({ page: 'home', folder: '', find: 'berlin' })).toBe('/?find=berlin');
  expect(addressOf(topicRoute('Garden.xmind', '77c0', 2))).toBe('/map/Garden?topic=77c0');
  expect(addressOf(topicRoute('Garden.xmind', 'r.0.1', 2))).toBe('/map/Garden?topic=r.0.1&sheet=2');
});

test('anything else is the home page', () => {
  for (const address of ['/', '', '/map', '/map/', '/other/x', '/due/x', '/map/%', '/folder//']) {
    expect(routeOf(address)).toEqual({ page: 'home', folder: '' });
  }
});

test('parts that make no sense are left out', () => {
  expect(routeOf('/', '?find=')).toEqual({ page: 'home', folder: '' });
  expect(routeOf('/map/a', '?topic=&sheet=2')).toEqual({ page: 'map', path: 'a.xmind' });
  for (const sheet of ['x', '0', '-1', '1.5', '']) expect(routeOf('/map/a', `?topic=t&sheet=${sheet}`)).toEqual({ page: 'map', path: 'a.xmind', topic: { name: 't' } });
  expect(routeOf('/', '?find=%E0%A4%A')).toMatchObject({ page: 'home' });
});

test('names and folders', () => {
  expect([nameOf('Work/v1.2.xmind'), nameOf('Work'), folderOf('a/b/c.xmind'), folderOf('c.xmind')]).toEqual(['v1.2', 'Work', 'a/b', '']);
});
