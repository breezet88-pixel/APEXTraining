import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftWorkout, wordsToNumbers } from '../site/js/draft.js';
import { cleanWorkout, cleanPlaylist } from '../site/js/validate.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const library = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8'));
const nameOf = (e) => (e.library_id ? library.exercises.find((x) => x.id === e.library_id).name : `own: ${e.name}`);
const draft = (text, clubs = []) => draftWorkout(text, { library, clubs, today: '2026-11-20' });

test('spoken numbers become digits', () => {
  assert.equal(wordsToNumbers('three rounds of twenty five'), '3 rounds of 25');
  assert.equal(wordsToNumbers('rest a minute'), 'rest 1 minute');
});

test('a typical class: club, date, time, rounds, interval, library exercises, rest', () => {
  const { draft: d, questions } = draft('Today at Virgin Active Sandton, 6am class. 4 rounds, 40 seconds on 20 off: kettlebell swings, goblet squats, mountain climbers. Then 3 sets of 10 push-ups, rest 60 seconds.');
  assert.equal(d.date, '2026-11-20');
  assert.equal(d.time, '06:00');
  assert.equal(d.club, 'Virgin Active Sandton');
  assert.deepEqual(d.exercises.map(nameOf), ['Kettlebell swing', 'Goblet squat', 'Mountain climber', 'Push-up']);
  assert.deepEqual(d.exercises.slice(0, 3).map((e) => [e.sets, e.reps, e.rest_sec]), [['4', '40 sec', 20], ['4', '40 sec', 20], ['4', '40 sec', 20]]);
  assert.deepEqual([d.exercises[3].sets, d.exercises[3].reps, d.exercises[3].rest_sec], ['3', '10', 60]);
  assert.deepEqual(questions.map((q) => q.key), ['title']);
});

test('warm-up and cool-down, rounds of a list, "and" between exercises, yesterday, pm time', () => {
  const { draft: d } = draft("Yesterday's HIIT class at Planet Fitness Rosebank at 5:30 pm. Warm up 5 minutes skillmill run. Then three rounds of twelve dumbbell thrusters, ten renegade rows each side, twenty squat jumps and 30 seconds bear crawl. Cool down with dead bugs and bird dogs.");
  assert.equal(d.date, '2026-11-19');
  assert.equal(d.time, '17:30');
  assert.equal(d.club, 'Planet Fitness Rosebank');
  assert.equal(d.category, 'HIIT');
  assert.deepEqual(d.exercises.map(nameOf), ['Skillmill run', 'Dumbbell thruster', 'Renegade row', 'Squat jump', 'Bear crawl', 'Dead bug', 'Bird-dog']);
  assert.equal(d.exercises[0].cues, 'Warm-up');
  assert.equal(d.exercises[1].cues, '', 'the warm-up ends with its sentence');
  assert.deepEqual(d.exercises.slice(1, 5).map((e) => [e.sets, e.reps]), [['3', '12'], ['3', '10 each side'], ['3', '20'], ['3', '30 sec']]);
  assert.equal(d.exercises[6].cues, 'Cool-down');
});

test('it asks when it is unsure, and offers the likely library exercises', () => {
  const { draft: d, questions } = draft('Class on 18 November at the Sandton club at 18:00. Burpees, lunges, jumping jacks, plank 45 seconds. Sled push 20 metres.');
  assert.equal(d.date, '2026-11-18');
  assert.equal(d.club, 'Sandton club');
  assert.equal(nameOf(d.exercises[0]), 'Burpee');
  const match = (name) => questions.find((q) => q.key === 'match' && d.exercises[q.index].name === name);
  assert.ok(match('Lunges').options.some((o) => /lunge/i.test(o.name)), 'lunges: offers the library lunges');
  assert.ok(match('Sled Push').options.some((o) => o.name === 'Skillmill high sled push') && match('Sled Push').options.some((o) => o.name === 'Skillmill low sled push'), 'sled push: high or low?');
  assert.equal(nameOf(d.exercises[2]), 'Jumping jack', 'jumping jacks: in the library');
  assert.ok(match('Plank').options.some((o) => o.name === 'High plank hold'), 'plank: offers the high plank hold');
  assert.equal(d.exercises.find((e) => e.name === 'Plank').reps, '45 sec');
  assert.ok(questions.some((q) => q.key === 'reps'), 'asks for missing reps');
});

