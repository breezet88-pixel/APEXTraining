// "Create my own workout": a member picks exercises from the library and one of these timings.
// Pure data and functions (no page code), so the tests can check every timing.
// A member's own workouts live on their phone only (localStorage), never on the website.

export const MAX_EXERCISES = 12;
export const MAX_ACCUMULATOR = 8; // the accumulator grows every round, so it is kept to 8 moves

const range = (a, b, step = 1) => { const out = []; for (let v = a; v <= b; v += step) out.push(v); return out; };
// More choices: the number of rounds, and the rest between exercises (where the timing does not fix it) and rounds
const ROUNDS = (max, d) => ({ key: 'rounds', label: 'Rounds', options: range(1, max), unit: 'rounds', default: d });
const REST_EX = { key: 'rest', label: 'Rest between exercises', options: [0, 5, 10, 15, 20, 30, 45, 60], unit: 'sec', default: 10 };
const REST_ROUND = (d) => ({ key: 'roundRest', label: 'Rest between rounds', options: [0, 15, 30, 45, 60, 90, 120, 180], unit: 'sec', default: d });

//   setting: the main choice for this timing (minutes or rounds), with its options and default
//   choices: more choices (rounds, rest), each { key, label, options, unit, default }
//   reps: true when the member says how many reps (the clock does not set the work time)
export const BUILD_FORMATS = [
  { id: 'amrap', label: 'AMRAP', reps: true,
    how: 'As many rounds as possible: go through your exercises again and again until the time runs out. Rest only when you need to. With more than one round, you rest between them, then go again.',
    setting: { key: 'minutes', label: 'Minutes per round', options: range(3, 40), unit: 'min', default: 12 }, choices: [ROUNDS(6, 1), REST_ROUND(60)] },
  { id: 'tabata', label: 'Tabata',
    how: 'Tabata: 20 seconds all-out, 10 seconds rest, on each exercise in turn.',
    setting: ROUNDS(8, 2), choices: [REST_ROUND(60)] },
  { id: 'emom', label: 'EMOM', reps: true,
    how: 'Every minute on the minute: do the reps at the start of each minute, one exercise per minute in turn. Whatever is left of the minute is your rest. One round is once through your exercises.',
    setting: ROUNDS(10, 3), choices: [REST_ROUND(0)] },
  { id: 'e2mom', label: 'E2MOM', reps: true,
    how: 'Every 2 minutes: do the set at the start of each 2-minute window, one exercise per window in turn, then rest until the next one starts. One round is once through your exercises.',
    setting: ROUNDS(10, 2), choices: [REST_ROUND(0)] },
  { id: 'i40', label: '40:20',
    how: '40 seconds work, 20 seconds rest, on each exercise in turn.',
    setting: ROUNDS(8, 3), choices: [REST_ROUND(60)] },
  { id: 'i45', label: '45:15',
    how: '45 seconds work, 15 seconds rest, on each exercise in turn.',
    setting: ROUNDS(8, 3), choices: [REST_ROUND(60)] },
  { id: 'acc50', label: 'Accumulator 50 sec', max: MAX_ACCUMULATOR,
    how: 'Accumulator: 50 seconds per exercise. Round 1 is exercise 1; round 2 is exercises 1 and 2; round 3 is 1, 2 and 3, and so on, adding one each round until you do them all. So there is one round per exercise.',
    choices: [REST_EX, REST_ROUND(30)] },
];

export const buildFormat = (id) => BUILD_FORMATS.find((f) => f.id === id) || null;
const pick = (s, value) => { const v = Number(value); return value !== '' && value !== null && value !== undefined && s.options.includes(v) ? v : s.default; };
export const settingOf = (f, value) => (f?.setting ? pick(f.setting, value) : null);
// The more choices of a timing, filled in: { rounds, rest, roundRest }
export function choicesOf(f, values = {}) {
  const out = {};
  for (const s of f?.choices || []) out[s.key] = pick(s, values?.[s.key]);
  return out;
}

