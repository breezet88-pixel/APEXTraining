import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_FORMATS, buildTimer, makeWorkout, choicesOf, buildFormat, roundsOf } from '../site/js/builder.js';
import { buildSegments, totalSeconds } from '../site/js/timer.js';
import { cleanWorkouts } from '../site/js/validate.js';

const names = (n) => Array.from({ length: n }, (_, i) => `Move ${i + 1}`);
const plan = (id, value, n, rests) => buildSegments(buildTimer(id, value, n, rests), names(n)).filter((s) => s.phase !== 'prep');
const work = (segs) => segs.filter((s) => s.phase === 'work');

test('create my own workout: the seven timings the coach asked for', () => {
  assert.deepEqual(BUILD_FORMATS.map((f) => f.label), ['AMRAP', 'Tabata', 'EMOM', 'E2MOM', '40:20', '45:15', 'Accumulator 50 sec']);
});

test('AMRAP, EMOM and E2MOM: the clock sets the pace, with a number of rounds', () => {
  assert.equal(totalSeconds(plan('amrap', 15, 3)), 15 * 60, 'one round by default');
  const am = plan('amrap', 10, 3, { rounds: 3, roundRest: 90 });
  assert.deepEqual(am.map((s) => `${s.phase} ${s.sec}`), ['work 600', 'rest 90', 'work 600', 'rest 90', 'work 600'], '3 rounds of a 10 min AMRAP, 90 sec between');
  const emom = plan('emom', 4, 3);
  assert.equal(work(emom).length, 12, '4 rounds of 3 exercises, a minute each');
  assert.deepEqual(work(emom).slice(0, 4).map((s) => `${s.label} ${s.sec}`), ['Move 1 60', 'Move 2 60', 'Move 3 60', 'Move 1 60'], 'one exercise per minute, in turn');
  assert.equal(emom.filter((s) => s.phase === 'rest').length, 0, 'no rest between rounds unless chosen');
  assert.equal(totalSeconds(plan('emom', 2, 3, { roundRest: 60 })), 6 * 60 + 60);
  const e2 = work(plan('e2mom', 2, 4));
  assert.equal(e2.length, 8);
  assert.ok(e2.every((s) => s.sec === 120));
  assert.equal(totalSeconds(plan('amrap', 99, 3)), 12 * 60, 'a choice that is not offered falls back to the default');
});

test('Tabata, 40:20 and 45:15: work and rest on each exercise, the member picks the rest between rounds', () => {
  const tab = plan('tabata', 2, 4, { roundRest: 90 });
  assert.equal(work(tab).length, 8);
  assert.ok(work(tab).every((s) => s.sec === 20));
  assert.deepEqual(tab.filter((s) => s.phase === 'rest').map((s) => s.sec), [10, 10, 10, 90, 10, 10, 10]);
  const i40 = plan('i40', 3, 5);
  assert.equal(totalSeconds(i40), 15 * 40 + 12 * 20 + 2 * 60, '3 rounds of 5, 1 min between rounds by default');
  const i45 = plan('i45', 1, 4, { roundRest: 0 });
  assert.equal(totalSeconds(i45), 4 * 45 + 3 * 15);
});

test('Accumulator 50 sec: add one exercise each round; the member picks the rest between exercises and rounds', () => {
  const acc = plan('acc50', '', 4, { rest: 15, roundRest: 45 });
  assert.deepEqual(work(acc).map((s) => s.label), ['Move 1', 'Move 1', 'Move 2', 'Move 1', 'Move 2', 'Move 3', 'Move 1', 'Move 2', 'Move 3', 'Move 4']);
  assert.ok(work(acc).every((s) => s.sec === 50));
  const rests = acc.filter((s) => s.phase === 'rest').map((s) => s.sec);
  assert.deepEqual(rests, [45, 15, 45, 15, 15, 45, 15, 15, 15]);
  assert.equal(work(plan('acc50', '', 12)).length, 36, 'kept to 8 exercises (1 + 2 + … + 8)');
  assert.deepEqual(choicesOf(buildFormat('acc50')), { rest: 10, roundRest: 30 });
  assert.deepEqual(choicesOf(buildFormat('amrap')), { rounds: 1, roundRest: 60 });
});

