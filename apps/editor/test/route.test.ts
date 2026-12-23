import { expect, test } from 'vitest';
import { addressOf, folderOf, nameOf, routeOf, type Route } from '../src/route.ts';

const NAMES = ['Plan', 'v1.2 100% #1?', 'Caf\u00e9', 'Cafe\u0301', '🚀', 'a+b&c=d', '%2F', "it's", 'x.xmind', 'folder', 'map'];

test.each(NAMES)('every address leads back to %s', name => {
  const routes: Route[] = [`${name}.xmind`, `${name}.XMIND`, `Work/${name}/${name}.xmind`].map(path => ({ page: 'map', path }));
  routes.push({ page: 'home', folder: name }, { page: 'home', folder: `Work/${name}` }, { page: 'home', folder: '' });
  for (const route of routes) {
    const { pathname, search, hash } = new URL(addressOf(route), 'http://localhost');
    expect([search, hash]).toEqual(['', '']);
    expect(routeOf(pathname)).toEqual(route);
  }
});

test('addresses are short', () => {
  expect(addressOf({ page: 'map', path: 'Work/Plan.xmind' })).toBe('/map/Work/Plan');
  expect(addressOf({ page: 'home', folder: 'Work' })).toBe('/folder/Work');
});

test('anything else is the home page', () => {
  for (const address of ['/', '', '/map', '/map/', '/other/x', '/map/%', '/folder//']) {
    expect(routeOf(address)).toEqual({ page: 'home', folder: '' });
  }
});

test('names and folders', () => {
  expect([nameOf('Work/v1.2.xmind'), nameOf('Work'), folderOf('a/b/c.xmind'), folderOf('c.xmind')]).toEqual(['v1.2', 'Work', 'a/b', '']);
});
