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
  // best lifts the member entered for % weights: { [exKey]: { name, kg, reps, day } } (kg lifted for that many reps)
  const maxes = {};
  for (const [k, v] of Object.entries(data?.maxes && typeof data.maxes === 'object' ? data.maxes : {}).slice(0, 300)) {
    const kg = Number(v?.kg); const reps = Number(v?.reps) || 1;
    if (!/^(l:\d{1,9}|n:.{1,120})$/.test(k) || !(kg > 0 && kg < 1000) || !Number.isInteger(reps) || reps < 1 || reps > 12) continue;
    maxes[k] = { name: clean(v.name, 120), kg, reps, day: DAY.test(String(v.day)) ? v.day : '' };
  }
  return { v: 1, log: out.sort((a, b) => b.day.localeCompare(a.day)), maxes };
}

export function readLog(store = globalThis.localStorage) {
  try { return cleanLog(JSON.parse(store.getItem(PROGRESS_KEY) || '{}')); } catch { return { v: 1, log: [], maxes: {} }; }
}
export function writeLog(data, store = globalThis.localStorage) {
  try { store.setItem(PROGRESS_KEY, JSON.stringify(cleanLog(data))); return true; } catch { return false; }
}

// Adds a done workout. `sets` is { [exKey]: { name, weight, reps } }.
export function addEntry(data, { day, workout, sets = {}, note = '' }) {
  const entry = { id: `${day}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, day, workout_id: workout?.id ?? null, title: workout?.title || 'Workout', note, sets };
  return cleanLog({ ...data, log: [entry, ...data.log] });
}
export const removeEntry = (data, id) => cleanLog({ ...data, log: data.log.filter((x) => x.id !== id) });

// ---------------------------------------------------------------- % weights (Lift Club: "8 reps @ 70%")
// A one-rep max from a weight and the reps done with it (Epley; a single is the max itself)
export const oneRepMax = (kg, reps = 1) => (reps <= 1 ? kg : kg * (1 + reps / 30));
// A weight to load, rounded to the nearest 2.5 kg (the smallest step with 1.25 kg plates each side)
export const roundKg = (kg) => Math.round(kg / 2.5) * 2.5;
// The percentages a line asks for: "Set 2 - 8 reps @ 70%", "75-80%" -> [70], [75, 80]
export function percentsIn(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?\s*%/g)) for (const n of [m[1], m[2]]) if (n && Number(n) >= 30 && Number(n) <= 100) out.add(Number(n));
  return [...out].sort((a, b) => a - b);
}
export function setMax(data, key, { name = '', kg, reps = 1, day = saToday() }) {
  return cleanLog({ ...data, maxes: { ...data.maxes, [key]: { name, kg: Number(kg), reps: Number(reps) || 1, day } } });
}
export function removeMax(data, key) { const maxes = { ...data.maxes }; delete maxes[key]; return cleanLog({ ...data, maxes }); }
// The member's best for an exercise: the one they entered, else estimated from what they logged (up to 12 reps)
export function bestMax(data, key) {
  const m = data.maxes?.[key];
  if (m) return { oneRm: oneRepMax(m.kg, m.reps), kg: m.kg, reps: m.reps, from: 'set', day: m.day };
  let best = null;
  for (const x of data.log) {
    const s = x.sets[key]; if (!s) continue;
    const kg = kgOf(s.weight); const reps = Number(String(s.reps).match(/\d+/)?.[0]) || 0;
    if (kg === null || !reps || reps > 12) continue;
    const est = oneRepMax(kg, reps);
    if (!best || est > best.oneRm) best = { oneRm: est, kg, reps, from: 'log', day: x.day };
  }
  return best;
}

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
  // this week, Monday to Sunday: how many workouts on each day
  const perDay = new Map();
  for (const x of log) perDay.set(x.day, (perDay.get(x.day) || 0) + 1);
  const days = [...Array(7)].map((_, i) => { const day = addDays(thisWeek, i); return { day, count: perDay.get(day) || 0, today: day === today, future: day > today }; });
  // days in a row (up to today; today only counts once it has a workout), and the best ever
  let dayStreak = 0;
  for (let d = perDay.has(today) ? today : addDays(today, -1); perDay.has(d); d = addDays(d, -1)) dayStreak++;
  let bestDays = 0; run = 0; prev = null;
  for (const d of [...perDay.keys()].sort()) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; bestDays = Math.max(bestDays, run); prev = d; }
  return {
    total: log.length,
    week: weeks.get(thisWeek) || 0,
    month: log.filter((x) => x.day.slice(0, 7) === today.slice(0, 7)).length,
    streak, best, last12,
    weekStart: thisWeek, days, dayStreak, bestDays,
    thisWeek: log.filter((x) => monday(x.day) === thisWeek),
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
  // best lifts: the newer one for each exercise
  const theirs = cleanLog(parsed).maxes; const maxes = { ...data.maxes };
  for (const [k, v] of Object.entries(theirs)) if (!maxes[k] || (v.day || '') > (maxes[k].day || '')) maxes[k] = v;
  return { data: cleanLog({ log: [...data.log, ...added], maxes }), added: added.length };
}