test('"march 3 x 12" is the glute bridge march, not 3 March; called/beginner/strength', () => {
  const { draft: d, questions } = draft('called Leg Day Burner. beginner strength session. glute bridge march 3 x 12, single leg romanian deadlift 8 each leg, barbell front squat 5 by 5 rest 90 seconds');
  assert.equal(d.title, 'Leg Day Burner');
  assert.equal(d.date, '');
  assert.equal(d.level, 'Beginner');
  assert.deepEqual(d.exercises.map(nameOf), ['Glute bridge march', 'Single-leg Romanian deadlift', 'Barbell front squat']);
  assert.deepEqual(questions.map((q) => q.key).sort(), ['club', 'date', 'time']);
});

test('remembers known club names, and copes with nothing said', () => {
  assert.equal(draft('at apex studio woodmead today, 10 burpees', ['Apex Studio Woodmead']).draft.club, 'Apex Studio Woodmead');
  const { questions } = draft('');
  assert.equal(questions[0].key, 'empty');
  assert.deepEqual(draft('it was a good one').questions.slice(0, 3).map((q) => q.key), ['club', 'time', 'date']);
});

test('class details and playlist rules', () => {
  const base = { id: 1, title: 'X', exercises: [{ name: 'Squat' }] };
  const ok = cleanWorkout({ ...base, date: '2026-11-20', time: '06:00', club: 'Virgin Active Sandton', playlist: ['https://youtube.com/playlist?list=PL1', { url: 'https://youtu.be/abc', title: 'Mix' }] });
  assert.deepEqual([ok.date, ok.time, ok.club], ['2026-11-20', '06:00', 'Virgin Active Sandton']);
  assert.deepEqual(ok.playlist, [{ url: 'https://youtube.com/playlist?list=PL1', title: '' }, { url: 'https://youtu.be/abc', title: 'Mix' }]);
  assert.throws(() => cleanWorkout({ ...base, date: '2026-02-30' }), /not a real date/);
  assert.throws(() => cleanWorkout({ ...base, time: '25:00' }), /06:00/);
  assert.throws(() => cleanPlaylist(['https://evil.example.com/x']), /YouTube/);
  // links as people paste them on a phone are cleaned up
  assert.equal(cleanPlaylist(['http://youtube.com/x'])[0].url, 'https://youtube.com/x');
  assert.equal(cleanPlaylist(['youtube.com/playlist?list=PL2'])[0].url, 'https://youtube.com/playlist?list=PL2');
  assert.equal(cleanPlaylist(['www.youtube.com/watch?v=abc&list=PL3'])[0].url, 'https://www.youtube.com/watch?v=abc&list=PL3');
  assert.equal(cleanPlaylist(['Check out this playlist on YouTube: https://youtube.com/playlist?list=PL4&si=xyz'])[0].url, 'https://youtube.com/playlist?list=PL4&si=xyz');
  assert.equal(cleanPlaylist([' https://youtu.be/abc?si=1 '])[0].url, 'https://youtu.be/abc?si=1');
  assert.equal(cleanPlaylist(['https://music.youtube.com/playlist?list=PL5'])[0].url, 'https://music.youtube.com/playlist?list=PL5');
  assert.equal(cleanPlaylist(['https://M.YouTube.com/watch?v=x'])[0].url, 'https://M.YouTube.com/watch?v=x');
  assert.throws(() => cleanPlaylist(['spotify.com/playlist/1']), /YouTube/);
  assert.throws(() => cleanPlaylist(['javascript:alert(1)']), /valid|YouTube/);
  assert.deepEqual(cleanWorkout(base).playlist, []);
});