test('a member\'s own workout has the same shape as the coach\'s, so the timer, page and download work', () => {
  const w = makeWorkout({ id: 900001, title: '  ', format: 'emom', value: 3, picks: [{ library_id: 1, reps: '10 reps' }, { library_id: 36, reps: '' }] }, '2026-12-14');
  assert.equal(w.title, 'My EMOM workout');
  assert.equal(w.kind, 'mine');
  assert.deepEqual(w.exercises.map((e) => [e.library_id, e.reps]), [[1, '10 reps'], [36, '']]);
  assert.deepEqual(w.build, { format: 'emom', value: 3, choices: { roundRest: 0 }, picks: [{ library_id: 1, reps: '10 reps' }, { library_id: 36, reps: '' }] });
  const i40 = makeWorkout({ id: 900002, title: 'Legs', format: 'i40', value: 3, choices: { roundRest: 120 }, picks: [{ library_id: 51 }] }, '2026-12-14');
  assert.equal(i40.exercises[0].reps, '40 sec');
  assert.equal(i40.timer.round_rest_sec, 120);
  // the coach's own checks accept it
  const [clean] = cleanWorkouts({ workouts: [{ ...i40, id: 1 }] }).workouts;
  assert.equal(clean.timer.round_rest_sec, 120);
  assert.equal(makeWorkout({ id: 1, format: 'amrap', picks: [] }, '2026-12-14'), null, 'no exercises, no workout');
});

test('the coach\'s example: 6 exercises, EMOM, 1 min rest, 3 rounds', () => {
  const names6 = names(6);
  const secs = (t) => totalSeconds(buildSegments(t, names6));
  const r = roundsOf('emom', 3, 6, { roundRest: 60 }, secs);
  assert.deepEqual(r, { rounds: 3, roundSec: 360, restSec: 60, totalSec: 3 * 360 + 2 * 60 }, 'each round 6 min + 1 min rest; no rest after the last');
  const segs = buildSegments(buildTimer('emom', 3, 6, { roundRest: 60 }), names6);
  assert.deepEqual([...new Set(segs.filter((s) => s.phase === 'work').map((s) => s.block))], ['Work 1 · Round 1 of 3', 'Work 2 · Round 2 of 3', 'Work 3 · Round 3 of 3']);
  assert.deepEqual(roundsOf('amrap', 10, 4, { rounds: 2, roundRest: 90 }, (t) => totalSeconds(buildSegments(t, names(4)))), { rounds: 2, roundSec: 600, restSec: 90, totalSec: 1290 });
  assert.deepEqual(roundsOf('i40', 3, 5, {}, (t) => totalSeconds(buildSegments(t, names(5)))), { rounds: 3, roundSec: 5 * 40 + 4 * 20, restSec: 60, totalSec: 3 * 280 + 2 * 60 });
});

test('the summary adds up on every timing: 1 round x rounds + the rest between rounds = the timer total', () => {
  for (const f of BUILD_FORMATS.filter((x) => x.id !== 'acc50')) for (const roundRest of [0, 60]) for (const n of [1, 3, 6]) {
    const r = roundsOf(f.id, f.setting.key === 'rounds' ? 3 : 5, n, { rounds: 3, roundRest }, (t) => totalSeconds(buildSegments(t, names(n))));
    assert.equal(r.roundSec * r.rounds + r.restSec * (r.rounds - 1), r.totalSec, `${f.label}, ${n} exercises, ${roundRest} sec between rounds`);
  }
  // Tabata with no extra rest between rounds still has its usual 10 sec between them
  assert.equal(roundsOf('tabata', 3, 2, { roundRest: 0 }, (t) => totalSeconds(buildSegments(t, names(2)))).restSec, 10);
});
