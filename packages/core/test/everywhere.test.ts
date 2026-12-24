import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { buildScene, dropAt, moveTopics, neighbor, topicAt, type Direction, type MeasureText, type Scene, type SceneNode, type Sheet, type Topic } from '../src/index.ts';
import { layoutSheet } from '../src/layout/sheet.ts';
import { indexIn, isWithin, listOf, parentKey } from '../src/topic/path.ts';

// Keys and dragging in every layout. What is particular to maps is in navigate.test.ts and drop.test.ts.
const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const UI = 'org.xmind.ui.';
const [ORG, TREE, RIGHT, TIMELINE, LEFT_HEAD, RIGHT_HEAD] = ['org-chart.down', 'tree.right', 'logic.right', 'timeline.horizontal', 'fishbone.leftHeaded', 'fishbone.rightHeaded'].map(name => UI + name) as [string, string, string, string, string, string];
const t = (title: string, ...attached: Topic[]): Topic => ({ title, id: title, ...(attached.length > 0 && { children: { attached } }) });
const sheetOf = (rootTopic: Topic, structureClass: string): Sheet => ({ rootTopic: { ...rootTopic, structureClass } });
const sceneOf = (rootTopic: Topic, structureClass: string) => buildScene(sheetOf(rootTopic, structureClass), measure);
const nodeOf = (scene: Scene, title: string) => scene.nodes.find(({ topic }) => topic.title === title)!;
const go = (scene: Scene, from: string, ...directions: Direction[]) => {
  let key: string | null = nodeOf(scene, from).key;
  for (const direction of directions) key = key && neighbor(scene, key, direction);
  return scene.nodes.find(node => node.key === key)?.topic.title ?? null;
};
const map = t('root', t('a', t('a1', t('a11')), t('a2')), t('b', t('b1'), t('b2')), t('c'));

test('arrows in an org chart', () => {
  const scene = sceneOf(map, ORG);
  expect(['a', 'b', 'c']).toContain(go(scene, 'root', 'down'));
  expect([go(scene, 'a', 'right'), go(scene, 'b', 'right'), go(scene, 'c', 'left'), go(scene, 'b', 'left')]).toEqual(['b', 'c', 'b', 'a']);
  expect([go(scene, 'a', 'up'), go(scene, 'a2', 'up'), go(scene, 'a11', 'up')]).toEqual(['root', 'a', 'a1']);
  expect(['b1', 'b2']).toContain(go(scene, 'b', 'down'));
  expect([go(scene, 'a2', 'right'), go(scene, 'b1', 'left')]).toEqual(['b1', 'a2']); // on to the cousin
});

test('arrows in a tree read like an outline', () => {
  const scene = sceneOf(map, TREE);
  const order = ['root', 'a', 'a1', 'a11', 'a2', 'b', 'b1', 'b2', 'c'];
  for (const [i, title] of order.entries()) {
    if (i > 0) expect([title, go(scene, title, 'up')]).toEqual([title, order[i - 1]]);
    if (i < order.length - 1) expect([title, go(scene, title, 'down')]).toEqual([title, order[i + 1]]);
  }
  expect([go(scene, 'a', 'right'), go(scene, 'a1', 'left'), go(scene, 'b', 'left')]).toEqual(['a1', 'a', 'root']);
});

test('arrows on a timeline and on ribs', () => {
  const timeline = sceneOf(map, TIMELINE);
  expect([go(timeline, 'root', 'right'), go(timeline, 'a', 'right'), go(timeline, 'c', 'left'), go(timeline, 'a', 'left')]).toEqual(['a', 'b', 'b', 'root']);
  expect([go(timeline, 'a', 'up'), go(timeline, 'a2', 'down'), go(timeline, 'b', 'down'), go(timeline, 'b1', 'up'), go(timeline, 'a1', 'down')]).toEqual(['a2', 'a', 'b1', 'b', 'a2']);
  for (const [structureClass, outward, inward] of [[LEFT_HEAD, 'right', 'left'], [RIGHT_HEAD, 'left', 'right']] as const) {
    const scene = sceneOf(map, structureClass);
    expect([go(scene, 'root', outward), go(scene, 'a', outward), go(scene, 'c', inward), go(scene, 'a', inward)]).toEqual(['a', 'b', 'b', 'root']);
    expect([go(scene, 'a', 'down'), go(scene, 'a1', 'up'), go(scene, 'b', 'up'), go(scene, 'b1', 'down'), go(scene, 'b2', 'down'), go(scene, 'a1', inward), go(scene, 'a1', outward)]).toEqual(['a1', 'a', 'b1', 'b', 'b1', 'a', 'a11']);
  }
});

