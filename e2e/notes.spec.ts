import { expect, test, type Page } from '@playwright/test';
import { openMap, t, topic } from './helpers.ts';

const field = (page: Page) => page.getByRole('textbox', { name: 'Note' });
const lines = (page: Page) =>
  field(page).locator('> div').evaluateAll(all => all.map(line => `${(line as HTMLElement).dataset.sign ?? ''}${'>'.repeat(Number((line as HTMLElement).dataset.level))}${line.textContent}`));
const html = (page: Page) => field(page).evaluate(element => element.innerHTML);
const isSaved = (page: Page) => expect(page.locator('.save-state')).toHaveText('Saved');
async function openNote(page: Page, title: string) {
  await topic(page, title).click();
  await field(page).click();
}
async function paste(page: Page, contents: Record<string, string>) {
  await page.evaluate(data => {
    const clipboardData = new DataTransfer();
    for (const [type, text] of Object.entries(data)) clipboardData.setData(type, text);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, contents);
}

test('a note with lists and bold text is typed, saved and there again', async ({ page }) => {
  await openMap(page, t('root', t('a'), t('b')));
  await openNote(page, 'a');
  await page.keyboard.type('Plain ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('bold');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' end');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('deeper');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('after');
  const expected = ['Plain bold end', '•one', '•>deeper', '•two', 'after'];
  expect(await lines(page)).toEqual(expected);
  expect(await html(page)).toContain('Plain <strong>bold</strong> end');
  await topic(page, 'b').click();
  await isSaved(page);
  await page.reload();
  await topic(page, 'a').getByRole('button', { name: 'Open the note' }).click();
  await expect(field(page)).toBeFocused();
  expect(await lines(page)).toEqual(expected);
});

test('keys that move, select, delete and undo work as in any field', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await openNote(page, 'a');
  await page.keyboard.type('one two three');
  await page.keyboard.press('Control+Backspace');
  expect(await lines(page)).toEqual(['one two ']);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+i');
  expect(await html(page)).toContain('<em>on</em>e two');
  await page.keyboard.press('Delete');
  expect(await lines(page)).toEqual(['e two ']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await html(page)).toContain('>one two ');
  await page.keyboard.press('Control+Shift+z');
  expect(await html(page)).toContain('<em>on</em>');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('!');
  expect(await lines(page)).toEqual(['x!', 'y']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z'); // on the map, the whole visit is one step
  await expect(field(page)).toHaveText('');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('input methods can write in the field', async ({ page, context }) => {
  await openMap(page, t('root', t('a'), t('b')));
  await openNote(page, 'a');
  await page.keyboard.type('ab');
  await page.keyboard.press('ArrowLeft');
  const client = await context.newCDPSession(page);
  await client.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  await client.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  await client.send('Input.insertText', { text: '日本' });
  await page.keyboard.type('c');
  expect(await lines(page)).toEqual(['a日本cb']);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await client.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
  await client.send('Input.insertText', { text: 'é' });
  await topic(page, 'b').click();
  await topic(page, 'a').getByRole('button', { name: 'Open the note' }).click();
  expect(await lines(page)).toEqual(['é']);
});

test('nothing in a note or on the clipboard runs or loads anything', async ({ page }) => {
  const outside: string[] = [];
  const said: string[] = [];
  page.on('request', request => void (!request.url().startsWith('http://localhost') && !/^(blob|data):/.test(request.url()) && outside.push(request.url())));
  page.on('console', message => void said.push(message.text()));
  const evil =
    '<p>text<img src="https://example.com/a.png" onerror="document.title=\'ran\'"><script>document.title="ran"</script><style>body{display:none}</style>' +
    '<iframe src="https://example.com"></iframe><a href="javascript:document.title=\'ran\'" style="position:fixed;inset:0">click</a></p><svg onload="document.title=\'ran\'"></svg>';
  await openMap(page, t('root', { title: 'a', notes: { realHTML: { content: evil }, plain: { content: 'text' } } } as never, t('b')));
  await openNote(page, 'a');
  await expect(page.getByText(/This note has pictures or formatting/)).toBeVisible();
  expect(await lines(page)).toEqual(['textclick']);
  expect(await field(page).locator('img, script, style, iframe, svg, a, [style*=position]').count()).toBe(0);
  await openNote(page, 'b');
  await paste(page, { 'text/html': evil, 'text/plain': 'other' });
  expect(await lines(page)).toEqual(['textclick']);
  expect(await field(page).locator('img, script, style, iframe, svg, a, [style*=position]').count()).toBe(0);
  await page.waitForTimeout(200);
  expect(outside).toEqual([]);
  expect(said).toEqual([]);
  expect(await page.title()).not.toBe('ran');
});

test('copied text keeps its form in another note', async ({ page }) => {
  await openMap(page, t('root', t('a'), t('b')));
  await openNote(page, 'a');
  await paste(page, { 'text/html': '<ol><li>one <b>bold</b></li><li>two</li></ol>', 'text/plain': 'x' });
  expect(await lines(page)).toEqual(['1.one bold', '2.two']);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+x');
  expect(await field(page).textContent()).toBe('');
  await openNote(page, 'b');
  await page.keyboard.press('Control+v');
  expect(await lines(page)).toEqual(['1.one bold', '2.two']);
});

test('a note is not lost by going back, or by hiding the page', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  const map = page.url();
  await page.goto('/');
  await page.getByRole('button', { name: 'New map' }).waitFor();
  await page.evaluate(address => {
    history.pushState(null, '', address);
    dispatchEvent(new PopStateEvent('popstate'));
  }, map);
  await openNote(page, 'a');
  await page.keyboard.type('kept');
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('button', { name: 'New map' }).waitFor();
  await page.goto(map);
  await openNote(page, 'a');
  expect(await lines(page)).toEqual(['kept']);

  await page.keyboard.press('End');
  await page.keyboard.type(' too');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('.save-state')).not.toHaveText('Saved', { timeout: 800 }); // before the usual pause
  await isSaved(page);
});

test('letters typed at the very moment a pause ends stay in their place', async ({ page }) => {
  await openMap(page, t('root', t('a')));
  await openNote(page, 'a');
  await page.keyboard.type('hell');
  await page.evaluate(() => {
    const original = window.setTimeout;
    const patched = (work: () => void, ms?: number) =>
      original(() => {
        work();
        if (ms !== 1000) return;
        window.setTimeout = original;
        for (const data of 'XY') document.querySelector('.note-field')!.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true }));
      }, ms);
    window.setTimeout = patched as typeof window.setTimeout;
  });
  await page.keyboard.type('o');
  await expect.poll(async () => (await lines(page)).join()).toContain('Y');
  await page.keyboard.type('Z');
  expect(await lines(page)).toEqual(['helloXYZ']);
});
