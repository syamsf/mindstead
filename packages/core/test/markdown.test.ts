import { expect, test } from 'vitest';
import { toMarkdown, type Sheet, type Topic } from '../src/index.ts';

const t = (title: string, more: Partial<Topic> = {}, ...attached: Topic[]): Topic => ({
  title,
  ...more,
  ...(attached.length > 0 && { children: { attached } }),
});
const task = (content: object): Partial<Topic> => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
const march15 = new Date(2027, 2, 15).getTime();
const sheet: Sheet = {
  rootTopic: {
    ...t(
      'Coffee #',
      { notes: { plain: { content: 'About us\n' } } },
      t('Costs', { branch: 'folded', notes: { plain: { content: 'First line\n- second\n\n> last\n' } } },
        t('Rent deposit', { ...task({ status: 'done' }), labels: ['hiring', 'a`b'], markers: [{ markerId: 'priority-1' }, { markerId: 'flag-red' }] }),
        t('Licences', { ...task({ status: 'todo' }), notes: { plain: { content: 'Ask in May' } } },
          t('Installation', task({ start: march15, due: march15, progress: 0.4 })),
        ),
      ),
      t('XMind [site]', { href: 'https://xmind.com/a b(1)' }),
      t('Manual', { href: 'xap:resources/manual.pdf' }),
      t('Trap', { href: 'javascript:alert(1)' }),
      t('Titles', {},
        t('# not a heading', {}, t('')),
        t('1. x'),
        t('- y'),
        t('a*b_c &amp; ~d~ `e`'),
        t('<b>'),
        t('one\ntwo'),
        t('see https://example.com/a_b_c for more'),
      ),
    ),
  },
};
sheet.rootTopic.children!.detached = [t('Later', {}, t('Second shop'))];

test('writes headings, lists, notes, links, labels, markers and tasks', () => {
  expect(toMarkdown(sheet, 'r')).toBe(`# Coffee \\#

> About us

## Costs

> First line\\
> \\- second
>
> \\> last

- [x] Rent deposit \`hiring\` \`\`a\`b\`\` (Priority 1, Red flag)
- [ ] Licences
  > Ask in May
  - Installation (Mar 15, 2027, 40%)

## [XMind \\[site\\]](https://xmind.com/a%20b%281%29)

## Manual *File: Manual.pdf*

## Trap

## Titles

- \\# not a heading
  - &nbsp;
- 1\\. x
- \\- y
- a\\*b\\_c \\&amp; \\~d\\~ \\\`e\\\`
- \\<b>
- one<br>two
- see <https://example.com/a_b_c> for more

## Later

- Second shop
`);
});

test('a branch is a document of its own', () => {
  expect(toMarkdown(sheet, 'r.0.1')).toBe('# Licences (to do)\n\n> Ask in May\n\n## Installation (Mar 15, 2027, 40%)\n');
  expect(toMarkdown(sheet, 'r.0.0')).toBe('# Rent deposit `hiring` ``a`b`` (Priority 1, Red flag) (done)\n');
  expect(toMarkdown(sheet, 'f0')).toBe('# Later\n\n## Second shop\n');
});

test('a heading of # signs alone is escaped once', () => {
  expect(toMarkdown({ rootTopic: { title: '##' } }, 'r')).toBe('# \\##\n');
});

/** With a summary of the first two topics, a boundary around some, and a callout. */
const grouped = (topic: Topic, parts: { summary?: [range: string, topic: Topic][]; boundaries?: object[]; callout?: Topic[] }): Topic => ({
  ...topic,
  boundaries: parts.boundaries ?? [],
  summaries: (parts.summary ?? []).map(([range], i) => ({ range, topicId: `s${i}` })),
  children: { ...topic.children, summary: (parts.summary ?? []).map(([, each], i) => ({ ...each, id: `s${i}` })), callout: parts.callout ?? [] },
});