test('in a row, the topic of a summary is beneath what it sums up', () => {
  const root = { ...t('root', t('a', t('a1')), t('b'), t('c')), summaries: [{ range: '(0,1)', topicId: 's' }] };
  root.children = { ...root.children, summary: [t('s', t('s1'))] };
  const scene = sceneOf(root, ORG);
  expect([go(scene, 'a1', 'down'), go(scene, 'b', 'down'), go(scene, 's', 'down')]).toEqual(['s', 's', 's1']);
  expect(['a', 'b']).toContain(go(scene, 's', 'up'));
});

const classes = fc.constantFrom(undefined, undefined, ORG, TREE, RIGHT, TIMELINE, LEFT_HEAD);
const roots = fc.constantFrom(ORG, TREE, `${UI}tree.left`, TIMELINE, LEFT_HEAD, RIGHT_HEAD, RIGHT, `${UI}map.clockwise`);
const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.record({
    title: fc.constantFrom('a', 'some words', 'a title that is a good deal longer'),
    structureClass: classes,
    children: fc.record({ attached: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'any' }) }),
  }, { noNullPrototype: true }) as fc.Arbitrary<Topic>,
}));

test('arrows lead from every topic to every other one, and never the wrong way', async () => {
  await fc.assert(
    fc.property(tree, roots, (root, structureClass) => {
      const scene = sceneOf(root, structureClass);
      const boxes = new Map(scene.nodes.map(({ key, box }) => [key, box]));
      const [ahead, back] = [new Map<string, string[]>(), new Map<string, string[]>()];
      for (const { key } of scene.nodes) {
        for (const direction of ['up', 'down', 'left', 'right'] as const) {
          const next = neighbor(scene, key, direction);
          if (next === null) continue;
          const [box, to] = [{ ...boxes.get(key)! }, { ...boxes.get(next)! }];
          const sign = direction === 'down' || direction === 'right' ? 1 : -1;
          // Ribs come one after the other where they begin, and their ends can be at any distance.
          const ribs = parentKey(next) ?? '';
          if (boxes.get(ribs)?.flow === 'ribs' && isWithin(key, ribs) && key !== ribs && !isWithin(key, next)) for (const [end, rib] of [[box, key.split('.').slice(0, next.split('.').length).join('.')], [to, next]] as const) Object.assign(end, { x: boxes.get(rib)!.joint!.x, w: 0 });
          const moves = direction === 'up' || direction === 'down' ? [to.y - box.y, to.y + to.h - box.y - box.h] : [to.x - box.x, to.x + to.w - box.x - box.w];
          // The line from a topic on a rib leads to the rib, whose topic can be a little further out.
          const isAlongRib = to.flow === 'twigs' && isWithin(key, next);
          if (!isAlongRib) expect([key, direction, next, Math.max(...moves.map(move => move * sign)) > 0]).toEqual([key, direction, next, true]);
          ahead.set(key, [...(ahead.get(key) ?? []), next]);
          back.set(next, [...(back.get(next) ?? []), key]);
        }
      }
      for (const links of [ahead, back]) {
        const found = new Set(['r']);
        for (const key of found) for (const next of links.get(key) ?? []) found.add(next); // it grows while it is walked
        expect(scene.nodes.map(({ key }) => key).filter(key => !found.has(key))).toEqual([]);
      }
    }),
    { numRuns: Number(process.env.MAPS ?? 300) },
  );
}, 30_000);

