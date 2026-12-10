// My progress: kept only on the member's phone
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kgOf, exKey, cleanLog, addEntry, removeEntry, stats, bests, history, backupFile, mergeBackup, readLog, writeLog, saToday } from '../site/js/progress.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('progress: weights are read the way members type them', () => {
  assert.equal(kgOf('16'), 16);
  assert.equal(kgOf('16kg'), 16);
  assert.equal(kgOf('12,5 kg'), 12.5);
  assert.equal(kgOf('2 x 12kg'), 12);
  assert.equal(kgOf('2×16'), 16);
  assert.equal(kgOf('band'), null);
  assert.equal(kgOf(''), null);
  assert.equal(kgOf('0'), null);
  assert.equal(exKey({ library_id: 7, name: 'Goblet squat' }), 'l:7');
  assert.equal(exKey({ name: ' Burpee Broad Jump ' }), 'n:burpee broad jump');
});

test('progress: log workouts, see totals, the week streak and personal bests', () => {
  let d = { v: 1, log: [] };
  const w = { id: 3, title: 'Monday Grid' };
  const swing = (weight, reps = '15') => ({ 'l:1': { name: 'Kettlebell swing', weight, reps } });
  d = addEntry(d, { day: '2026-11-02', workout: w, sets: swing('16kg') });   // week of 2 Nov
  d = addEntry(d, { day: '2026-11-10', workout: w, sets: swing('20kg') });   // week of 9 Nov
  d = addEntry(d, { day: '2026-11-12', workout: w, sets: swing('16kg') });
  d = addEntry(d, { day: '2026-11-17', workout: w, sets: { ...swing('18'), 'n:sled push': { name: 'Sled push', weight: '', reps: '20m' } } }); // week of 16 Nov
  d = addEntry(d, { day: '2026-12-01', workout: w, note: 'felt strong' }); // week of 30 Nov (a gap week before it)
  const s = stats(d, '2026-12-03');
  assert.deepEqual([s.total, s.week, s.month, s.streak, s.best], [5, 1, 1, 1, 3]);
  assert.equal(s.last12.length, 12);
  assert.deepEqual(s.last12.slice(-5).map((x) => x.count), [1, 2, 1, 0, 1]);
  // Monday with no workout yet: last week's streak still stands
  const s2 = stats(addEntry({ v: 1, log: [] }, { day: '2026-11-30', workout: w }), '2026-12-07');
  assert.equal(s2.streak, 1);
  assert.equal(stats(addEntry({ v: 1, log: [] }, { day: '2026-11-23', workout: w }), '2026-12-07').streak, 0);
  const b = bests(d);
  assert.deepEqual(b.map((x) => [x.name, x.kg, x.day]), [['Kettlebell swing', 20, '2026-11-10']]);
  const hist = history(d, 'l:1');
  assert.deepEqual(hist.map((x) => [x.day, x.weight]), [['2026-11-17', '18'], ['2026-11-12', '16kg'], ['2026-11-10', '20kg'], ['2026-11-02', '16kg']]);
  const gone = removeEntry(d, d.log[0].id);
  assert.equal(gone.log.length, 4);
});

test('progress: stays on this phone, and survives broken data', () => {
  const store = memory();
  assert.deepEqual(readLog(store), { v: 1, log: [], maxes: {} });
  store.setItem('apex.progress', '{not json');
  assert.deepEqual(readLog(store), { v: 1, log: [], maxes: {} });
  const d = addEntry({ v: 1, log: [] }, { day: '2026-12-08', workout: { id: 1, title: 'T' }, sets: { 'l:2': { name: 'Push-up', weight: '', reps: '12' } } });
  assert.ok(writeLog(d, store));
  assert.deepEqual(readLog(store), d);
  const junk = cleanLog({ log: [null, 5, { day: 'yesterday' }, { day: '2026-12-01', title: '<b>x</b>'.repeat(100), sets: { 'bad key': { weight: 1 }, 'l:3': 'no' } }] });
  assert.equal(junk.log.length, 1);
  assert.equal(junk.log[0].title.length, 120);
  assert.deepEqual(junk.log[0].sets, {});
  assert.match(saToday(Date.UTC(2026, 11, 7, 23, 0)), /^2026-12-08$/); // 01:00 in South Africa
});

