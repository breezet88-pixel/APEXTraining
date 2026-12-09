// Turns a spoken (or typed) description of a class into a draft workout, plus questions about
// anything it could not work out. Runs entirely in the browser: no account, no cost.
//
//   draftWorkout(text, { library, clubs, types, today }) ->
//     { draft: { title, date, club, time, category, level, duration_min, description, exercises, timer },
//       questions: [{ key, text, index?, options? }] }
//
// It understands plain coaching language, e.g.
//   "Today at Virgin Active Sandton, 6am class. 4 rounds, 40 seconds on 20 off: kettlebell swings,
//    goblet squats, mountain climbers. Then 3 sets of 10 push-ups, rest 60 seconds."
// and the coach's own notes, one exercise per line ("- 10 burpees", "2. 12 goblet squats", "Timer: 40/20 x 4").
// `types` are the coach's class types (Grid, Hyrox…): saying one sets the class type.
// `timer` is null, or the class timer it heard ("40 on 20 off", "Tabata", "20 minute AMRAP", "EMOM for 12 minutes").

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const CATEGORIES = { hiit: 'HIIT', tabata: 'HIIT', emom: 'HIIT', amrap: 'HIIT', circuit: 'Circuit', strength: 'Strength', conditioning: 'Conditioning', mobility: 'Mobility', cardio: 'Cardio', core: 'Core', 'full body': 'Full body' };
const LEVELS = ['beginner', 'intermediate', 'advanced'];
// words that carry no meaning when matching exercise names
const STOP = new Set(['a', 'an', 'the', 'and', 'of', 'to', 'with', 'for', 'on', 'off', 'do', 'did', 'we', 'you', 'then', 'next', 'some', 'my', 'our', 'into', 'in', 'at', 'each', 'per', 'leg', 'arm', 'round', 'set', 'rep', 'time', 'second', 'sec', 'minute', 'min', 'rest', 'go', 'class', 'workout', 'session', 'it', 'is', 'was', 'were', 'be', 'up', 'down', 'finisher', 'warm', 'cool', 'after', 'that', 'this', 'followed', 'by', 'again', 'also', 'plus', 'just', 'all', 'more', 'lot', 'everyone', 'them', 'they',
  'hiit', 'tabata', 'emom', 'amrap', 'circuit', 'strength', 'conditioning', 'mobility', 'cardio', 'full', 'body', 'beginner', 'intermediate', 'advanced',
  'today', 'yesterday', 'morning', 'afternoon', 'evening', 'tonight', 'club', 'gym', 'studio', 'people', 'member', 'music', 'playlist', 'good', 'great',
  'hard', 'easy', 'tough', 'fun', 'quick', 'main', 'part', 'block', 'stretch', 'stretching', 'start', 'started', 'finish', 'finished', 'with', 'using']);
const SYNONYMS = [[/\bkb\b/g, 'kettlebell'], [/\bdb\b/g, 'dumbbell'], [/\bbb\b/g, 'barbell'], [/\brdls?\b/g, 'romanian deadlift'],
  [/\bpush[\s-]?ups?\b/g, 'pushup'], [/'s\b/g, ''], [/\bski[\s-]?erg\b/g, 'skierg'], [/\bskill[\s-]?mill\b/g, 'skillmill'], [/\bsit[\s-]?ups?\b/g, 'sit up'],
  [/\bbird[\s-]?dogs?\b/g, 'bird dog'], [/\bdead[\s-]?bugs?\b/g, 'dead bug'], [/\bin[\s-]?chworms?\b/g, 'inchworm'],
  [/\bclean\s*(?:(?:and|&|n)\s*)?(press|jerk)(?:es)?\b/g, 'clean$1'], [/\bskater\s*jumps?\b|\bskaters\b/g, 'skater bound'],
  // 'row 500 metres' and 'the rower' are the rowing machine; 'rows' on their own are a weights row
  [/\brow(?=\s+\d+\s*(?:m|metres?|meters?|km|k|cals?|calories)\b)/g, 'rowing'], [/\browers?\b/g, 'rowing'], [/\bski\b(?![\s-]?erg)/g, 'skierg'],
  [/\b(?:kettlebell\s+)?around[\s-]the[\s-]worlds?\b/g, 'halo'], [/\bhalos\b/g, 'halo'], // "around the world" is the coach's word for a halo
  // other names for exercises in the library (the same ones the library search knows)
  [/\b(?:shoulder|military)\s+press(?:es)?\b|\bohp\b/g, 'overhead press'], [/\bpress[\s-]?ups?\b/g, 'pushup'], [/\bstar[\s-]?jumps?\b/g, 'jumping jack'],
  [/\bjump(?:ing)?\s+lunges?\b|\blunge\s+jumps?\b/g, 'split jump'], [/\bfarmer'?s?\s+(?:walks?|carry|carries)\b/g, 'farmer carry'],
  // programme-sheet shorthand: "7es" is 7 each side, "S/A" single arm, "DB/KB" either bell
  [/\b(\d+)\s*es\b/g, '$1 each side'], [/\bs\s*\/\s*a\b/g, 'single arm'], [/\b(?:dumbbell|kettlebell)\s*(?:\/|or)\s*(?:dumbbell|kettlebell)\b/g, 'dumbbell']];

const pad2 = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
const fromIso = (s) => new Date(`${s}T00:00:00Z`);
const titleCase = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

// "twenty five" -> "25", "a minute" -> "1 minute", "half a minute" -> "30 seconds"
export function wordsToNumbers(s) {
  let t = ` ${s} `.replace(/half a minute/g, '30 seconds').replace(/\ba (minute|min)\b/g, '1 $1');
  t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g,
    (_, a, b) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]));
  t = t.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/g,
    (w) => String(NUMBER_WORDS[w]));
  return t.trim();
}