/** The middle of the part of a topic's box that means before or after it, or into it. */
function pointOn({ box }: SceneNode, isAcross: boolean, share: number) {
  return isAcross ? { x: box.x + box.w * share, y: box.y + box.h / 2 } : { x: box.x + box.w / 2, y: box.y + box.h * share };
}
const NOWHERE = { x: 0, y: 0 };

test('dropping before, after and onto a topic where topics are side by side', () => {
  for (const [structureClass, sign] of [[ORG, 1], [TIMELINE, 1], [LEFT_HEAD, 1], [RIGHT_HEAD, -1]] as const) {
    const scene = sceneOf(map, structureClass);
    const b = nodeOf(scene, 'b');
    const [low, high] = [dropAt(scene, ['r.2'], pointOn(b, true, 0.1), NOWHERE)!, dropAt(scene, ['r.0'], pointOn(b, true, 0.9), NOWHERE)!];
    expect([low.to, high.to]).toMatchObject(sign === 1 ? [{ parent: 'r', index: 1 }, { parent: 'r', index: 2 }] : [{ parent: 'r', index: 2 }, { parent: 'r', index: 1 }]);
    expect(low.line).toEqual({ x1: b.box.x - 4, x2: b.box.x - 4, y1: b.box.y, y2: b.box.y + b.box.h });
    expect(high.line).toMatchObject({ x1: b.box.x + b.box.w + 4, x2: b.box.x + b.box.w + 4 });
    expect(dropAt(scene, ['r.0'], pointOn(b, true, 0.5), NOWHERE)).toMatchObject({ into: 'r.1' });
  }
});

test('dropping around a topic', () => {
  const org = sceneOf(map, ORG);
  const [c, b2, last] = [nodeOf(org, 'c').box, nodeOf(org, 'b2').box, nodeOf(org, 'a11').box];
  expect(dropAt(org, ['r.0'], { x: c.x + c.w + 40, y: c.y + c.h / 2 }, NOWHERE)!.to).toMatchObject({ parent: 'r', index: 3 }); // past the end of the row
  expect(dropAt(org, ['r.0'], { x: c.x + c.w / 2, y: c.y + c.h + 20 }, NOWHERE)).toMatchObject({ into: 'r.2' }); // where its subtopics would be
  expect(dropAt(org, ['r.2'], { x: b2.x + b2.w + 10, y: b2.y + b2.h / 2 }, NOWHERE)!.to).toMatchObject({ parent: 'r.1', index: 2 });
  expect(dropAt(org, ['r.2'], { x: last.x + last.w / 2, y: last.y + last.h + 20 }, NOWHERE)).toMatchObject({ into: 'r.0.0.0' });

  const timeline = sceneOf(map, TIMELINE);
  const [a2, b1] = [nodeOf(timeline, 'a2').box, nodeOf(timeline, 'b1').box];
  expect(dropAt(timeline, ['r.2'], { x: a2.x + 5, y: a2.y + a2.h + 6 }, NOWHERE)!.to).toMatchObject({ parent: 'r.0', index: 2 });
  expect(dropAt(timeline, ['r.2'], { x: b1.x + 5, y: b1.y - 6 }, NOWHERE)!.to).toMatchObject({ parent: 'r.1', index: 0 });

  const fishbone = sceneOf(map, LEFT_HEAD);
  const first = nodeOf(fishbone, 'b1').box;
  expect(dropAt(fishbone, ['r.2'], { x: first.x + 5, y: first.y + first.h + 6 }, NOWHERE)!.to).toMatchObject({ parent: 'r.1', index: 0 });
  expect(dropAt(fishbone, ['r.2'], { x: first.x + 5, y: first.y - 6 }, NOWHERE)!.to).toMatchObject({ parent: 'r.1', index: 1 });

  const tree = sceneOf(map, TREE);
  const b = nodeOf(tree, 'b').box;
  expect(dropAt(tree, ['r.2'], { x: b.x + b.w + 20, y: b.y + b.h / 2 }, NOWHERE)!.to).toMatchObject({ parent: 'r.1' });
  expect(dropAt(tree, ['r.0'], { x: nodeOf(tree, 'c').box.x + 5, y: nodeOf(tree, 'c').box.y + 60 }, NOWHERE)!.to).toMatchObject({ parent: 'r', index: 3 });
});

