export interface MarkerGroup {
  id: string;
  name: string;
  /** Whether a topic has at most one of these. */
  isSingle: boolean;
  markers: { id: string; name: string }[];
}

const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray', 'dark-blue', 'dark-green', 'dark-gray'];
const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey', 'dark-blue', 'dark-purple'];
const HALF_STAR_COLORS = ['red', 'yellow', 'green', 'blue', 'purple', 'gray'];

function group(id: string, name: string, isSingle: boolean, names: Record<string, string>): MarkerGroup {
  return { id, name, isSingle, markers: Object.entries(names).map(([marker, text]) => ({ id: marker, name: text })) };
}

/** 'flag-dark-blue' -> 'Dark blue flag' */
function colored(id: string, name: string, thing: string, colors: string[]): MarkerGroup {
  const named = colors.map(color => {
    const words = `${color.replace('grey', 'gray').replace('-', ' ')} ${thing}`;
    return [`${id}-${color}`, words[0]!.toUpperCase() + words.slice(1)];
  });
  return group(id, name, true, Object.fromEntries(named));
}

/** The markers XMind has, by the names it uses in files. */
export const MARKER_GROUPS: MarkerGroup[] = [
  group('priority', 'Priority', true, Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`priority-${n}`, `Priority ${n}`]))),
  group('task', 'Progress', true, {
    'task-start': 'Not started',
    'task-oct': '1/8 done',
    'task-quarter': '1/4 done',
    'task-3oct': '3/8 done',
    'task-half': 'Half done',
    'task-5oct': '5/8 done',
    'task-3quar': '3/4 done',
    'task-7oct': '7/8 done',
    'task-done': 'Done',
    'task-pause': 'Paused',
  }),
  colored('flag', 'Flags', 'flag', COLORS),
  colored('star', 'Stars', 'star', COLORS),
  colored('people', 'People', 'person', COLORS),
  colored('tag', 'Tags', 'tag', TAG_COLORS),
  colored('half-star', 'Half stars', 'half star', HALF_STAR_COLORS),
  group('smiley', 'Faces', true, {
    'smiley-smile': 'Smiling',
    'smiley-laugh': 'Laughing',
    'smiley-cry-laugh': 'Laughing with tears',
    'smiley-love': 'In love',
    'smiley-adore': 'Starstruck',
    'smiley-embarrass': 'Embarrassed',
    'smiley-think': 'Thinking',
    'smiley-boring': 'Bored',
    'smiley-surprise': 'Surprised',
    'smiley-sad': 'Sad',
    'smiley-upset': 'Upset',
    'smiley-cry': 'Crying',
    'smiley-angry': 'Angry',
    'smiley-devil': 'Devilish',
  }),
  group('arrow', 'Arrows', false, {
    'arrow-left': 'Arrow left',
    'arrow-right': 'Arrow right',
    'arrow-up': 'Arrow up',
    'arrow-down': 'Arrow down',
    'arrow-left-right': 'Arrow left and right',
    'arrow-up-down': 'Arrow up and down',
    'arrow-up-left': 'Arrow up left',
    'arrow-up-right': 'Arrow up right',
    'arrow-down-left': 'Arrow down left',
    'arrow-down-right': 'Arrow down right',
    'arrow-refresh': 'Refresh',
  }),
  group('symbol', 'Symbols', false, {
    'c_simbol-plus': 'Plus',
    'c_simbol-minus': 'Minus',
    'c_simbol-right': 'Right',
    'c_simbol-wrong': 'Wrong',
    'c_simbol-question': 'Question',
    'c_simbol-exclam': 'Exclamation',
    'c_simbol-info': 'Information',
    'c_simbol-pause': 'Pause',
    c_symbol_like: 'Like',
    c_symbol_dislike: 'Dislike',
    c_symbol_heart: 'Heart',
    c_symbol_broken_heart: 'Broken heart',
    c_symbol_trophy: 'Trophy',
    c_symbol_medals: 'Medal',
    c_symbol_money: 'Money',
    c_symbol_shopping_cart: 'Shopping cart',
    c_symbol_pie_chart: 'Pie chart',
    c_symbol_bar_chart: 'Bar chart',
    c_symbol_line_graph: 'Line chart',
    c_symbol_contact: 'Contact',
    c_symbol_telephone: 'Telephone',
    c_symbol_lock: 'Lock',
    c_symbol_pen: 'Pen',
    c_symbol_hourglass: 'Hourglass',
    c_symbol_thermometer: 'Thermometer',
    c_symbol_flight: 'Flight',
    c_symbol_exercise: 'Exercise',
    c_symbol_music: 'Music',
    c_symbol_drink: 'Drink',
    c_symbol_quote: 'Quote',
    c_symbol_apostrophe: 'Apostrophe',
    'symbol-plus': 'Plain plus',
    'symbol-minus': 'Plain minus',
    'symbol-divide': 'Divide',
    'symbol-equality': 'Equal',
    'symbol-not-equality': 'Not equal',
    'symbol-right': 'Plain right',
    'symbol-wrong': 'Plain wrong',
    'symbol-question': 'Plain question',
    'symbol-exclam': 'Plain exclamation',
    'symbol-info': 'Plain information',
    'symbol-attention': 'Attention',
    'symbol-no-entry': 'No entry',
    'symbol-pause': 'Plain pause',
    'symbol-idea': 'Idea',
    'symbol-lightning': 'Lightning',
    'symbol-pin': 'Pin',
    'symbol-image': 'Image',
    'symbol-code': 'Code',
    'symbol-comment': 'Comment',
    'symbol-notice': 'Notice',
    'symbol-share': 'Share',
    'symbol-rss': 'News feed',
    'symbol-run': 'Run',
    'symbol-entertainment': 'Entertainment',
    'symbol-diamond': 'Diamond',
    'symbol-unlock': 'Plain unlock',
    'symbol-about': 'About',
    'symbol-100': '100',
    'other-calendar': 'Calendar',
    'other-clock': 'Clock',
    'other-email': 'Email',
    'other-phone': 'Phone',
    'other-phone2': 'Mobile phone',
    'other-fax': 'Fax',
    'other-chat': 'Chat',
    'other-people': 'Group',
    'other-people2': 'Two people',
    'other-social': 'New contact',
    'other-businesscard': 'Business card',
    'other-note': 'Note',
    'other-lightbulb': 'Light bulb',
    'other-coffee-cup': 'Coffee',
    'other-bomb': 'Bomb',
    'other-lock': 'Locked',
    'other-unlock': 'Unlocked',
    'other-yes': 'Yes',
    'other-no': 'No',
    'other-question': 'Open question',
    'other-exclam': 'Important',
  }),
  group('week', 'Days', true, {
    'week-mon': 'Monday',
    'week-tue': 'Tuesday',
    'week-wed': 'Wednesday',
    'week-thu': 'Thursday',
    'week-fri': 'Friday',
    'week-sat': 'Saturday',
    'week-sun': 'Sunday',
  }),
  group('month', 'Months', true, {
    'month-jan': 'January',
    'month-feb': 'February',
    'month-mar': 'March',
    'month-apr': 'April',
    'month-may': 'May',
    'month-jun': 'June',
    'month-jul': 'July',
    'month-aug': 'August',
    'month-sep': 'September',
    'month-oct': 'October',
    'month-nov': 'November',
    'month-dec': 'December',
  }),
];

const KNOWN = new Map(MARKER_GROUPS.flatMap(({ id, isSingle, markers }) => markers.map(marker => [marker.id, { ...marker, group: id, isSingle }])));

/** Older versions of XMind wrote Wednesday this way. */
export const canonicalMarker = (id: string) => (id === 'week-web' ? 'week-wed' : id);

/** For unknown markers, the part of the name XMind itself goes by. */
export function markerGroup(id: string): string {
  return KNOWN.get(canonicalMarker(id))?.group ?? id.split('-')[0]!;
}

/** For people. Unknown markers go by the name in the file. */
export function markerName(id: string): string {
  return KNOWN.get(canonicalMarker(id))?.name ?? id;
}

/** Whether adding this marker takes the place of another one of its group. */
export function isSingleMarker(id: string): boolean {
  const own = markerGroup(id);
  return MARKER_GROUPS.find(({ id: known }) => known === own)?.isSingle ?? false;
}