function normalise(s) {
  let t = wordsToNumbers(String(s).toLowerCase());
  for (const [re, to] of SYNONYMS) t = t.replace(re, to);
  return t;
}

function singular(w) {
  if (w.length <= 3) return w;
  if (/(ss|ches|shes|xes|sses)$/.test(w) && w.endsWith('es')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

const tokens = (s) => normalise(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(singular).filter((w) => !STOP.has(w) && !/^\d+$/.test(w));

// ---------------------------------------------------------------- exercise matching
function buildMatcher(library) {
  const entries = (library?.exercises || []).map((x) => {
    // ignore qualifiers such as " - experienced users" or "without a push-up" when matching
    const core = x.name.replace(/\s+-\s+.*$/, '').replace(/\bwithout\b.*$/i, '');
    return { x, toks: [...new Set(tokens(core))] };
  });
  const df = new Map();
  for (const e of entries) for (const t of e.toks) df.set(t, (df.get(t) || 0) + 1);
  const w = (t) => 1 / (df.get(t) || 1);
  return function match(words) {
    const c = [...new Set(words)];
    if (!c.length) return { best: null, options: [] };
    const scored = entries.map((e) => {
      const hit = e.toks.filter((t) => c.includes(t));
      if (!hit.length) return { e, score: 0 };
      const sumHit = hit.reduce((a, t) => a + w(t), 0);
      const entryCov = hit.length / e.toks.length;
      const known = c.filter((t) => df.has(t));
      const clauseCov = known.length ? sumHit / known.reduce((a, t) => a + w(t), 0) : 0;
      // distinctive: a rare word was said, or the words said together fit only one exercise ("front squat")
      const family = entries.filter((o) => hit.every((t) => o.toks.includes(t)));
      const distinctive = hit.some((t) => (df.get(t) || 0) <= 3) || family.length === 1
        || entryCov === 1 // every word of the exercise's name was said
        // the plainest of a family the words fit ("side plank dips" -> Side plank hip dip, not the one "with reach")
        || (family.length > 1 && family.every((o) => o === e || o.toks.length > e.toks.length));
      return { e, score: 0.5 * entryCov + 0.5 * clauseCov, distinctive, all: clauseCov > 0.999, entryCov };
    }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
    const [first, second] = scored;
    const options = scored.slice(0, 6).filter((s) => s.score >= 0.3).map((s) => ({ id: s.e.x.id, name: s.e.x.name }));
    // clear winner, or the only exercise that covers every word said ("hang cleans" -> the hang clean, not "Clean")
    if (first && first.distinctive && first.score >= 0.5 && (!second || first.score - second.score >= 0.1 || (first.all && !second.all)
      // both cover every word said: the one with fewer extra words ("side plank dips" -> not the one "with reach")
      || (first.all && second.all && first.entryCov - second.entryCov >= 0.15))) return { best: first.e.x, options };
    return { best: null, options };
  };
}

// ---------------------------------------------------------------- whole-class details
function findDate(t, today) {
  const base = fromIso(today);
  const shift = (days) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + days); return isoDay(d); };
  let m;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) return { value: `${m[1]}-${m[2]}-${m[3]}`, text: m[0] };
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) return { value: `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`, text: m[0] }; // day/month/year
  const mon = MONTHS.join('|');
  const withYear = (day, month, year) => {
    let y = year ? Number(year) : base.getUTCFullYear();
    let v = `${y}-${pad2(MONTHS.indexOf(month) + 1)}-${pad2(day)}`;
    if (!year && v > today) v = `${y - 1}${v.slice(4)}`; // a date later this year means last year
    return v;
  };
  if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${mon})(?:\\s+(\\d{4}))?\\b`)))) return { value: withYear(m[1], m[2], m[3]), text: m[0] };
  if ((m = t.match(new RegExp(`\\b(${mon})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b(?!\\s*(?:x|by|sets?|reps?|times|each|seconds?|secs?|minutes?|mins?|rounds?|metres?|meters?)\\b)`)))) return { value: withYear(m[2], m[1], m[3]), text: m[0] };
  if ((m = t.match(/\b(today|this morning|this afternoon|this evening|tonight)\b/))) return { value: today, text: m[0] };
  if ((m = t.match(/\byesterday\b/))) return { value: shift(-1), text: m[0] };
  if ((m = t.match(new RegExp(`\\b(?:(?:on|last)\\s+)?(${DAYS.join('|')})\\b`)))) { // "on Wednesday", or just "Wednesday" in notes
    const back = (base.getUTCDay() - DAYS.indexOf(m[1]) + 7) % 7;
    return { value: shift(-back), text: m[0] };
  }
  return null;
}

function findTime(t) {
  let m;
  if ((m = t.match(/\b(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?=\W|$)/))) {
    let h = Number(m[1]) % 12; if (/p/.test(m[3])) h += 12;
    if (Number(m[1]) <= 12 && (!m[2] || Number(m[2]) < 60)) return { value: `${pad2(h)}:${pad2(m[2] || 0)}`, text: m[0] };
  }
  if ((m = t.match(/\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:o'?clock\s*)?in the (morning|afternoon|evening)\b/))) {
    let h = Number(m[1]) % 12; if (m[3] !== 'morning') h += 12;
    return { value: `${pad2(h)}:${pad2(m[2] || 0)}`, text: m[0] };
  }
  if ((m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/))) return { value: `${pad2(m[1])}:${m[2]}`, text: m[0] };
  return null;
}

// "Rosebank" is enough for "Virgin Active Rosebank" when every club starts with "Virgin Active".
function clubAliases(clubs) {
  const words = clubs.map((c) => c.toLowerCase().split(/\s+/));
  const shared = clubs.length > 1 ? words[0].filter((w) => words.every((ws) => ws.includes(w))) : [];
  const out = [];
  clubs.forEach((c, i) => {
    out.push([c.toLowerCase(), c]);
    const own = words[i].filter((w) => !shared.includes(w));
    if (own.length && own.length < words[i].length) {
      out.push([own.join(' '), c]);
      if (own.length > 1 && !words.some((ws, j) => j !== i && ws.includes(own[0]))) out.push([own[0], c]);
    }
  });
  return out.filter(([a]) => a.length >= 3).sort((a, b) => b[0].length - a[0].length);
}

function findClub(raw, t, clubs) {
  for (const [alias, c] of clubAliases((clubs || []).filter(Boolean))) {
    const m = t.match(new RegExp(`(?:\\b(?:at|in)\\s+(?:the\\s+)?)?\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));
    if (m) return { value: c, text: m[0] };
  }
  const m = t.match(/\b(?:at|in)\s+(?:the\s+)?([a-z][a-z'&\s-]{2,40}?)\s*(?=,|\.|;|\bat\s+\d|\bon\s|\btoday\b|\byesterday\b|\bthis\s|\btonight\b|\bfor\s|\bwith\s|\bclass\b|\bwe\s|\b\d|$)/);
  if (!m) return null;
  const name = m[1].trim().replace(/\s+(at|on|in|for|with|and)$/, '').trim();
  if (!name || /^(the )?(morning|afternoon|evening|end|start|gym|class|beginning|middle)$/.test(name) || name.split(' ').length > 5) return null;
  // "rest in between each exercise", "in a circle", "in pairs": how the class ran, not where
  if (/^(between|each|every|a row|a circle|a line|total|order|pairs?|partners?|teams?|groups?|turns?|sync|place)\b/.test(name)
    || /\b(exercis\w*|rounds?|sets?|reps?|rest|seconds?|secs?|minutes?|mins?|stations?|intervals?)\b/.test(name)) return null;
  // keep the speaker's own capitals if the text had them
  const i = raw.toLowerCase().indexOf(name);
  const original = i >= 0 ? raw.slice(i, i + name.length) : name;
  return { value: original === name ? titleCase(name) : original, text: m[0] };
}

// words that describe how the class ran, never an exercise's name
const FORMAT = /\b(exercis\w*|rounds?|between|after|intervals?|stations?|worked|working|total|pairs?|partners?|teams?|groups?)\b/;

// ---------------------------------------------------------------- one exercise clause
const UNIT = '(seconds?|secs?|minutes?|mins?|metres?|meters?|m|calories|cals?|kilometres?|km)';
function amounts(clause) {
  const out = {};
  let t = clause;
  const take = (re, fn) => { const m = t.match(re); if (m) { fn(m); t = t.replace(m[0], ' '); } };
  take(new RegExp(`\\brest(?:ing)?\\s+(?:for\\s+)?(\\d+)\\s*${UNIT}`), (m) => { out.rest_sec = /^m(in)?/.test(m[2]) && !/^m$/.test(m[2]) ? Number(m[1]) * 60 : Number(m[1]); });
  take(new RegExp(`\\b(\\d+)\\s*${UNIT}\\s+(?:of\\s+)?rest\\b`), (m) => { out.rest_sec = /^min/.test(m[2]) ? Number(m[1]) * 60 : Number(m[1]); });
  take(/\b(\d+)\s*(?:sets?|rounds?)\s+(?:of\s+)?(\d+)\b/, (m) => { out.sets = m[1]; out.reps = m[2]; });
  take(/\b(\d+)\s*(?:x|by)\s*(\d+)\b/, (m) => { out.sets = m[1]; out.reps = m[2]; });
  take(/\b(\d+)\s*(?:reps?\s*)?(?:each|per|a)\s*(side|leg|arm)\b/, (m) => { out.reps = `${m[1]} each ${m[2]}`; });
  take(/\b(\d+)\s*(?:sets?|rounds?)\b/, (m) => { out.sets = m[1]; });
  take(new RegExp(`\\b(\\d+)\\s*${UNIT}\\b`), (m) => {
    const u = m[2];
    out.reps = /^s/.test(u) ? `${m[1]} sec` : /^min/.test(u) ? `${m[1]} min` : /^(cal)/.test(u) ? `${m[1]} cal` : /^k/.test(u) ? `${m[1]} km` : `${m[1]} m`;
  });
  take(/\b(\d+)\s*(?:reps?|repetitions|times)\b/, (m) => { out.reps = m[1]; });
  take(/^\s*(\d+)\s+(?=[a-z])/, (m) => { out.reps = m[1]; });
  take(/\b(\d+)\s*$/, (m) => { if (!out.reps) out.reps = m[1]; });
  // "10 renegade rows each side": the side applies to the reps wherever it was said
  take(/\b(?:each|per)\s+(side|leg|arm)\b/, (m) => { if (/^\d+$/.test(out.reps || '')) out.reps += ` each ${m[1]}`; });
  return { out, rest: t };
}

// ---------------------------------------------------------------- programme sheets in blocks
// "A) Every 2.30 x 4", "B) E2mom x 4", "C) 40:20 x 6", "Warm up: mobility x 5 mins": each becomes a timer block.
// Returns { sec, rounds, rest_sec, turns } or null when the text gives no timing.
export function blockTiming(s) {
  let m; let sec = 0; let rest = 0; let turns = false; let rounds = 0; let left = s;
  const take = (re) => { const x = left.match(re); if (x) left = left.replace(x[0], ' '); return x; };
  if ((m = take(/\bevery\s+(\d{1,2})(?:[.:](\d{1,2}))?\s*(seconds?|secs?|s|minutes?|mins?|m)?\b/))) {
    const unitSec = /^s/.test(m[3] || '');
    sec = unitSec ? Number(m[1]) : Number(m[1]) * 60 + (m[2] ? (m[2].length === 1 ? Number(m[2]) * 6 : Number(m[2])) : 0);
  } else if ((m = take(/\be\s?(\d{0,2})\s?mom\b|\bevery minute on the minute\b/))) sec = (Number(m[1]) || 1) * 60;
  else if ((m = take(/\b(\d{1,3})\s*(?:seconds?|secs?|s)?\s*on\s*,?\s*(\d{1,3})\s*(?:seconds?|secs?|s)?\s*(?:off|rest)\b|\b(\d{1,3})\s*[:/]\s*(\d{1,3})\b/))) {
    sec = Number(m[1] || m[3]); rest = Number(m[2] || m[4]); turns = true;
    if (sec < 5 || sec > 300 || rest > 300) return null;
  } else if (/\btabata\b/.test(left)) { sec = 20; rest = 10; rounds = 8; turns = true; take(/\btabata\b/); }
  else if ((m = take(/\b(\d{1,3})\s*(?:minutes?|mins?)\s+amrap\b|\bamrap\s+(?:of\s+|for\s+)?(\d{1,3})\s*(?:minutes?|mins?)?\b/))) { sec = Number(m[1] || m[2]) * 60; rounds = 1; }
  else if ((m = take(/\b(\d{1,3})\s*(minutes?|mins?|seconds?|secs?)\b/))) { sec = Number(m[1]) * (/^m/.test(m[2]) ? 60 : 1); rounds = 1; }
  if (!sec) return null;
  if (!rounds && (m = left.match(/(?:\bx|×)\s*(\d{1,3})\b|\b(\d{1,3})\s*(?:sets|rounds)\b/))) rounds = Number(m[1] || m[2]);
  return { sec, rounds: rounds || 1, rest_sec: rest, turns };
}

// Finds the blocks in the (normalised) text and swaps each heading line for a marker: §b0§, §b1§...
// Lines that only explain ("*Regress to…", "Option: …", "RPE 6-8/10") become notes (§n0§…) for the exercise above them.
function findBlocks(t, raw) {
  const lines = t.split('\n');
  const rawLines = raw.split('\n');
  const orig = (i) => (rawLines.length === lines.length ? rawLines[i] : lines[i]).replace(/^[\s*•-]+/, '').trim();
  const blocks = []; const notes = [];
  let heading = ''; // the sheet's own heading before the first block ("Wednesday Split Squat"): a title
  let pending = null; // a heading on its own line ("Block A", "Warm up:"), timing on the next
  const asNote = (i, warm) => { notes.push({ text: orig(i), warm }); lines[i] = `§n${notes.length - 1}§`; };
  const HEAD = /^\s*(?:(?:block|part)\s+([a-z]|\d{1,2})\b\s*[).:-]?|([a-h])\s*[).:]|(warm[\s-]?up)\b\s*:?)\s*(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hd = line.match(HEAD);
    if (hd) {
      const name = hd[3] ? 'Warm up' : (hd[1] || hd[2]).toUpperCase();
      const timing = blockTiming(hd[4]);
      if (timing) { blocks.push({ name, ...timing }); lines[i] = `§b${blocks.length - 1}§`; pending = null; continue; }
      if (!hd[4].trim()) { pending = { name, i }; continue; }
    }
    if (pending && line.trim()) {
      const timing = blockTiming(line);
      if (timing && (pending.name !== 'Warm up' || timing.rounds === 1 || /\bmin/.test(line))) {
        blocks.push({ name: pending.name, ...timing });
        lines[pending.i] = ''; lines[i] = `§b${blocks.length - 1}§`;
        if (pending.name === 'Warm up') notes.push({ text: orig(i), warm: true });
        pending = null; continue;
      }
      pending = null;
    }
    if (!line.trim()) continue;
    if (!blocks.length && !pending) { if (!heading) heading = i; continue; } // before the first block: left to the class details
    if (blocks.at(-1)?.name === 'Warm up' && !pending) { asNote(i, true); continue; } // what the warm-up is: the description
    if (/^\s*(?:\*|(?:option|regress(?:ion)?|progress(?:ion)?|note|tip|rpe)\b|sets?\s+\d)/.test(line)) asNote(i, false); // "Set 2 - 8 reps @ 70%" too
  }
  return blocks.length ? { t: lines.join('\n'), blocks, notes, heading: heading === '' ? '' : orig(heading) } : null;
}