/** With the key of each topic as its id, to know it again after it moved. */
const marked = (topic: Topic, key = 'r'): Topic => ({ ...topic, id: key, children: { attached: topic.children!.attached!.map((child, i) => marked(child, `${key}.${i}`)) } });

test('a topic lands where the line is shown, and nothing happens at its own place', async () => {
  let count = 0;
  await fc.assert(
    fc.property(tree, roots, fc.nat(), fc.nat(), fc.boolean(), (root, structureClass, one, other, isLow) => {
      const sheet = sheetOf(marked(root), structureClass);
      const scene = buildScene(sheet, measure);
      const movable = scene.nodes.filter(({ key }) => key !== 'r');
      if (movable.length < 2) return;
      const [dragged, target] = [movable[one % movable.length]!, movable[other % movable.length]!];
      if (isWithin(target.key, dragged.key)) return;
      const parent = scene.nodes.find(({ key }) => key === parentKey(target.key))!;
      const isAcross = ['row', 'axis', 'ribs'].includes(parent.box.flow);
      const drop = dropAt(scene, [dragged.key], pointOn(target, isAcross, isLow ? 0.1 : 0.9), NOWHERE)!;
      expect(drop.into).toBeUndefined();
      expect(drop.line).toBeDefined();
      count++;
      const moved = moveTopics(sheet, [dragged.key], drop.to);
      const siblings = topicAt(sheet, parent.key)!.children!.attached!;
      if (!moved) {
        // It was already there.
        expect(parentKey(dragged.key)).toBe(parent.key);
        expect(Math.abs(indexIn(dragged.key) - indexIn(target.key))).toBe(1);
        return;
      }
      expect(listOf(moved.selection[0]!)).toBe('attached');
      const after = moved.sheet;
      const list = topicAt(after, parentKey(moved.selection[0]!)!)!.children!.attached!;
      const [at, near] = [indexIn(moved.selection[0]!), list.findIndex(({ id }) => id === target.key)];
      expect([near >= 0, Math.abs(at - near)]).toEqual([true, 1]);
      expect(list.length).toBe(siblings.length + (parentKey(dragged.key) === parent.key ? 0 : 1));
      // The side it lands on is the side that was pointed at, except on maps that share topics out anew.
      if (structureClass === `${UI}map.clockwise` && parent.key === 'r') return;
      const { boxes } = layoutSheet(after, topic => ({ w: 60 + String(topic.title).length, h: 30 }));
      const [landed, beside] = [boxes.get(list[at]!)!, boxes.get(list[near]!)!];
      if (beside.side !== target.box.side) return; // a balanced map can put the whole branch on its other half, as a mirror image
      // So can a fishbone, when a rib is taken away and those behind it change sides.
      if (parent.box.flow === 'twigs' && boxes.get(topicAt(after, parentKey(moved.selection[0]!)!)!)!.isUp !== parent.box.isUp) return;
      const [place, reference] = isAcross ? [landed.joint && parent.box.flow === 'ribs' ? landed.joint.x : landed.x, parent.box.flow === 'ribs' ? beside.joint!.x : beside.x] : [landed.y, beside.y];
      expect(place < reference).toBe(isLow);
    }),
    { numRuns: Number(process.env.MAPS ?? 300) },
  );
  expect(count).toBeGreaterThan(50);
}, 30_000);

test('a branch shown alone keeps its layout, and lines of others are not in its picture', () => {
  const sheet = sheetOf(map, ORG);
  const alone = buildScene(sheet, measure, 'r.0');
  expect(nodeOf(alone, 'a1').box.y).toBeGreaterThan(nodeOf(alone, 'a').box.y + 30);
  expect(nodeOf(buildScene({ rootTopic: { ...map, structureClass: LEFT_HEAD } }, measure, 'r.0'), 'a1').box.flow).toBe('beside');
});