test('class types, short club names and the class timer', () => {
  const clubs = ['Virgin Active Rosebank', 'Virgin Active Melrose Arch'];
  const types = ['Grid', 'Lift Club', 'Hyrox'];
  const opts = { library, clubs, types, today: '2026-11-20' };
  let r = draftWorkout('Lift club at Melrose this morning, 6am. 5 sets of 5 barbell back squats.', opts);
  assert.equal(r.draft.category, 'Lift Club');
  assert.equal(r.draft.club, 'Virgin Active Melrose Arch', '"Melrose" is enough');
  assert.equal(r.draft.time, '06:00');
  assert.ok(!r.draft.exercises.some((e) => /club/i.test(e.name || '')), 'the class type is not read as an exercise');
  r = draftWorkout('Grid at Rosebank 5:30am. 4 rounds, 40 on 20 off, rest 1 minute between rounds: kettlebell swings, burpees.', opts);
  assert.equal(r.draft.category, 'Grid');
  assert.equal(r.draft.club, 'Virgin Active Rosebank');
  assert.deepEqual(r.draft.timer, { type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 4, round_rest_sec: 60 });
  assert.deepEqual(draftWorkout('20 minute AMRAP: 10 burpees, 15 air squats', opts).draft.timer, { type: 'amrap', minutes: 20 });
  assert.deepEqual(draftWorkout('EMOM for 12 minutes: 10 kettlebell swings, 8 push-ups', opts).draft.timer, { type: 'emom', minutes: 12 });
  r = draftWorkout('E2MOM x 6 sets: chest press 8 reps, upright row 12 reps', opts);
  assert.deepEqual(r.draft.timer, { type: 'emom', work_sec: 120, minutes: 12 });
  assert.ok(r.draft.exercises.every((e) => !/mom/i.test(e.name || '')), 'E2MOM is the timer, not an exercise');
  assert.deepEqual(r.draft.exercises.map((e) => e.sets), ['6', '6']);
  assert.deepEqual(draftWorkout('E3MOM for 15 minutes: 15 kettlebell swings', opts).draft.timer, { type: 'emom', work_sec: 180, minutes: 15 });
  assert.equal(draftWorkout('Tabata burpees', opts).draft.timer.type, 'tabata');
  assert.equal(draftWorkout('10 burpees', opts).draft.timer, null);
});

test('notes: one exercise per line, bullets and numbering, "40/20 x 4" timer', () => {
  const notes = [
    'Hyrox Wednesday 18:30 Melrose',
    'Timer: 40/20 x 4',
    '',
    '1. Kettlebell swings',
    '2. Goblet squats',
    '- 12 push-ups',
    '• Mountain climbers',
  ].join('\n');
  const { draft } = draftWorkout(notes, { library, clubs: ['Virgin Active Rosebank', 'Virgin Active Melrose Arch'], types: ['Hyrox', 'Grid'], today: '2026-11-20' });
  assert.equal(draft.category, 'Hyrox');
  assert.equal(draft.club, 'Virgin Active Melrose Arch');
  assert.equal(draft.time, '18:30');
  assert.equal(draft.date, '2026-11-18', 'last Wednesday');
  assert.deepEqual(draft.timer, { type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 4, round_rest_sec: '' });
  assert.equal(draft.exercises.length, 4, JSON.stringify(draft.exercises));
  assert.equal(draft.exercises[2].reps, '12');
  assert.equal(draft.exercises[0].sets, '4');
});

test('words that only fit one exercise together are matched; ambiguous ones ask', () => {
  const { draft: d, questions } = draft('barbell front squat, lateral raises, kettlebell cleans, hang cleans, dumbbell rows, rows');
  assert.deepEqual(d.exercises.slice(0, 5).map(nameOf), ['Barbell front squat', 'Lateral raise', 'Kettlebell clean', 'Hang clean', 'Dumbbell bent-over row']);
  const rows = questions.find((q) => q.key === 'match' && d.exercises[q.index].name === 'Rows');
  assert.ok(rows && rows.options.some((o) => o.name === 'Barbell bent-over row') && rows.options.some((o) => o.name === 'Kettlebell single-arm row'), 'rows: asks which row');
  const fs2 = draft('front squat 5 x 5').questions.find((q) => q.key === 'match');
  assert.ok(fs2 && ['Barbell front squat', 'Dumbbell front squat'].every((n) => fs2.options.some((o) => o.name === n)), 'front squat: asks barbell or dumbbell');
});

test('the plank, side plank, glute bridge and reverse lunge go to the right exercise', () => {
  const { draft: d } = draft('side plank 30 sec, glute bridge 15, reverse lunges 10 each side, forearm plank 1 min, side plank hip dips 10 each side');
  assert.deepEqual(d.exercises.map(nameOf), ['Side plank', 'Glute bridge', 'Reverse lunge', 'Forearm plank', 'Side plank hip dip']);
  assert.equal(d.exercises[2].reps, '10 each side');
  const { draft: p, questions } = draft('plank 45 seconds');
  assert.equal(nameOf(p.exercises[0]), 'own: Plank', 'a plain "plank" is not guessed');
  assert.ok(['Side plank', 'Forearm plank', 'High plank hold'].every((n) => questions.find((q) => q.key === 'match').options.some((o) => o.name === n)), 'it offers the planks');
});

