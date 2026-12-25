/**
 * Saves each sample through our own code, once as it is and once after a series of edits,
 * then asks XMind's official CLI whether the copies are valid. The CLI rejects some genuine
 * older files, so the rule is: no new errors, and after edits no new kinds of error.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addBoundary,
  addChild,
  addFloating,
  addParent,
  addSheet,
  addSibling,
  addSummary,
  applyChanges,
  copyTopics,
  createWorkbook,
  deleteTopics,
  duplicateSheet,
  moveTopics,
  newWorkbook,
  openXmind,
  pieceWorkbook,
  pasteTopics,
  relate,
  renameSheet,
  saveXmind,
  setBackground,
  setBracketStyle,
  setFolded,
  setLayout,
  setPartStyle,
  setPartTitle,
  setTheme,
  setTitle,
  startHistory,
  THEMES,
  topicAt,
  withEdit,
  type Edit,
  type LayoutName,
  type NewTopic,
  type Moment,
  type Sheet,
  type Topic,
  type Workbook,
} from '../packages/core/src/index.ts';

const SAMPLES = ['xmind-2026', 'xmind-zen'];

function errorsIn(path: string): string[] {
  const { stdout, stderr } = spawnSync('xmind', ['validate', path], { encoding: 'utf8', timeout: 30_000 });
  const lines = stdout.split('\n').filter(line => /^\s+✗/.test(line)); // the total has a mark too, but no indent
  const count = /(\d+) errors?/.exec(stdout)?.[1];
  if (count === undefined || Number(count) !== lines.length) {
    throw new Error(`Cannot read what xmind validate says about ${path}:\n${stdout}${stderr}`);
  }
  return lines;
}

/** The same error in another place is the same kind. */
const kindOf = (error: string) => error.replace(/\[\d+\]/g, '[]');

/** A bit of everything the editor can do. Throws if an edit unexpectedly does nothing. */
function edited(workbook: Workbook): Workbook {
  let moment: Moment = startHistory(workbook).present;
  const need = <T>(result: T | null, name: string): T => {
    if (result === null) throw new Error(`The edit "${name}" did nothing`);
    return result;
  };
  const edit = (name: string, change: (sheet: Sheet) => Edit | null) => {
    moment = withEdit(moment, need(change(moment.workbook.sheets[moment.sheetIndex]!), name));
  };
  const sheet = () => moment.workbook.sheets[moment.sheetIndex]!;

  edit('rename', s => setTitle(s, 'r.0', 'Renamed\nin two lines'));
  edit('add a subtopic', s => addChild(s, 'r.0'));
  edit('add a topic', s => addSibling(s, 'r.0', 'after'));
  edit('add a parent', s => addParent(s, 'r.0.0'));
  const summarized = summarizedKey(sheet().rootTopic, 'r');
  if (summarized) edit('delete inside a summary', s => deleteTopics(s, [summarized]));
  edit('move', s => moveTopics(s, ['r.0.1'], { parent: 'r.2', index: 0, joins: 'previous' }));
  edit('float', s => moveTopics(s, ['r.1'], { floating: { 'r.1': { x: 300, y: 500 } } }));
  edit('add a floating topic', s => addFloating(s, { x: -300, y: 500 }));
  edit('add a boundary', s => addBoundary(s, ['r.0', 'r.1']));
  const [box] = moment.selection as [string];
  edit('name the boundary', s => setPartTitle(s, box, 'Both'));
  edit('color the boundary', s => setPartStyle(s, box, { color: '#ff0000', width: 2, dash: 'dot', fill: '#00ff00' }));
  edit('add a boundary around everything', s => addBoundary(s, ['r', 'f0']));
  edit('add a summary', s => addSummary(s, ['r.0', 'r.1']));
  const [sum] = moment.selection as [string];
  edit('color the bracket', s => setBracketStyle(s, sum, { color: '#ff0000', width: 3 }));
  edit('add to the summary', s => addChild(s, sum));
  edit('add a relationship', s => relate(s, 'r.0', 'f0'));
  const [line] = moment.selection as [string];
  edit('name the relationship', s => setPartTitle(s, line, 'in two\nlines'));
  edit('color the relationship', s => setPartStyle(s, line, { color: '#ff0000', width: 3, dash: 'solid' }));
  edit('collapse', s => setFolded(s, ['r.0'], true));
  const clip = copyTopics(moment.workbook, moment.sheetIndex, ['r']);
  const pasted = need(pasteTopics(moment.workbook, moment.sheetIndex, 'f0', clip), 'paste');
  moment = { ...moment, workbook: pasted.workbook, selection: pasted.selection };
  moment = need(duplicateSheet(moment, 0), 'duplicate a sheet');
  moment = need(renameSheet(moment, 1, 'Second'), 'rename a sheet');
  moment = addSheet(moment);
  edit('add to the new sheet', s => addChild(s, 'r'));
  return moment.workbook;
}

