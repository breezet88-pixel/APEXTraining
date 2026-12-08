// My progress: the workouts a member has done and the weights they used. It is kept only on the member's own
// phone (no sign-in, no profile): nobody else sees it, and it is never sent anywhere. Members can save a backup
// file and load it on another phone.

export const PROGRESS_KEY = 'apex.progress';

// Today's date in South Africa (the class dates are South African dates)
export const saToday = (ms = Date.now()) => new Date(ms + 2 * 3600e3).toISOString().slice(0, 10);

// A key for one exercise: the library id when there is one, otherwise its name
export const exKey = (e) => (e.library_id ? `l:${e.library_id}` : `n:${String(e.name || '').trim().toLowerCase()}`);

// "16", "16kg", "16 kg", "2 x 12kg", "12.5" → the heaviest number in kilograms; "" or "band" → null
export function kgOf(v) {
  const nums = String(v ?? '').replace(',', '.').match(/\d+(\.\d+)?/g);
  if (!nums) return null;
  const s = String(v).toLowerCase();
  const pairs = /(\d+)\s*[x×]\s*(\d+(\.\d+)?)/.exec(s); // "2 x 12kg": two 12 kg bells → 12 kg each
  const kg = pairs ? Number(pairs[2]) : Math.max(...nums.map(Number));
  return kg > 0 && kg < 1000 ? kg : null;
}

const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Checks a log (from this phone or a backup file); anything broken is left out rather than failing.
export function cleanLog(data) {
  const list = Array.isArray(data?.log) ? data.log : [];
  const out = [];
  for (const x of list.slice(0, 5000)) {
    if (!x || typeof x !== 'object' || !DAY.test(String(x.day))) continue;
    const sets = {};
    for (const [k, v] of Object.entries(x.sets && typeof x.sets === 'object' ? x.sets : {}).slice(0, 100)) {
      if (!/^(l:\d{1,9}|n:.{1,120})$/.test(k) || !v || typeof v !== 'object') continue;
      const weight = clean(v.weight, 30); const reps = clean(v.reps, 30);
      if (weight || reps) sets[k] = { name: clean(v.name, 120), weight, reps };
    }
    out.push({ id: clean(x.id, 40) || `${x.day}-${out.length}`, day: x.day, workout_id: Number.isInteger(x.workout_id) ? x.workout_id : null,
      title: clean(x.title, 120) || 'Workout', note: clean(x.note, 500), sets });
  }
  return { v: 1, log: out.sort((a, b) => b.day.localeCompare(a.day)) };
}

export function readLog(store = globalThis.localStorage) {
  try { return cleanLog(JSON.parse(store.getItem(PROGRESS_KEY) || '{}')); } catch { return { v: 1, log: [] }; }
}
export function writeLog(data, store = globalThis.localStorage) {
  try { store.setItem(PROGRESS_KEY, JSON.stringify(cleanLog(data))); return true; } catch { return false; }
}

// Adds a done workout. `sets` is { [exKey]: { name, weight, reps } }.
export function addEntry(data, { day, workout, sets = {}, note = '' }) {
  const entry = { id: `${day}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, day, workout_id: workout?.id ?? null, title: workout?.title || 'Workout', note, sets };
  return cleanLog({ log: [entry, ...data.log] });
}
export const removeEntry = (data, id) => cleanLog({ log: data.log.filter((x) => x.id !== id) });

// The Monday of the week a day falls in
const monday = (day) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const addDays = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Totals, and the week streak: weeks in a row (up to this week) with at least one workout.
// This week only counts once it has a workout, so the streak does not break on a Monday morning.
export function stats(data, today = saToday()) {
  const log = data.log;
  const thisWeek = monday(today);
  const weeks = new Map();
  for (const x of log) weeks.set(monday(x.day), (weeks.get(monday(x.day)) || 0) + 1);
  let streak = 0;
  for (let w = weeks.has(thisWeek) ? thisWeek : addDays(thisWeek, -7); weeks.has(w); w = addDays(w, -7)) streak++;
  let best = 0; let run = 0; let prev = null;
  for (const w of [...weeks.keys()].sort()) { run = prev && addDays(prev, 7) === w ? run + 1 : 1; best = Math.max(best, run); prev = w; }
  const last12 = [...Array(12)].map((_, i) => { const w = addDays(thisWeek, -7 * (11 - i)); return { week: w, count: weeks.get(w) || 0 }; });
  return {
    total: log.length,
    week: weeks.get(thisWeek) || 0,
    month: log.filter((x) => x.day.slice(0, 7) === today.slice(0, 7)).length,
    streak, best, last12,
  };
}

// The heaviest weight logged for each exercise, newest name, with the day it was done
export function bests(data) {
  const out = new Map();
  for (const x of [...data.log].reverse()) {
    for (const [k, s] of Object.entries(x.sets)) {
      const kg = kgOf(s.weight);
      const cur = out.get(k);
      if (kg !== null && (!cur || kg > cur.kg)) out.set(k, { key: k, name: s.name || cur?.name || '', kg, reps: s.reps, day: x.day });
      else if (cur && s.name) cur.name = s.name;
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// What was used for an exercise the last time (newest first)
export function history(data, key) {
  return data.log.filter((x) => x.sets[key]).map((x) => ({ day: x.day, title: x.title, workout_id: x.workout_id, ...x.sets[key] }));
}

export function backupFile(data) {
  return JSON.stringify({ app: 'Apex Training', kind: 'my progress', saved: new Date().toISOString(), ...cleanLog(data) }, null, 1);
}
// Loads a backup file, keeping what is already on this phone (nothing is counted twice)
export function mergeBackup(data, text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('That file is not an Apex Training backup.'); }
  if (parsed?.app !== 'Apex Training' || !Array.isArray(parsed.log)) throw new Error('That file is not an Apex Training backup.');
  const incoming = cleanLog(parsed).log;
  const have = new Set(data.log.map((x) => x.id));
  const added = incoming.filter((x) => !have.has(x.id));
  return { data: cleanLog({ log: [...data.log, ...added] }), added: added.length };
}