test('clean and press, skater jumps, side plank dips, hammer curls, Arnold press, woodchoppers', () => {
  const { draft: d } = draft('kettlebell high pulls 10, KB clean & press 8 each side, skater jumps 20, hammer curls 12, arnold press 10, side plank dips 10 each side, woodchoppers 15, kettlebell cleans 6');
  assert.deepEqual(d.exercises.map(nameOf), ['Kettlebell high pull', 'Kettlebell clean and press', 'Lateral skater bound', 'Hammer curl', 'Arnold press', 'Side plank hip dip', 'Woodchopper', 'Kettlebell clean']);
  assert.equal(d.exercises[1].reps, '8 each side');
});

test('HYROX and the new exercises: rowing, wall balls, sandbag lunges, burpee broad jumps, ski', () => {
  const { draft: d } = draft('row 500 metres, wall balls 20, sandbag lunges 20 metres, burpee broad jumps 10, sit ups 20, wall sit 45 sec, devil press 8, bulgarian split squats 8 each leg, dumbbell rows 10, ski 500 m');
  assert.deepEqual(d.exercises.slice(0, 9).map(nameOf), ['Rowing', 'Wall ball', 'Sandbag walking lunge', 'Burpee broad jump', 'Sit-up', 'Wall sit', 'Dumbbell devil press', 'Bulgarian split squat', 'Dumbbell bent-over row']);
  assert.equal(d.exercises[0].reps, '500 m');
});

test('how the class ran is not a club or an exercise: per exercise, rest in between, after 6 exercises', () => {
  const clubs = ['Virgin Active Rosebank', 'Virgin Active Melrose Arch'];
  // exactly what the phone heard for the Monday 06:30 Grid class ("each" heard as "H")
  const heard = draft('We worked 2 rounds of 2 min per exercise, 10 sec rest in between H exercise is. After 6 exercise is aid more cardiovasculates exercises 8 sec. This 2 rounds.', clubs);
  assert.equal(heard.draft.club, '', '"in between each exercise" is not a club');
  assert.deepEqual(heard.draft.exercises, [], 'no exercises made out of "we worked", "per exercise" or "this"');
  assert.match(heard.draft.description, /^2 rounds, 2 minutes per exercise, 10 seconds rest between exercises\. After 6 exercise/);
  assert.deepEqual(heard.draft.timer, { type: 'intervals', work_sec: 120, rest_sec: 10, rounds: 2, round_rest_sec: '' });
  assert.ok(heard.questions.some((q) => q.key === 'none'), 'asks for the exercises');

  const { draft: d, questions } = draft('Monday at Rosebank 6:30. 2 rounds, 2 minutes per exercise, 10 seconds rest in between each exercise: kettlebell swings, goblet squats, burpees, push ups, wall balls, rowing. After 6 exercises we did a 1 minute cardio burst.', clubs);
  assert.equal(d.club, 'Virgin Active Rosebank');
  assert.deepEqual(d.exercises.map(nameOf), ['Kettlebell swing', 'Goblet squat', 'Burpee', 'Push-up', 'Wall ball', 'Rowing']);
  assert.ok(d.exercises.every((e) => e.sets === '2' && e.reps === '2 min' && e.rest_sec === 10));
  assert.equal(d.description, '2 rounds, 2 minutes per exercise, 10 seconds rest between exercises. After 6 exercises we did a 1 minute cardio burst.');
  assert.ok(!questions.some((q) => q.key === 'match'));

  assert.equal(draft('rest in between each exercise was 10 seconds, kettlebell swings 2 minutes').draft.description, '10 seconds rest between exercises.');
  assert.deepEqual(draft('We did it in pairs, 10 burpees, 12 lunges').draft.exercises.map(nameOf).slice(0, 1), ['Burpee']);
  assert.equal(draft('Class in the studio, 10 burpees').draft.club, 'Studio', 'a real place still counts');
});

test('side planks: forearm, high, and hip dips', () => {
  const { draft: d } = draft('side plank 30 seconds, side high plank 30 seconds, side plank dips 10 each side');
  assert.deepEqual(d.exercises.map(nameOf), ['Side plank', 'Side high plank', 'Side plank hip dip']);
});