/** With a boundary, a summary and relationships in the branch at r.1, and one that leads out of it. */
function grouped(workbook: Workbook): Workbook {
  let sheet = workbook.sheets[0]!;
  const steps: ((sheet: Sheet) => Edit | null)[] = [
    s => addChild(s, 'r.1'),
    s => addBoundary(s, ['r.1.0']),
    s => addSummary(s, ['r.1.0']),
    s => relate(s, 'r.1', 'r.1.0'),
    s => relate(s, 'r.1', 'r.0'),
  ];
  for (const [i, step] of steps.entries()) {
    const edit = step(sheet);
    if (!edit) throw new Error(`Step ${i} for the branch did nothing`);
    ({ sheet } = edit);
  }
  return { ...workbook, sheets: [sheet, ...workbook.sheets.slice(1)] };
}

const LAYOUTS: LayoutName[] = ['balanced', 'logicRight', 'logicLeft', 'org', 'tree', 'timeline', 'fishbone'];

/** The first sheet in every layout, each with a branch in another one and a background of its own. */
function arranged(workbook: Workbook): Workbook {
  const sheets = LAYOUTS.map((layout, i) => {
    let [sheet] = duplicateSheet(startHistory(workbook).present, 0)!.workbook.sheets.slice(1);
    for (const change of [(s: Sheet) => setLayout(s, ['r'], layout), (s: Sheet) => setLayout(s, ['r.0'], LAYOUTS.at(i - 2)!), (s: Sheet) => setBackground(s, '#1d2329')]) {
      sheet = change(sheet!)?.sheet ?? sheet;
    }
    return { ...sheet!, title: layout };
  });
  return { ...workbook, sheets };
}

/** The first sheet in every theme. */
function themed(workbook: Workbook): Workbook {
  const sheets = THEMES.map(({ id, name }) => ({ ...setTheme(duplicateSheet(startHistory(workbook).present, 0)!.workbook.sheets[1]!, id)!.sheet, title: name }));
  return { ...workbook, sheets };
}

/** What an agent can put into topics. */
const BY_AGENT: NewTopic[] = [
  { level: 1, title: 'Design', labels: ['urgent'], markers: ['priority-1', 'flag-red'], color: '#2F6FED', folded: true, ref: 'design' },
  { level: 2, title: 'Review\nin two lines', note: 'Ask two people.\n\nFrom outside.', task: { start: '2027-03-01', due: '2027-03-05', progress: 40 }, link: 'https://example.com' },
  { level: 3, title: 'Sketches', task: { done: true }, link: 'design' },
  { level: 1, title: 'Build', task: { due: '2027-03-09' } },
];