// ---------------------------------------------------------------- the main entry point
// ---------------------------------------------------------------- the class timer
function findTimer(t, interval, rounds, between) {
  let m;
  if ((m = t.match(/\b(\d+)\s*(?:minutes?|mins?)\s+amrap\b|\bamrap\s+(?:for\s+|of\s+)?(\d+)\s*(?:minutes?|mins?)\b/))) return { type: 'amrap', minutes: Number(m[1] || m[2]) };
  if ((m = t.match(/\b(\d+)\s*(?:minutes?|mins?)\s+(?:emom|every minute on the minute)\b|\b(?:emom|every minute on the minute)\s+(?:for\s+)?(\d+)\s*(?:minutes?|mins?)\b/))) return { type: 'emom', minutes: Number(m[1] || m[2]) };
  if (/\b(?:emom|every minute on the minute)\b/.test(t)) return { type: 'emom', minutes: rounds ? Number(rounds) : '' };
  if (/\bamrap\b/.test(t)) return { type: 'amrap', minutes: '' };
  if (/\btabata\b/.test(t)) return { type: 'tabata', rounds: rounds ? Number(rounds) : '' };
  if ((m = t.match(/\bfor time\b/))) {
    const cap = t.match(/\b(\d+)\s*(?:minutes?|mins?)\s+(?:time\s+)?cap\b|\b(?:time\s+)?cap\s+(?:of\s+)?(\d+)\s*(?:minutes?|mins?)\b/);
    return { type: 'fortime', minutes: cap ? Number(cap[1] || cap[2]) : '' };
  }
  if (interval) return { type: 'intervals', work_sec: interval.work, rest_sec: interval.rest, rounds: rounds ? Number(rounds) : '', round_rest_sec: between || '' };
  return null;
}

