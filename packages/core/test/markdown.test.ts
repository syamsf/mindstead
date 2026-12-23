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

## Manual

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