/** After a list with every kind of change. */
function changedByAgent(workbook: Workbook): Workbook {
  return applyChanges(workbook, 0, [
    { do: 'add', under: 'r.0', topics: BY_AGENT },
    { do: 'set', topics: ['r.1'], title: 'Set', note: 'A note', labels: ['a', 'b'], markers: ['star-blue'], task: { progress: 10 }, link: 'design', color: '#00AA55' },
    { do: 'move', topics: ['r.1.0'], under: 'design' },
    { do: 'delete', topics: ['r.0.0'] },
    { do: 'arrange', layout: 'org', theme: 'slate' },
    { do: 'arrange', topic: 'r.0', layout: 'timeline' },
  ]).workbook;
}

/** The first topic that a summary covers. */
function summarizedKey(topic: Topic, key: string): string | null {
  const range = /^\((\d+),\d+\)$/.exec(String((topic.summaries as { range?: string }[] | undefined)?.[0]?.range));
  if (range) return `${key}.${range[1]}`;
  for (const i of (topic.children?.attached ?? []).keys()) {
    const found = summarizedKey(topicAt({ rootTopic: topic }, `r.${i}`)!, `${key}.${i}`);
    if (found) return found;
  }
  return null;
}

if (spawnSync('xmind', ['--version']).error) {
  console.log('Skipped: the xmind command is not installed.');
  process.exit(0);
}

const folder = mkdtempSync(join(tmpdir(), 'mindmap-validate-'));
let failed = false;
function report(isOk: boolean, text: string) {
  failed ||= !isOk;
  console.log(`${isOk ? 'ok  ' : 'FAIL'} ${text}`);
}
for (const name of SAMPLES) {
  const original = join(import.meta.dirname, '../packages/core/test/fixtures', `${name}.xmind`);
  const workbook = openXmind(new Uint8Array(readFileSync(original)));
  const save = (suffix: string, contents: Workbook) => {
    const path = join(folder, `${name}-${suffix}.xmind`);
    writeFileSync(path, saveXmind(contents));
    return errorsIn(path);
  };
  const before = errorsIn(original);
  const copied = save('copy', workbook);
  report(copied.length <= before.length, `${name}, saved: ${before.length} errors before, ${copied.length} after`);

  const known = new Set(before.map(kindOf));
  const fresh = save('edited', edited(workbook)).filter(error => !known.has(kindOf(error)));
  report(fresh.length === 0, `${name}, edited: ${fresh.length} new kinds of error`);
  for (const error of fresh) console.log(error);

  for (const [what, sheets] of Object.entries({ layout: arranged(workbook), theme: themed(workbook) })) {
    const errors = save(`${what}s`, sheets).filter(error => !known.has(kindOf(error)));
    report(errors.length === 0, `${name}, in every ${what}: ${errors.length} new kinds of error`);
    for (const error of errors) console.log(error);
  }

  const agents = save('agent', changedByAgent(workbook)).filter(error => !known.has(kindOf(error)));
  report(agents.length === 0, `${name}, changed by an agent: ${agents.length} new kinds of error`);
  for (const error of agents) console.log(error);

  const groups = Object.entries({ branch: workbook, 'branch with groups': grouped(workbook) });
  for (const [what, from] of groups) {
    const branch = pieceWorkbook(from, { name: '', sheetIndex: 0, root: 'r.1', crop: null });
    const own = save(what.replaceAll(' ', '-'), branch).filter(error => !known.has(kindOf(error)));
    report(own.length === 0, `${name}, one ${what}: ${own.length} new kinds of error`);
    for (const error of own) console.log(error);
  }
}
for (const [what, workbook] of Object.entries({ 'new map': newWorkbook('New map'), 'map by an agent': createWorkbook({ title: 'New map', topics: BY_AGENT, layout: 'fishbone', theme: 'slate' }) })) {
  const made = join(folder, `${what.replaceAll(' ', '-')}.xmind`);
  writeFileSync(made, saveXmind(workbook));
  const errors = errorsIn(made);
  report(errors.length === 0, `${what}: ${errors.length} errors`);
  for (const error of errors) console.log(error);
}

console.log(`The files are in ${folder}`);
process.exit(failed ? 1 : 0);