// The timer for a timing, for `count` exercises (see timer.js for the timer settings).
//   more: { rounds, rest, roundRest } (rests in seconds), where the timing lets the member choose them
export function buildTimer(id, value, count, more = {}) {
  const f = buildFormat(id);
  if (!f || count < 1) return null;
  const v = settingOf(f, value);
  const r = choicesOf(f, more);
  const base = { minutes: null, order: 'circuit', notes: '', image: '' };
  const all = range(1, count);
  // one block per round, named "Round 1", "Round 2"…, with the chosen rest between rounds
  const perRound = (n, block) => ({ ...base, type: 'blocks', block_rest_sec: r.roundRest, blocks: range(1, n).map((k) => ({ kind: 'work', name: n > 1 ? `Round ${k} of ${n}` : 'Round 1', rounds: 1, rest_sec: 0, ...block(k) })) });
  switch (id) {
    case 'amrap': return r.rounds > 1 ? perRound(r.rounds, () => ({ sec: v * 60, exercises: all, mode: 'together', format: 'amrap' })) : { ...base, type: 'amrap', minutes: v };
    case 'tabata': return { ...base, type: 'tabata', work_sec: 20, rest_sec: 10, rounds: v, round_rest_sec: r.roundRest };
    case 'emom': return perRound(v, () => ({ sec: 60, exercises: all, mode: 'turns' }));
    case 'e2mom': return perRound(v, () => ({ sec: 120, exercises: all, mode: 'turns' }));
    case 'i40': return { ...base, type: 'intervals', work_sec: 40, rest_sec: 20, rounds: v, round_rest_sec: r.roundRest };
    case 'i45': return { ...base, type: 'intervals', work_sec: 45, rest_sec: 15, rounds: v, round_rest_sec: r.roundRest };
    case 'acc50': {
      const n = Math.min(count, MAX_ACCUMULATOR);
      return perRound(n, (k) => ({ sec: 50, rest_sec: r.rest, exercises: range(1, k), mode: 'turns' }));
    }
    default: return null;
  }
}

// What each exercise says under "reps" when the member leaves it empty
function defaultReps(id) {
  if (id === 'tabata') return '20 sec';
  if (id === 'i40') return '40 sec';
  if (id === 'i45') return '45 sec';
  if (id === 'acc50') return '50 sec';
  return '';
}

// The member's own workout, in the same shape as the coach's workouts (workouts.json), so the workout page,
// the timer, the download and the progress log all work with it.
//   picks: [{ library_id, reps }]
export function makeWorkout({ id, title, format, value, choices, picks }, date) {
  const f = buildFormat(format);
  const list = (picks || []).filter((p) => Number.isInteger(Number(p.library_id))).slice(0, f?.max || MAX_EXERCISES);
  const timer = buildTimer(format, value, list.length, choices);
  if (!f || !timer) return null;
  const v = settingOf(f, value);
  return {
    id, title: String(title || '').trim().slice(0, 80) || `My ${f.label} workout`,
    description: f.how, category: '', level: '', date, time: '', club: '', kind: 'mine', playlist: [], photos: [],
    timer, published: true,
    exercises: list.map((p) => ({ library_id: Number(p.library_id), name: '', muscles: '', equipment: '', sets: '',
      reps: String(p.reps || '').trim().slice(0, 40) || defaultReps(format), rest_sec: null, cues: '', image: '' })),
    build: { format, value: v, choices: choicesOf(f, choices), picks: list.map((p) => ({ library_id: Number(p.library_id), reps: String(p.reps || '').trim().slice(0, 40) })) },
  };
}

// How the rounds add up, for the summary on the build page:
//   { rounds, roundSec (one round, without the rest after it), restSec (between rounds), totalSec }
// Accumulator rounds all differ in length, so it gives only the total.
export function roundsOf(id, value, count, more = {}, secondsOf) {
  const f = buildFormat(id);
  if (!f || count < 1) return null;
  const c = choicesOf(f, more);
  const total = secondsOf(buildTimer(id, value, count, more));
  if (id === 'acc50') return { rounds: Math.min(count, MAX_ACCUMULATOR), roundSec: 0, restSec: c.roundRest, totalSec: total };
  const rounds = f.setting?.key === 'rounds' ? settingOf(f, value) : c.rounds || 1;
  const one = f.setting?.key === 'rounds' ? secondsOf(buildTimer(id, 1, count, more)) : secondsOf(buildTimer(id, value, count, { ...more, rounds: 1 }));
  // the rest the timer really gives between rounds (with none chosen, Tabata, 40:20 and 45:15 keep their usual short rest)
  return { rounds, roundSec: one, restSec: rounds > 1 ? Math.round((total - one * rounds) / (rounds - 1)) : 0, totalSec: total };
}