export function draftWorkout(text, { library, clubs = [], types = [], today }) {
  // notes: drop bullets and numbering at the start of lines ("- ", "• ", "2. ", "3) ")
  const raw = String(text || '').replace(/^[ \t]*(?:[-*•–·▪◦]|\d{1,2}[.)])[ \t]+/gm, '').trim();
  const questions = [];
  const draft = { title: '', date: '', club: '', time: '', category: '', level: '', duration_min: '', description: '', exercises: [], timer: null };
  if (!raw) return { draft, questions: [{ key: 'empty', text: 'Say or type how the class went, then tap “Draft my workout”.' }] };
  let t = normalise(raw);
  const cut = (found) => { if (found?.text) t = t.replace(found.text, ' , '); };
  // a programme sheet in blocks ("A) Every 2.30 x 4"): each block gets its own timing
  const sheet = findBlocks(t, raw);
  if (sheet) t = sheet.t;

  const title = t.match(/\b(?:called|named|titled|title is|name is)\s+["“]?([a-z0-9][^,.;"”\n]{1,60})/);
  if (title) { const i = raw.toLowerCase().indexOf(title[1].trim()); draft.title = i >= 0 ? raw.slice(i, i + title[1].trim().length) : titleCase(title[1].trim()); cut({ text: title[0] }); }
  const date = findDate(t, today); if (date) { draft.date = date.value; cut(date); }
  const time = findTime(t); if (time) { draft.time = time.value; cut(time); }
  // the coach's own class types first ("Lift Club" must not be read as a club)
  for (const ty of [...types].filter(Boolean).sort((a, b) => b.length - a.length)) {
    const m = t.match(new RegExp(`\\b${ty.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b(?:\\s+class)?`));
    if (m) { draft.category = ty; cut({ text: m[0] }); break; }
  }
  const club = findClub(raw, t, clubs); if (club) { draft.club = club.value; cut(club); }
  if (!draft.category) for (const [k, v] of Object.entries(CATEGORIES)) if (new RegExp(`\\b${k}\\b`).test(t)) { draft.category = v; break; }
  for (const l of LEVELS) if (new RegExp(`\\b${l}\\b`).test(t)) { draft.level = titleCase(l); t = t.replace(new RegExp(`\\b${l}\\b`), ' '); break; }
  const dur = t.match(/\b(\d+)\s*(?:minute|min)s?\s*(?:long\s*)?(?:class|session|workout)\b/) || t.match(/\b(?:class|session|workout)\s+(?:was\s+|of\s+)?(\d+)\s*(?:minute|min)s?\b/);
  if (dur) { draft.duration_min = Number(dur[1]); cut({ text: dur[0] }); }

  // how the class was run, in words: "2 minutes per exercise", "10 seconds rest in between each exercise"
  // (speech-to-text may hear "each" as "H": any one word is allowed before "exercise")
  const EX = '(?:exercis\\w*|stations?|moves?)';
  const secs = (n, u) => Number(n) * (/^m/.test(u) ? 60 : 1);
  const say = (n, u) => `${n} ${/^m/.test(u) ? 'minute' : 'second'}${Number(n) === 1 ? '' : 's'}`;
  const perEx = t.match(new RegExp(`\\b(\\d+)\\s*(seconds?|secs?|minutes?|mins?)\\s+(?:of\\s+work\\s+)?(?:per|on each|for each|each|every)\\s+${EX}`));
  if (perEx) cut({ text: perEx[0] });
  let restEx = t.match(new RegExp(`\\b(?:rest(?:ing)?\\s+(?:for\\s+)?)?(\\d+)\\s*(seconds?|secs?|minutes?|mins?)\\s+(?:of\\s+)?(?:rest\\s+)?(?:in\\s+)?between\\s+(?:\\w+\\s+)?${EX}`));
  if (!restEx) { // "rest in between each exercise was 10 seconds"
    const m = t.match(new RegExp(`\\brest(?:ing)?\\s+(?:in\\s+)?between\\s+(?:\\w+\\s+)?${EX}\\s+(?:(?:was|is|of|for)\\s+)?(\\d+)\\s*(seconds?|secs?|minutes?|mins?)`));
    if (m) restEx = [m[0], m[1], m[2]];
  }
  if (restEx) cut({ text: restEx[0] });
  const format = [perEx && `${say(perEx[1], perEx[2])} per exercise`, restEx && `${say(restEx[1], restEx[2])} rest between exercises`].filter(Boolean);

  // whole-class patterns: rounds and intervals apply to every exercise that does not say otherwise
  const defaults = {};
  // "40 on 20 off", or in notes "40/20" (optionally "x 4" rounds)
  let interval = sheet ? null : t.match(/\b(\d+)\s*(?:seconds?|secs?)?\s*on\s*,?\s*(?:and\s+)?(\d+)\s*(?:seconds?|secs?)?\s*(?:off|rest)\b/);
  let slashRounds = '';
  if (!interval && !sheet) {
    const sl = t.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b(?:\s*(?:seconds?|secs?|s)\b)?(?:\s*(?:x|×)\s*(\d{1,2})\b(?:\s*rounds?)?)?/);
    if (sl && Number(sl[1]) >= 5 && Number(sl[1]) <= 300 && Number(sl[2]) <= 300) { interval = sl; slashRounds = sl[3] || ''; }
  }
  if (interval) { defaults.reps = `${interval[1]} sec`; defaults.rest_sec = Number(interval[2]); cut({ text: interval[0] }); }
  else {
    if (perEx) defaults.reps = /^m/.test(perEx[2]) ? `${perEx[1]} min` : `${perEx[1]} sec`;
    if (restEx) defaults.rest_sec = secs(restEx[1], restEx[2]);
  }
  const rounds = sheet ? null : slashRounds ? [`${slashRounds} rounds`, slashRounds] : t.match(/\b(\d+)\s*rounds?\b(?!\s+of\s+\d)/);
  if (rounds) { defaults.sets = rounds[1]; draft.description = `${rounds[1]} rounds${interval ? `, ${interval[1]} seconds on and ${interval[2]} off` : ''}.`; cut({ text: rounds[0] }); }
  else if (interval) draft.description = `${interval[1]} seconds on, ${interval[2]} seconds off.`;
  if (format.length && !interval) {
    const said = format.join(', ');
    draft.description = rounds ? `${rounds[1]} rounds, ${said}.` : `${said[0].toUpperCase()}${said.slice(1)}.`;
  }
  const between = t.match(/\brest\s+(\d+)\s*(seconds?|secs?|minutes?|mins?)\s+between\s+rounds\b/);
  if (between) { draft.description += ` Rest ${between[1]} ${between[2]} between rounds.`; cut({ text: between[0] }); }
  const timed = interval ? { work: Number(interval[1]), rest: Number(interval[2]) }
    : perEx ? { work: secs(perEx[1], perEx[2]), rest: restEx ? secs(restEx[1], restEx[2]) : '' } : null;
  // "E2MOM x 6 sets", "E3MOM for 15 minutes": every N minutes on the minute
  const eNmom = sheet ? null : t.match(/\be\s?(\d{1,2})\s?mom\b(?:\s*(?:x|×|for)\s*(\d{1,3})\s*(sets?|rounds?|minutes?|mins?)?\b)?/);
  if (eNmom) {
    const every = Number(eNmom[1]);
    const n = Number(eNmom[2] || rounds?.[1] || 0);
    const isMin = /^m/.test(eNmom[3] || '');
    draft.timer = { type: 'emom', work_sec: every * 60, minutes: n ? (isMin ? n : n * every) : '' };
    if (n && !isMin && !defaults.sets) defaults.sets = String(n);
    if (!draft.description) draft.description = `Every ${every} minute${every === 1 ? '' : 's'} on the minute${n ? (isMin ? ` for ${n} minutes` : `, ${n} sets`) : ''}.`;
    if (!draft.category) draft.category = 'HIIT';
    cut({ text: eNmom[0] });
  } else if (sheet) draft.timer = { type: 'blocks', blocks: [] }; // filled in once the exercises are known
  else draft.timer = findTimer(t, timed, rounds?.[1],
    between ? Number(between[1]) * (/^m/.test(between[2]) ? 60 : 1) : 0);
  t = t.replace(/\btimer\b\s*:?/g, ' ');

  const match = buildMatcher(library);
  const notes = []; // things said about how the class ran ("after 6 exercises we did cardio"): kept in the description
  const sentences = t.split(/[.;\n]/);
  let inBlock = -1; // the sheet block the exercises belong to
  for (const sentence of sentences) {
    let section = '';
    const local = {};
    const mark = sentence.match(/§([bn])(\d+)§/);
    if (mark && mark[1] === 'b') { inBlock = Number(mark[2]); continue; }
    if (sheet && inBlock < 0) continue; // the sheet's heading: the class details are read from it above
    if (mark) { // an explaining line: a note for the exercise above it, else for the description
      const n = sheet.notes[Number(mark[2])];
      if (n.warm) continue; // the warm-up goes into the description as one piece
      const prev = draft.exercises[draft.exercises.length - 1];
      if (prev && inBlock >= 0 && prev._block === inBlock) {
        prev.cues = [prev.cues, n.text.replace(/[.\s]*$/, '.')].filter(Boolean).join(' ');
        // set-by-set reps ("Set 2 - 8 reps", "Set 5 & 6 - 6 reps"): the exercise's reps become the range
        if (/^sets?\s+\d/i.test(n.text) && !prev._set.has('reps')) {
          const r = [...n.text.matchAll(/(\d+)\s*reps?\b/gi)].map((x) => Number(x[1]));
          if (r.length) { prev._reps = [...(prev._reps || []), ...r]; const lo = Math.min(...prev._reps); const hi = Math.max(...prev._reps); prev.reps = lo === hi ? String(lo) : `${lo}-${hi}`; }
        }
      }
      else notes.push(n.text.replace(/[.\s]+$/, ''));
      continue;
    }
    const clauses = sentence.split(/:|,|\bthen\b|\bnext\b|\bfollowed by\b|\band after that\b|\bafter that\b|\band\b/);
    for (let clause of clauses) {
      clause = clause.trim();
      if (!clause) continue;
      if (/\bwarm[\s-]?up\b/.test(clause)) section = 'Warm-up';
      else if (/\bcool[\s-]?down\b|\bstretch/.test(clause)) section = 'Cool-down';
      else if (/\bfinisher\b/.test(clause)) section = 'Finisher';
      const roundsOf = clause.match(/\b(\d+)\s*rounds?\s+of\b/);
      if (roundsOf) local.sets = roundsOf[1];
      const { out, rest } = amounts(clause);
      const words = tokens(rest);
      const prev = draft.exercises[draft.exercises.length - 1];
      if (!words.length) { // only numbers, e.g. "rest 60 seconds" after an exercise
        if (prev) for (const [k, v] of Object.entries(out)) if (!prev._set.has(k)) { prev[k] = v; prev._set.add(k); }
        continue;
      }
      let { best, options } = match(words);
      if (!best) { // "single arm dumbbell farmer hold": the bell doesn't decide it, try without it
        const plain = words.filter((w) => !['dumbbell', 'kettlebell', 'barbell'].includes(w));
        if (plain.length && plain.length < words.length) best = match(plain).best || null;
      }
      const item = {
        sets: out.sets ?? local.sets ?? defaults.sets ?? '', reps: out.reps ?? defaults.reps ?? '',
        rest_sec: out.rest_sec ?? defaults.rest_sec ?? '', cues: section, _set: new Set(Object.keys(out)), _block: inBlock,
      };
      if (sheet && inBlock >= 0) { // the block sets the rounds, and an interval block the work time
        const b = sheet.blocks[inBlock];
        if (!item.sets && b.rounds > 1) item.sets = String(b.rounds);
        if (!item.reps && b.rest_sec) item.reps = `${b.sec} sec`;
        if (!item.cues) item.cues = b.name === 'Warm up' ? 'Warm-up' : `Block ${b.name}`;
      }
      if (best) {
        draft.exercises.push({ library_id: best.id, ...item });
      } else if (FORMAT.test(rest)) {
        // not an exercise but how the class ran: keep it as a note if it says more than that ("we worked" alone does not)
        if (words.some((w) => !FORMAT.test(w))) notes.push(clause.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, ''));
      } else {
        const name = titleCase(rest.replace(/[^a-z0-9' -]+/g, ' ').replace(/\b(we did|we do|do|did|some|then|and|the|of|with|for|warm up|cool down|finisher|rounds?|x)\b/g, ' ').replace(/\s+/g, ' ').trim());
        if (!name || name.length < 3) continue;
        draft.exercises.push({ name, muscles: '', equipment: '', image: '', ...item });
        const index = draft.exercises.length - 1;
        questions.push({ key: 'match', index, options, text: options.length
          ? `“${name}”: which library exercise is it? Or keep it as your own.`
          : `“${name}” isn't in your exercise library. Keep it as your own exercise, or rename it.` });
      }
    }
  }
  if (sheet) {
    draft.timer.blocks = sheet.blocks.map((b, bi) => {
      const ex = draft.exercises.flatMap((e, i) => (e._block === bi ? [i + 1] : []));
      return { kind: 'work', name: b.name, sec: b.sec, rounds: b.rounds, rest_sec: b.rest_sec, exercises: ex, mode: b.turns && ex.length > 1 ? 'turns' : 'together' };
    });
    const warm = sheet.notes.filter((n) => n.warm).map((n) => n.text.replace(/[.\s]+$/, ''));
    if (warm.length) notes.unshift(`Warm up: ${warm.join('. ')}`);
    // the sheet's heading, without the day and class type, names the workout ("Wednesday Split Squat" -> "Split Squat")
    if (!draft.title && sheet.heading) {
      let name = sheet.heading;
      for (const w of [...DAYS, ...MONTHS, ...[...types].filter(Boolean).map((x) => x.toLowerCase()), 'today', 'yesterday', 'class', 'workout']) name = name.replace(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'), ' ');
      name = name.replace(/\b\d{1,2}(?:[:h.]\d{2})?\s*(?:am|pm)?\b/gi, ' ').replace(/[^A-Za-z0-9' &-]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (name && name.length <= 60) draft.title = name;
    }
  }
  for (const e of draft.exercises) { delete e._set; delete e._block; delete e._reps; }
  if (notes.length) draft.description = [draft.description, ...notes.map((n) => `${n[0].toUpperCase()}${n.slice(1)}.`)].filter(Boolean).join(' ');

  // questions for anything missing
  if (!draft.exercises.length) questions.unshift({ key: 'none', text: 'I couldn’t pick out any exercises. Try naming them one at a time, e.g. “10 kettlebell swings, then 12 goblet squats”.' });
  draft.exercises.forEach((e, index) => {
    if (!e.reps && !e.sets) questions.push({ key: 'reps', index, text: 'How many reps, or how long, for this exercise?' });
  });
  if (!draft.date) questions.unshift({ key: 'date', text: 'What date was the class?' });
  if (!draft.time) questions.unshift({ key: 'time', text: 'What time did the class start?' });
  if (!draft.club) questions.unshift({ key: 'club', text: 'Which club was it at?' });
  if (!draft.title) {
    draft.title = [draft.category || 'Class', draft.club && `at ${draft.club}`].filter(Boolean).join(' ');
    questions.push({ key: 'title', text: `Workout name: keep “${draft.title}” or change it?` });
  }
  return { draft, questions };
}