test('progress: a backup file loads on another phone without counting anything twice', () => {
  let a = { v: 1, log: [] };
  a = addEntry(a, { day: '2026-12-01', workout: { id: 1, title: 'A' } });
  a = addEntry(a, { day: '2026-12-02', workout: { id: 2, title: 'B' } });
  const file = backupFile(a);
  let b = addEntry({ v: 1, log: [] }, { day: '2026-12-05', workout: { id: 3, title: 'C' } });
  const r1 = mergeBackup(b, file);
  assert.equal(r1.added, 2);
  b = r1.data;
  assert.equal(mergeBackup(b, file).added, 0);
  assert.deepEqual(b.log.map((x) => x.title), ['C', 'B', 'A']);
  assert.throws(() => mergeBackup(b, '{"hello":1}'), /not an Apex Training backup/);
  assert.throws(() => mergeBackup(b, 'garbage'), /not an Apex Training backup/);
});

test('% weights: the member\'s best lift (entered, or estimated from what they logged) turns "@ 70%" into kilograms', async () => {
  const { oneRepMax, roundKg, percentsIn, setMax, removeMax, bestMax } = await import('../site/js/progress.js');
  assert.deepEqual(percentsIn('Set 2 - 8 Reps @ 70%. Set 3 & 4 - 7 Reps @ 75%. Set 5 & 6: 75-80%'), [70, 75, 80]);
  assert.deepEqual(percentsIn('RPE 6-8/10, 100 reps, 5%'), []);
  assert.equal(oneRepMax(60, 1), 60);
  assert.equal(Math.round(oneRepMax(60, 5)), 70);
  assert.equal(roundKg(49), 50); assert.equal(roundKg(48.7), 47.5);
  let d = { v: 1, log: [], maxes: {} };
  assert.equal(bestMax(d, 'l:121'), null);
  // estimated from the log: 60 kg x 5 beats 65 kg x 1; 15 reps is too many to estimate from
  d = addEntry(d, { day: '2026-12-01', workout: { id: 1, title: 'Bench' }, sets: { 'l:121': { name: 'Barbell bench press', weight: '60kg', reps: '5' } } });
  d = addEntry(d, { day: '2026-12-02', workout: { id: 1, title: 'Bench' }, sets: { 'l:121': { name: 'Barbell bench press', weight: '65', reps: '1' } } });
  d = addEntry(d, { day: '2026-12-03', workout: { id: 1, title: 'Bench' }, sets: { 'l:121': { name: 'Barbell bench press', weight: '50', reps: '15' } } });
  assert.deepEqual({ ...bestMax(d, 'l:121'), oneRm: Math.round(bestMax(d, 'l:121').oneRm) }, { oneRm: 70, kg: 60, reps: 5, from: 'log', day: '2026-12-01' });
  // entered by the member: that one counts
  d = setMax(d, 'l:121', { name: 'Barbell bench press', kg: 80, reps: 1, day: '2026-12-09' });
  assert.deepEqual(bestMax(d, 'l:121'), { oneRm: 80, kg: 80, reps: 1, from: 'set', day: '2026-12-09' });
  assert.equal(roundKg(bestMax(d, 'l:121').oneRm * 0.7), 55);
  // kept with the log, in the backup, and broken values are left out
  const store = new Map(); const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  writeLog({ ...d, maxes: { ...d.maxes, 'l:2': { kg: -5 }, bad: { kg: 50 } } }, ls);
  assert.deepEqual(Object.keys(readLog(ls).maxes), ['l:121']);
  const merged = mergeBackup({ v: 1, log: [], maxes: {} }, backupFile(d)).data;
  assert.equal(merged.maxes['l:121'].kg, 80);
  assert.equal(bestMax(removeMax(d, 'l:121'), 'l:121').from, 'log');
});

test('this week, Monday to Sunday, and the day streak', () => {
  const w = { id: 1, title: 'A', exercises: [] };
  let d = { v: 1, log: [] };
  for (const day of ['2026-12-01', '2026-12-07', '2026-12-08', '2026-12-08', '2026-12-09']) d = addEntry(d, { day, workout: w });
  const s = stats(d, '2026-12-10'); // a Thursday
  assert.equal(s.weekStart, '2026-12-07');
  assert.deepEqual(s.days.map((x) => x.count), [1, 2, 1, 0, 0, 0, 0]);
  assert.deepEqual(s.days.map((x) => !!x.today), [false, false, false, true, false, false, false]);
  assert.equal(s.days[4].future, true);
  assert.equal(s.thisWeek.length, 4, 'only this week\'s workouts');
  assert.equal(s.dayStreak, 3, 'Mon, Tue, Wed: today does not break it before training');
  assert.equal(s.streak, 2, 'last week and this week');
  assert.equal(s.bestDays, 3);
  assert.equal(stats(d, '2026-12-11').dayStreak, 0, 'a missed day ends it');
});