test('cleans: kettlebell, barbell, single-hand dumbbell, hang; a plain "cleans" asks', () => {
  const { draft: d, questions } = draft('kettlebell cleans 6, barbell cleans 5, dumbbell cleans 8 each side, hang cleans 5, cleans 10');
  assert.deepEqual(d.exercises.map(nameOf), ['Kettlebell clean', 'Barbell clean', 'Dumbbell clean (single hand)', 'Hang clean', 'own: Cleans']);
  assert.ok(questions.find((q) => q.key === 'match' && q.index === 4).options.some((o) => o.name === 'Barbell clean'));
});

test('"around the world" is the halo', () => {
  assert.deepEqual(draft('kettlebell around the world 10 each way, halos 8').draft.exercises.map(nameOf), ['Halo', 'Halo']);
});

test('a programme sheet in blocks: each block gets its own timing and its exercises', () => {
  const sheet = `Wednesday Split Squat lift club
Warm up:
Mobility x 5 mins
Focus on moves for the quads, ankles, glutes and lower back, 30-60s each move
Part of the warm up: 2 x empty bar sets
*Option: use plates to elevate rear foot or bench.
A) Every 2.30 x 4
Bulgarian split squat 8 each side, 7es, 6es, 5es
RPE: 6-8/10
*Regress to regular Split squat
B) E2mom x 4
DB/KB FRONT Squat x 5
Sumo Deadlift x 10
C) 40:20 x 6
1. S/A DB or KB Farmer Hold
2. S/A DB or KB Farmer Hold`;
  const { draft: d, questions } = draftWorkout(sheet, { library, clubs: [], types: ['Lift Club'], today: '2026-12-09' });
  assert.equal(d.title, 'Split Squat');
  assert.equal(d.category, 'Lift Club');
  assert.deepEqual(d.exercises.map(nameOf), ['Bulgarian split squat', 'Dumbbell front squat', 'Barbell sumo deadlift', 'Single-arm farmer hold', 'Single-arm farmer hold']);
  assert.deepEqual(d.exercises.map((e) => [e.sets, e.reps]), [['4', '8 each side'], ['4', '5'], ['4', '10'], ['6', '40 sec'], ['6', '40 sec']]);
  assert.match(d.exercises[0].cues, /RPE: 6-8\/10\. Regress to regular Split squat\./);
  assert.deepEqual(d.timer, { type: 'blocks', blocks: [
    { kind: 'work', name: 'Warm up', sec: 300, rounds: 1, rest_sec: 0, exercises: [], mode: 'together' },
    { kind: 'work', name: 'A', sec: 150, rounds: 4, rest_sec: 0, exercises: [1], mode: 'together' },
    { kind: 'work', name: 'B', sec: 120, rounds: 4, rest_sec: 0, exercises: [2, 3], mode: 'together' },
    { kind: 'work', name: 'C', sec: 40, rounds: 6, rest_sec: 20, exercises: [4, 5], mode: 'turns' }] });
  assert.match(d.description, /^Warm up: Mobility x 5 mins\. Focus on moves .* 2 x empty bar sets\. Option: use plates to elevate rear foot or bench\.$/);
  assert.deepEqual(questions.map((q) => q.key).sort(), ['club', 'time']);
  cleanWorkout({ id: 1, ...d }); // the drafted timer passes the save check

  // "Block A" on its own line with the timing underneath; set-by-set reps become the range and the notes
  const bench = draftWorkout('Block A\nE2mom x 6 Sets\n• Chest Press\nSet 1 - Empty Bar Set\nSet 2 - 8 Reps @ 70%\nSet 3 & 4 - 7 Reps @ 75%\nSet 5 & 6 - 6 Reps @ 80%\n\nBlock B\nE2mom x 6 Sets\n• Upright Row x 12 Reps\n• Shoulder Press x 12 Reps', { library, clubs: [], types: [], today: '2026-12-08' }).draft;
  assert.deepEqual(bench.timer.blocks.map((b) => [b.name, b.sec, b.rounds, b.exercises]), [['A', 120, 6, [1]], ['B', 120, 6, [2, 3]]]);
  assert.equal(bench.exercises[0].reps, '6-8');
  assert.match(bench.exercises[0].cues, /Set 2 - 8 Reps @ 70%\. Set 3 & 4 - 7 Reps @ 75%/);
  assert.equal(bench.exercises[2].name, 'Overhead Press', 'no stray "x" in the name');

  // ordinary notes are not read as blocks
  assert.notEqual(draftWorkout('A quick one today: 10 burpees, 20 squats', { library, today: '2026-12-08' }).draft.timer?.type, 'blocks');
});