test('writes summaries, groups and relationships', () => {
  const roast = grouped(t('Roast', {}, t('Weigh beans', { id: 'w' }), t('Write it down')), {
    summary: [['(0,1)', t('Two steps', {}, t('or three'))], ['(1,1)', t('Alone')]],
    boundaries: [{ id: 'box', range: '(0,1)', title: 'Every batch' }, { range: '(1,1)' }],
  });
  const rootTopic = t('Coffee', { id: 'c' }, roast, t('Blend', { id: 'b' }), t('Shop', { id: 's' }));
  const link = (end1Id: string, end2Id: string, title?: string, style?: object) => ({ end1Id, end2Id, title, style: { properties: style } });
  const sheet: Sheet = {
    rootTopic,
    relationships: [
      link('b', 's', 'sold here'),
      link('box', 'w'),
      link('b', 'gone'),
      link('b', 's', 'in two\nlines', { 'arrow-begin-class': 'org.xmind.arrowShape.triangle' }),
      link('s', 'b', '', { 'arrow-end-class': 'org.xmind.arrowShape.none' }),
    ],
  };
  expect(toMarkdown(sheet, 'r')).toBe(`# Coffee

## Roast

- Weigh beans
- Write it down
- *Summary of "Weigh beans" to "Write it down":* Two steps
  - or three
- *Summary of "Write it down":* Alone
- *Group "Every batch":* Weigh beans, Write it down
- *Group:* Write it down

## Blend

## Shop

## Relationships

- Blend → Shop: sold here
- Group "Every batch" → Weigh beans
- Blend ↔ Shop: in two lines
- Shop — Blend
`);
  expect(toMarkdown(sheet, 'r.0')).toContain('\n## Relationships\n\n- Group "Every batch" → Weigh beans\n');
  expect(toMarkdown(sheet, 'r.1')).toBe('# Blend\n');
});

test('what belongs to several main branches comes before them', () => {
  const rootTopic = grouped(t('Coffee', { notes: { plain: { content: 'About us' } } }, t('A'), t('B')), {
    summary: [['(0,1)', t('Both')]],
    boundaries: [{ range: '(0,1)', title: 'All' }, { range: 'master', title: 'Everything' }],
    callout: [t('Look')],
  });
  expect(toMarkdown({ rootTopic }, 'r')).toBe(`# Coffee

> About us
>
> Look

- *Summary of "A" to "B":* Both
- *Group "All":* A, B
- *Group "Everything":* Coffee

## A

## B
`);
});

test('callouts are quoted like notes, with all they have', () => {
  const call = { ...t('Ask\n# first', { labels: ['x'], notes: { plain: { content: 'Why' } } }, t('One'), t('Two')) };
  const rootTopic = t('Coffee', {}, t('A', {}, grouped(t('B', { notes: { plain: { content: 'Note' } } }, t('C')), { callout: [call, t('Second')] })));
  expect(toMarkdown({ rootTopic }, 'r')).toBe(`# Coffee

## A

- B
  > Note
  >
  > Ask<br># first \`x\`
  > > Why
  > - One
  > - Two
  >
  > Second
  - C
`);
});

test('writes equations, images and attached files', () => {
  const equation = (latex: string): Partial<Topic> => ({ extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content: latex } }] });
  const image = { image: { src: 'xap:resources/a.png' } };
  const drawn = { image: { src: 'xap:resources/a.svg', isMathJaxImage: true } };
  const rootTopic = t('Coffee', {}, t('A', {},
    t('Energy', { ...equation('E = mc^2'), ...drawn }),
    t('', equation('a_1\n  * b')),
    t('Photo', image),
    t('', image),
    t('list.txt', { href: 'xap:resources/1.txt' }),
    t('My *list*', { href: 'xap:resources/1.txt', labels: ['x'] }),
  ));
  expect(toMarkdown({ rootTopic }, 'r.0')).toBe(`# A

## Energy $$E = mc^2$$

## $$a_1 * b$$

## Photo *Image*

## *Image*

## list.txt *File: list.txt*

## My \\*list\\* *File: My \\*list\\*.txt* \`x\`
`);
});

test('titles are escaped wherever they are named', () => {
  const nasty = t('a*b_c\n[x] <i>', { id: 'n' });
  const topic = grouped(t('A', {}, nasty, t('')), { summary: [['(0,1)', t('- s*')]], boundaries: [{ range: '(0,1)', title: 'g*\n_h_' }] });
  const text = toMarkdown({ rootTopic: t('Root', {}, topic, t('1. one', { id: 'o' })), relationships: [{ end1Id: 'o', end2Id: 'n', title: '*t*' }] }, 'r');
  const name = 'a\\*b\\_c \\[x\\] \\<i>';
  expect(text).toContain(`- *Summary of "${name}" to "Untitled":* \\- s\\*\n`);
  expect(text).toContain(`- *Group "g\\* \\_h\\_":* ${name}, Untitled\n`);
  expect(text).toContain(`- 1\\. one → ${name}: \\*t\\*\n`);
});
