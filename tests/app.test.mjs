import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanVaLink, cleanWorkouts, cleanClasses, cleanTimer, cleanMusic, cleanSocial, usedImages, cleanSettings, cleanDonate, cleanComments, cleanLibrary, checkLinks, validDay, DataError } from '../site/js/validate.js';
import { libraryIndex, resolveWorkout, searchLibrary, closeMatches, moveIndex, moveOfDay, msToSaMidnight } from '../site/js/common.js';
import { buildWorkoutPage, buildWorkoutsPage, fileName, manyFileName } from '../site/js/download.js';
import { classesOn, suggestClass, typeInfo, clubsOf, weekdayOf } from '../site/js/classes.js';
import { buildSegments, timerSummary, totalSeconds, blockLines, blockTitles, spokenFor, halfwayAt } from '../site/js/timer.js';
import { FORMATS, quickBlock } from '../site/js/formats.js';
import { workoutPlan } from '../site/js/plan.js';
import { autoKit, kitOf, noKit } from '../site/js/kit.js';
import { checkData } from '../tools/check-data.mjs';
import { SITE } from '../site/js/config.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const workout = (over = {}) => ({ id: 1, title: 'Legs', published: true, exercises: [{ name: 'Squat' }], ...over });

// ---------------------------------------------------------------- data rules
test('workouts: valid data passes and is tidied', () => {
  const out = cleanWorkouts({ workouts: [workout({ title: '  Legs  ', duration_min: '30', exercises: [{ name: 'Squat', rest_sec: '60', image: 'images/' + 'a'.repeat(32) + '.png' }] })] });
  assert.equal(out.workouts[0].title, 'Legs');
  assert.equal(out.workouts[0].duration_min, 30);
  assert.equal(out.workouts[0].exercises[0].rest_sec, 60);
});

test('workouts: bad data is refused with a clear message', () => {
  const bad = [
    [{ workouts: [workout({ title: '' })] }, /Title is required/],
    [{ workouts: [workout({ id: 0 })] }, /id/],
    [{ workouts: [workout(), workout()] }, /share id 1/],
    [{ workouts: [workout({ exercises: [{ name: '' }] })] }, /Exercise 1 name is required/],
    [{ workouts: [workout({ exercises: [{ name: 'A', image: '../secret.png' }] })] }, /not a valid picture/],
    [{ workouts: [workout({ exercises: [{ name: 'A', image: 'https://evil.example/x.png' }] })] }, /not a valid picture/],
    [{ workouts: [workout({ duration_min: 'abc' })] }, /Minutes/],
    [{ nope: [] }, /"workouts" list/],
  ];
  for (const [data, msg] of bad) assert.throws(() => cleanWorkouts(data), (e) => e instanceof DataError && msg.test(e.message), JSON.stringify(data));
});

test('class schedule: the coach\'s timetable loads, bad entries are refused', () => {
  const cls = cleanClasses(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/classes.json'), 'utf8')));
  assert.deepEqual(cls.weekly.map((c) => `${c.day} ${c.time} ${c.type} ${c.club.replace('Virgin Active ', '')}`), [
    '1 06:30 Grid Rosebank', '2 06:00 Lift Club Melrose Arch', '3 17:30 Lift Club Melrose Arch', '3 18:30 Hyrox Melrose Arch',
    '5 05:30 Grid Rosebank', '5 06:30 Grid Rosebank', '5 17:30 Grid Rosebank', '0 09:00 Grid Rosebank', '0 10:00 Hyrox Rosebank'], 'Breeze Kobola\'s weekly timetable');
  assert.ok(cls.types.every((t) => t.description), 'every class type has a short description');
  assert.ok(cls.weekly.every((c) => typeInfo(cls, c.type)), 'every timetable class has a known class type');
  assert.equal(cls.weekly[0].day, 1, 'Monday first');
  assert.deepEqual(clubsOf(cls), ['Virgin Active Melrose Arch', 'Virgin Active Rosebank']);
  const bad = [
    [{ weekly: [{ day: 7, time: '06:00', type: 'Grid', club: 'X' }] }, /day of the week/],
    [{ weekly: [{ day: 1, time: '6am', type: 'Grid', club: 'X' }] }, /06:00/],
    [{ extra: [{ date: '2026-02-30', time: '06:00', type: 'Grid', club: 'X' }] }, /real date/],
    [{ extra: [{ date: '2026-11-21', time: '06:00', type: '', club: 'X' }] }, /class type is required/],
    [{ types: [{ name: 'Grid' }, { name: 'grid' }] }, /twice/],
  ];
  for (const [data, msg] of bad) assert.throws(() => cleanClasses(data), msg, JSON.stringify(data));
  assert.deepEqual(cleanClasses(undefined), { version: 1, types: [], weekly: [], extra: [], cancelled: [], away: [] });
  assert.equal(validDay('2026-11-20'), true);
  assert.equal(validDay('2026-13-01'), false);
});

test('class schedule: several classes a day, ad hoc classes, and pre-filling the next workout', () => {
  const cls = cleanClasses({
    types: [{ name: 'Grid', description: 'HIIT' }],
    weekly: [{ day: 5, time: '05:30', type: 'Grid', club: 'Rosebank' }, { day: 5, time: '17:30', type: 'Grid', club: 'Rosebank' }, { day: 5, time: '06:30', type: 'Grid', club: 'Rosebank' }],
    extra: [{ date: '2026-11-20', time: '12:00', type: 'Hyrox', club: 'Melrose' }, { date: '2026-11-21', time: '08:00', type: 'Rumble', club: 'Melrose' }],
  });
  assert.equal(weekdayOf('2026-11-20'), 5, '20 Nov 2026 is a Friday');
  assert.deepEqual(classesOn(cls, '2026-11-20').map((c) => `${c.time} ${c.type}${c.adhoc ? ' (ad hoc)' : ''}`), ['05:30 Grid', '06:30 Grid', '12:00 Hyrox (ad hoc)', '17:30 Grid']);
  assert.deepEqual(classesOn(cls, '2026-11-21').map((c) => c.type), ['Rumble']);
  // 13:00 on Friday: the 12:00 class is the latest one that has started
  const now = { date: '2026-11-20', time: '13:00' };
  assert.equal(suggestClass(cls, [], now).time, '12:00');
  // once it is in the library, the one before it is suggested, and so on
  const done = [{ id: 1, date: '2026-11-20', time: '12:00', club: 'Melrose' }];
  assert.equal(suggestClass(cls, done, now).time, '06:30');
  assert.equal(suggestClass(cls, done, now, 1).time, '12:00', 'editing workout 1 itself does not count');
  // early morning before any class: falls back to the previous days, then to today's first class
  assert.equal(suggestClass(cls, [], { date: '2026-11-20', time: '05:00' }).time, '05:30', 'nothing started yet: today\'s first class');
  assert.equal(suggestClass(cls, [], { date: '2026-11-25', time: '09:00' }), null, 'no classes nearby: nothing pre-filled');
  assert.equal(suggestClass(cls, [], { date: '2026-11-21', time: '05:00' }).time, '17:30');
});

test('class timer: settings are checked, and the sequence members run is right', () => {
  assert.deepEqual(cleanTimer(undefined), { type: '' });
  assert.throws(() => cleanTimer({ type: 'intervals' }), /seconds of work/);
  assert.throws(() => cleanTimer({ type: 'amrap' }), /minutes/);
  assert.throws(() => cleanTimer({ type: 'boom' }), /timer type/);
  assert.throws(() => cleanTimer({ type: 'tabata', image: '../x.png' }), /picture/);
  const t = cleanTimer({ type: 'intervals', work_sec: '40', rest_sec: '20', rounds: '2', round_rest_sec: '60' });
  const segs = buildSegments(t, ['Swing', 'Squat']);
  assert.deepEqual(segs.map((x) => `${x.phase}:${x.sec}:${x.label}`), [
    'prep:10:Get ready', 'work:40:Swing', 'rest:20:Rest', 'work:40:Squat', 'rest:60:Rest between rounds', 'work:40:Swing', 'rest:20:Rest', 'work:40:Squat']);
  assert.equal(segs[0].next, 'Swing');
  assert.equal(totalSeconds(segs), 260);
  assert.match(timerSummary(t), /2 rounds · 40 sec on \/ 20 sec off · 1 min rest between rounds/);
  const station = buildSegments({ ...t, order: 'station', round_rest_sec: null }, ['A', 'B']).filter((x) => x.phase === 'work').map((x) => x.label);
  assert.deepEqual(station, ['A', 'A', 'B', 'B'], 'station by station');
  assert.equal(buildSegments({ type: 'tabata' }, ['Burpee']).filter((x) => x.phase === 'work').length, 8, 'Tabata is 8 rounds by default');
  assert.deepEqual(buildSegments({ type: 'emom', minutes: 3 }, ['A', 'B']).filter((x) => x.phase === 'work').map((x) => `${x.sec}${x.label}`), ['60A', '60B', '60A']);
  assert.equal(totalSeconds(buildSegments({ type: 'amrap', minutes: 20 }, ['A'])), 1200);
  assert.equal(buildSegments({ type: 'fortime' }, ['A'])[1].countUp, true);
  assert.deepEqual(buildSegments({ type: '' }, ['A']), []);
  // pictures for the class: several allowed, real picture files only, up to 20
  const pic = (c) => `images/${c.repeat(32)}.png`;
  const withPhotos = cleanWorkouts({ workouts: [workout({ photos: [{ image: pic('e'), caption: ' Whiteboard ' }, { image: pic('f') }] })] });
  assert.deepEqual(withPhotos.workouts[0].photos, [{ image: pic('e'), caption: 'Whiteboard' }, { image: pic('f'), caption: '' }]);
  assert.ok(usedImages(withPhotos, { exercises: [] }).has(pic('f')), 'class pictures are never deleted by a save');
  assert.throws(() => cleanWorkouts({ workouts: [workout({ photos: [{ image: 'https://evil.example/x.png' }] })] }), /not a valid picture/);
  assert.throws(() => cleanWorkouts({ workouts: [workout({ photos: Array(21).fill({ image: pic('e') }) })] }), /up to 20/);
  // a timer picture counts as used, so saving never deletes it
  const ws = cleanWorkouts({ workouts: [workout({ timer: { type: '', image: `images/${'d'.repeat(32)}.png` } })] });
  assert.ok(usedImages(ws, { exercises: [] }).has(`images/${'d'.repeat(32)}.png`));
});

test('music for the day: YouTube links only, empty switches it off', () => {
  assert.deepEqual(cleanMusic({ url: 'https://www.youtube.com/playlist?list=PLx', title: ' Friday mix ' }), { url: 'https://www.youtube.com/playlist?list=PLx', title: 'Friday mix' });
  assert.deepEqual(cleanMusic({}), { url: '', title: '' });
  assert.throws(() => cleanMusic({ url: 'https://evil.example/x' }), /YouTube link/);
  assert.throws(() => cleanMusic({ url: 'javascript:alert(1)' }), /valid web address|YouTube/);
  assert.deepEqual(cleanSettings({}).music, { url: '', title: '' });
});

test('comments go to Facebook and Instagram; classes can say which studio', () => {
  assert.deepEqual(cleanSocial({}), { facebook: '', instagram: '' });
  assert.deepEqual(cleanSocial({ facebook: 'https://www.facebook.com/apex', instagram: 'https://www.instagram.com/apex' }), { facebook: 'https://www.facebook.com/apex', instagram: 'https://www.instagram.com/apex' });
  assert.throws(() => cleanSocial({ facebook: 'https://evil.example/apex' }), /facebook.com/);
  assert.equal(cleanSocial({ instagram: 'instagram.com/apex' }).instagram, 'https://instagram.com/apex', 'pasted without https is fine');
  assert.equal(cleanSocial({ facebook: 'http://www.facebook.com/apex' }).facebook, 'https://www.facebook.com/apex');
  assert.deepEqual(cleanSettings({}).social, { facebook: '', instagram: '' });
  const cls = cleanClasses({ weekly: [{ day: 1, time: '06:30', type: 'Grid', club: 'Virgin Active Rosebank', place: 'GRID studio' }] });
  assert.equal(cls.weekly[0].place, 'GRID studio');
  const real = cleanClasses(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/classes.json'), 'utf8')));
  assert.deepEqual(real.types.map((t) => t.name), ['Grid', 'Lift Club', 'Hyrox'], 'only the classes Breeze Kobola teaches');
});

test('the app can be installed; there is no coach app any more', () => {
  const member = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/manifest.webmanifest'), 'utf8'));
  assert.equal(member.name, 'Apex Training');
  for (const i of member.icons) assert.ok(fs.existsSync(path.join(ROOT, 'site', i.src)), i.src);
  for (const f of ['admin.html', 'admin.webmanifest', 'js/admin.js', 'js/github.js']) assert.ok(!fs.existsSync(path.join(ROOT, 'site', f)), `${f} is gone`);
});

test('donations and comments settings', () => {
  assert.deepEqual(cleanDonate({ url: 'https://pay.example.com/me', amounts: [100, 20, 20] }).amounts, [20, 100]);
  assert.throws(() => cleanDonate({ url: 'http://pay.example.com' }), /https/);
  assert.throws(() => cleanDonate({ url: 'javascript:alert(1)' }), /https|valid/);
  assert.throws(() => cleanDonate({ url: 'https://a:b@pay.example.com' }), /username/);
  assert.throws(() => cleanDonate({ url: 'https://x.example', amount_url: 'https://x.example?a=5' }), /\{amount\}/);
  assert.throws(() => cleanComments({ enabled: true }), /fill in/);
  assert.throws(() => cleanComments({ repo_id: 'R_x" onload="x' }), /looks wrong/);
  assert.equal(cleanSettings({}).comments.enabled, false);
});

test('exercise library: the coach\'s 265 exercises load, with equipment groups and sources', () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  assert.equal(lib.exercises.length, 281);
  assert.equal(new Set(lib.exercises.map((e) => e.id)).size, 281);
  for (let id = 1; id <= 97; id++) {
    const x = lib.exercises.find((e) => e.id === id);
    assert.ok(x.image && x.movement && x.image_cue, `exercise ${id} has a picture, movement and image cue`);
  }
  const count = (q) => lib.exercises.filter((x) => x.equipment === q).length;
  assert.deepEqual(lib.equipment.map((q) => q.name), ['Warm-up stretches', 'Kettlebell', 'Dumbbell', 'Light barbell', 'Skillmill', 'SkiErg', 'Assault bike', 'Rower', 'Sandbag', 'Medicine ball',
    'Weight plate', 'Sled', 'Battle rope', 'Resistance band', 'Skipping rope', 'Box or step', 'Pull-up bar or rack', 'Mat and bodyweight', 'Cool-down stretches']);
  assert.deepEqual(lib.equipment.map((q) => count(q.name)), [26, 33, 57, 24, 9, 5, 4, 2, 3, 4, 4, 2, 2, 4, 2, 5, 2, 64, 29]);
  assert.equal(lib.exercises[0].name, 'Kettlebell swing');
  assert.ok(!lib.exercises.some((e) => /around-the-world/i.test(e.name)), 'around the world is the Halo, not a second exercise');
  assert.equal(lib.exercises.at(-1).name, 'Kneeling toe stretch');
  for (const id of [1, 2, 12, 17, 26, 28, 31, 42, 43, 48, 49, 51, 72, 80, 89, 90, 91, 92, 40, 45, 50, 55, 93, 94, 95, 96, 97, 5, 7, 9, 10, 11, 32, 33, 34, 35, 36, 37, 38, 39, 41, 62, 64, 66, 68, 69, 44, 65, 76, 85, 110, 151, 78, 79, 81, 83, 84, 56, 57, 67, 74, 75, 46, 47, 52, 53, 54, 20, 21, 22, 23, 24, 25, 27, 29, 30, 58, 59, 60, 61, 63, 70, 71, 73, 86, 87, 88, 3, 4, 6, 8, 13, 14, 15, 16, 18, 19, 77, 82, 145, 146, 147, 148, 149, 150, 98, 99, 100, 101, 102, 103, 105, 106, 107, 108, 109, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144]) assert.match(lib.exercises.find((e) => e.id === id).image, /\.webp$/, `exercise ${id} has its moving demo`);
  for (const x of lib.exercises.filter((e) => e.image)) assert.ok(fs.existsSync(path.join(ROOT, 'site', x.image)), `${x.name}: picture file exists`);
  const waiting = lib.exercises.filter((e) => / stretches$/.test(e.equipment) && !e.image).map((e) => e.name); // stretches still waiting for their demos; until then their pages show the written steps
  assert.equal(waiting.length, 0);
  assert.deepEqual(lib.exercises.filter((e) => !e.image).map((e) => e.name), waiting, 'every other exercise has a picture');
  assert.deepEqual(lib.exercises.filter((e) => !/\.webp$/.test(e.image)).map((e) => e.name), waiting, 'every other exercise has a moving demo');
  assert.ok(lib.exercises.every((x) => x.movement && x.image_cue), 'every exercise has a movement and an image cue');
  assert.ok(lib.exercises.every((x) => x.summary && x.summary.length <= 200), 'every exercise has a short description');
  assert.ok(lib.exercises.every((x) => x.key_points.length >= 2 && x.key_points.every((k) => k.length <= 150)), 'every exercise has short key points');
  assert.deepEqual(cleanLibrary({ exercises: [{ id: 1, name: 'A', key_points: 'Hips back\n\nChest up ' }] }).exercises[0].key_points, ['Hips back', 'Chest up']);
  assert.throws(() => cleanLibrary({ exercises: [{ id: 1, name: 'A', key_points: ['a', 'b', 'c', 'd', 'e', 'f'] }] }), /up to 5 key points/);
  assert.match(lib.guide.image_rules, /same adult athlete/);
  assert.ok(lib.equipment.find((q) => q.name === 'Skillmill').note.includes('Stop the belt'));
});

test('exercise library: bad entries are refused', () => {
  const ok = { id: 1, name: 'Swing', equipment: 'Kettlebell', movement: 'm', image_cue: 'c' };
  assert.throws(() => cleanLibrary({ exercises: [{ ...ok, name: '' }] }), /name is required/);
  assert.throws(() => cleanLibrary({ exercises: [ok, ok] }), /share id 1/);
  assert.throws(() => cleanLibrary({ exercises: [{ ...ok, image: '../x.png' }] }), /not a valid picture/);
  assert.throws(() => cleanLibrary({ exercises: [{ ...ok, sources: [{ title: 'x', url: 'http://insecure.example' }] }] }), /https/);
  assert.throws(() => cleanLibrary({ exercises: [{ ...ok, movement: 'x'.repeat(2001) }] }), /too long/);
});

test('workouts link to library exercises; broken links are refused', () => {
  const lib = cleanLibrary({ exercises: [{ id: 7, name: 'Bird-dog', equipment: 'Mat and bodyweight', movement: 'Begin on hands and knees.', image_cue: 'c', image: 'images/' + 'c'.repeat(32) + '.png' }] });
  const ws = cleanWorkouts({ workouts: [workout({ exercises: [{ library_id: 7, sets: '3', reps: '8', cues: 'Slow' }] })] });
  assert.equal(ws.workouts[0].exercises[0].name, '', 'name comes from the library');
  checkLinks(ws, lib);
  const shown = resolveWorkout(ws.workouts[0], libraryIndex(lib)).exercises[0];
  assert.equal(shown.name, 'Bird-dog');
  assert.equal(shown.image, 'images/' + 'c'.repeat(32) + '.png');
  assert.equal(shown.movement, 'Begin on hands and knees.');
  assert.equal(shown.cues, 'Slow', 'workout notes kept');
  const broken = cleanWorkouts({ workouts: [workout({ exercises: [{ library_id: 99 }] })] });
  assert.throws(() => checkLinks(broken, lib), /no longer exists/);
  assert.throws(() => cleanWorkouts({ workouts: [workout({ exercises: [{ sets: '3' }] })] }), /name is required/, 'a one-off exercise still needs a name');
});

test('download: one self-contained page, text escaped, only real pictures embedded', async () => {
  const w = { photos: [{ image: 'images/a.png', caption: 'Whiteboard' }, { image: 'images/b.png', caption: 'Bad' }], title: 'Legs <b>day</b>', category: 'Grid', about: 'Short, hard intervals.', date: '2026-11-20', time: '06:30', timer: { type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 4, notes: 'Use the gym clock' }, exercises: [{ name: 'Squat', sets: '3', reps: '10', rest_sec: 60, image: 'images/a.png' }, { name: 'Hack', image: 'images/b.png' }] };
  const html = await buildWorkoutPage(w, 'Apex Training', async (p) => (p === 'images/a.png' ? `data:image/png;base64,${PNG.toString('base64')}` : 'javascript:alert(1)'));
  assert.match(html, /Legs &lt;b&gt;day&lt;\/b&gt;/);
  assert.equal((html.match(/<img /g) || []).length, 2, 'non-image data is never embedded (1 class picture + 1 exercise picture)');
  assert.match(html, /<figcaption>Whiteboard<\/figcaption>/);
  assert.match(html, /<dt>Sets<\/dt><dd>3<\/dd>.*<dt>Reps<\/dt><dd>10<\/dd>.*<dt>Rest<\/dt><dd>1 min<\/dd>/, 'sets, reps and rest are labelled separately');
  assert.match(html, /<dt>Workout type<\/dt><dd>Grid<\/dd>/);
  assert.match(html, /<dt>Work<\/dt><dd>40 sec<\/dd>.*<dt>Rounds<\/dt><dd>4<\/dd>/);
  assert.match(html, /About Grid:<\/b> Short, hard intervals\./);
  assert.match(html, /Timer:<\/b> 4 rounds · 40 sec on \/ 20 sec off · Use the gym clock/);
  assert.doesNotMatch(html, /Workout of the day/);
  assert.equal(fileName(w), 'legs-b-day-b-2026-11-20-0630.html');
  assert.equal(fileName({ title: '' }), 'workout.html');
});

// ---------------------------------------------------------------- the site itself
const siteFiles = (dir = path.join(ROOT, 'site')) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? siteFiles(p) : [p];
});

test('site works under a sub-path (GitHub Pages): no absolute links', () => {
  for (const f of siteFiles().filter((x) => /\.(html|js|webmanifest|css)$/.test(x))) {
    const s = fs.readFileSync(f, 'utf8');
    const abs = [...s.matchAll(/(?:href|src)=["'](\/[^/"'][^"']*)["']/g), ...s.matchAll(/"(?:start_url|scope|src)":\s*"(\/[^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(abs, [], `${path.relative(ROOT, f)} has absolute paths`);
  }
});

test('pages carry a security policy', () => {
  for (const page of ['index.html']) {
    const s = fs.readFileSync(path.join(ROOT, 'site', page), 'utf8');
    assert.match(s, /http-equiv="Content-Security-Policy"/, page);
    assert.match(s, /object-src 'none'/, page);
  }
  // the app talks only to its own site and the visit counter it names in config.js: nothing is sent anywhere else
  const connect = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8').match(/connect-src ([^;]+);/)[1];
  const counter = fs.readFileSync(path.join(ROOT, 'site/js/config.js'), 'utf8').match(/counter: '([^']*)'/)[1];
  assert.equal(connect, counter ? `'self' ${counter}` : "'self'");
});

test('published data passes the same check the deploy runs', () => {
  const r = checkData();
  assert.ok(r.workouts >= 0);
});

test('Apex Training stands alone: no file mentions betting', () => {
  const all = [...siteFiles(), ...['README.md', 'package.json'].map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f)),
    ...fs.readdirSync(path.join(ROOT, 'docs')).map((f) => path.join(ROOT, 'docs', f))];
  const banned = /\b(bets?|betting|bettor|sportsbook|wager\w*|odds|breezy\s?bets|apex\s?bets|casino|gambl\w*)\b/i;
  for (const f of all.filter((x) => /\.(html|js|css|json|md|webmanifest)$/.test(x))) {
    const m = fs.readFileSync(f, 'utf8').match(banned);
    assert.equal(m, null, `${path.relative(ROOT, f)} mentions "${m?.[0]}"`);
  }
});

test('coach: searching the library to add an exercise', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'data', 'exercises.json'), 'utf8')).exercises;
  const names = (q, g) => searchLibrary(lib, q, g).map((x) => x.name);
  assert.deepEqual(names('swing'), ['Kettlebell swing', 'Single-arm kettlebell swing', 'Kettlebell swing step-in', 'Leg swings front to back', 'Leg swings side to side', 'Arm swings open and hug'], 'kettlebell swings first, then the warm-up swings');
  assert.deepEqual(names('KB Swings').sort(), names('swing').slice(0, 3).sort(), 'KB means the kettlebell swings only');
  assert.equal(names('push-ups')[0], 'Push-up');
  assert.equal(names('push up')[0], 'Push-up');
  assert.equal(names('burpees')[0], 'Burpee', 'the exact name comes first');
  assert.equal(names('halo')[0], 'Halo');
  assert.ok(names('db press').every((n) => /dumbbell|arnold/i.test(n)), names('db press').join());
  assert.ok(names('lunges').length >= 5);
  assert.deepEqual(names('zzz'), []);
  assert.equal(names('', 'Sandbag').length, 3, 'a group on its own lists the group');
  const barbell = searchLibrary(lib, 'clean', 'Light barbell');
  assert.ok(barbell.length >= 2 && barbell.every((x) => x.equipment === 'Light barbell' && /clean/i.test(x.name)), barbell.map((x) => x.name).join());
  assert.equal(names('').length, lib.length);
});

test('library search: other names coaches use, words run together, and close matches when it is not there', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'data', 'exercises.json'), 'utf8')).exercises;
  const names = (q) => searchLibrary(lib, q).map((x) => x.name);
  assert.ok(names('shoulder press').length >= 3 && names('shoulder press').every((n) => /overhead press|shoulder press/i.test(n)), names('shoulder press').join());
  assert.deepEqual(names('military press'), names('shoulder press'));
  assert.deepEqual(names('chest press').slice(0, 2), ['Dumbbell chest press', 'Barbell bench press']);
  assert.deepEqual(names('bench press').slice(0, 3), ['Barbell bench press', 'Incline bench press', 'Dumbbell chest press']);
  assert.equal(names('press ups')[0], 'Push-up');
  assert.equal(names('pushups')[0], 'Push-up');
  assert.equal(names('situps')[0], 'Sit-up');
  assert.equal(names('deadbug')[0], 'Dead bug');
  assert.ok(names('rdl').every((n) => /romanian deadlift/i.test(n)) && names('rdl').length >= 3);
  assert.equal(names('star jumps')[0], 'Star jump'); // its own exercise now, not another name for the jumping jack
  assert.equal(names('press ups')[0], 'Push-up', 'a new "bottoms-up press" does not push the push-up down');
  assert.equal(names('jump lunges')[0], 'Plyo lunge (split jump)');
  assert.equal(names('plyo lunges')[0], 'Plyo lunge (split jump)');
  assert.equal(names("farmers walk")[0], "Farmer's carry");
  assert.equal(names('around the world')[0], 'Halo');
  assert.ok(names('ski erg').every((n) => /^SkiErg/.test(n)) && names('ski erg').length >= 4);
  assert.ok(names('wood chop').includes('Dumbbell woodchop'));
  assert.deepEqual(names('upright row'), ['Upright row', 'Barbell upright row']);
  // not in the library: nothing found, but similar ones are offered
  for (const q of ['hollow hold', 'frog jumps', 'yoga']) assert.deepEqual(names(q), [], q);
  assert.deepEqual(names('box jumps'), ['Box jump']);
  assert.deepEqual(names('side squat on a step'), ['Side step squat'], 'its old name still finds it');
  assert.deepEqual(names('skipping'), ['Alternate-foot skip', 'Single unders'], 'found by their equipment, the skipping rope');
  assert.deepEqual(names('pull ups'), ['Hanging knee raise', 'Inverted row'], 'no pull-up yet: the moves on the pull-up bar');
  assert.equal(closeMatches(lib, 'hollow hold')[0].name, 'Hollow rock');
  assert.ok(closeMatches(lib, 'frog jumps').every((x) => /jump|frog/i.test(x.name)));
  assert.deepEqual(closeMatches(lib, 'yoga'), []);
  assert.ok(closeMatches(lib, 'x').length === 0, 'too short to guess');
});

test('class timer blocks: numbered work and rest blocks, each with its own timing', () => {
  const names = ['Bulgarian split squat', 'Dumbbell front squat', 'Barbell sumo deadlift', 'Farmer hold L', 'Farmer hold R'];
  const t = cleanTimer({ type: 'blocks', blocks: [
    { kind: 'work', name: 'Warm up', sec: '300' },
    { kind: 'work', name: 'A', sec: 150, rounds: 4, exercises: [1] },
    { kind: 'rest', sec: 60 },
    { kind: 'work', name: 'B', sec: 120, rounds: '4', exercises: [3, 2, 2] },
    { kind: 'work', name: 'C', sec: 40, rest_sec: 20, rounds: 6, exercises: [4, 5], mode: 'turns' },
    { kind: 'rest', name: 'Stretch', sec: 120 },
  ] });
  assert.deepEqual(t.blocks[3], { kind: 'work', name: 'B', sec: 120, rounds: 4, rest_sec: 0, exercises: [2, 3], mode: 'together' });
  assert.deepEqual(blockTitles(t.blocks), ['Work 1 · Warm up', 'Work 2 · A', 'Rest 1', 'Work 3 · B', 'Work 4 · C', 'Rest 2 · Stretch']);
  assert.equal(t.block_rest_sec, 120, 'a 2 minute recovery between blocks unless the coach changes it');
  assert.equal(timerSummary(t), '4 work blocks · 2 rest blocks · 2 min recovery between blocks');
  assert.deepEqual(blockLines(t, names), [
    'Work 1 · Warm up: 5 min', 'Work 2 · A: 4 rounds of 2 min 30 sec · Bulgarian split squat', 'Rest 1: rest 1 min',
    'Work 3 · B: 4 rounds of 2 min · Dumbbell front squat + Barbell sumo deadlift',
    'Work 4 · C: 6 rounds of 40 sec on / 20 sec off, taking turns: Farmer hold L, Farmer hold R', 'Rest 2 · Stretch: rest 2 min']);
  const segs = buildSegments(t, names);
  // warm up 5 min + recovery 2 min + A 4 x 2:30 + rest 1 min + B 4 x 2 min + recovery 2 min + C 12 x 40s with 11 x 20s rest + 2 min stretch
  assert.equal(totalSeconds(segs), 300 + 120 + 600 + 60 + 480 + 120 + 12 * 40 + 11 * 20 + 120);
  assert.deepEqual(segs.filter((s) => s.recovery).map((s) => [s.sec, segs[segs.indexOf(s) + 1].block]), [[120, 'Work 2 · A'], [120, 'Work 4 · C']],
    'recovery between work blocks, never next to a rest block');
  assert.equal(buildSegments({ ...t, block_rest_sec: 0 }, names).filter((s) => s.recovery).length, 0, 'the coach can turn it off');
  assert.equal(buildSegments({ ...t, block_rest_sec: 90 }, names).find((s) => s.recovery).sec, 90);
  const work = segs.filter((s) => s.phase === 'work');
  assert.equal(work.length, 1 + 4 + 4 + 12);
  assert.deepEqual(work[5], { phase: 'work', sec: 120, label: 'Dumbbell front squat + Barbell sumo deadlift', round: 1, rounds: 4, block: 'Work 3 · B', ex: [1, 2], next: 'Dumbbell front squat + Barbell sumo deadlift', nextEx: [1, 2] });
  assert.deepEqual(work.slice(9, 11).map((s) => s.ex), [[3], [4]], 'taking turns: one exercise each, so the timer can show its demo');
  assert.deepEqual(segs[0].nextEx, [], 'the warm up has no exercises');
  assert.deepEqual(work.slice(9, 12).map((s) => [s.label, s.round]), [['Farmer hold L', 1], ['Farmer hold R', 1], ['Farmer hold L', 2]]);
  assert.equal(segs.find((s) => s.block === 'Rest 1').label, 'Rest');
  assert.equal(segs.at(-1).label, 'Stretch');
  // refused: no blocks, no work block, a block with no time, too many rounds
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [] }), /at least one work block/);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'rest', sec: 60 }] }), /at least one work block/);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'work', sec: '' }] }), /Timer block 1: how long/);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'work', sec: 30, rounds: 500 }] }), /Timer block 1 rounds/);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'jog', sec: 30 }] }), /work or rest/);
  // a block can only name exercises the workout has
  const w = cleanWorkouts({ workouts: [{ id: 1, title: 'X', exercises: [{ name: 'Squat' }], timer: { type: 'blocks', blocks: [{ kind: 'work', sec: 30, exercises: [1, 2] }] } }] }).workouts[0];
  assert.deepEqual(w.timer.blocks[0].exercises, [1]);
});

test('download several workouts in one file: a list at the top, each workout once, shared pictures fetched once', async () => {
  const fetched = [];
  const pic = async (p) => { fetched.push(p); return `data:image/png;base64,${PNG.toString('base64')}`; };
  const list = [
    { id: 7, title: 'Split <Squat>', date: '2026-12-09', exercises: [{ name: 'Bulgarian split squat', image: 'images/a.png' }] },
    { id: 3, title: 'Bench Press', date: '2026-12-08', exercises: [{ name: 'Barbell bench press', image: 'images/a.png' }, { name: 'Upright row', image: 'images/b.png' }] },
  ];
  const html = await buildWorkoutsPage(list, 'Apex Training', pic);
  assert.match(html, /<title>2 workouts · Apex Training<\/title>/);
  assert.match(html, /<ol class="toc"><li><a href="#w-7">Split &lt;Squat&gt;<\/a> · 2026-12-09<\/li><li><a href="#w-3">Bench Press<\/a> · 2026-12-08<\/li><\/ol>/);
  assert.equal((html.match(/<article class="workout"/g) || []).length, 2);
  assert.equal((html.match(/<img /g) || []).length, 3);
  assert.deepEqual(fetched.sort(), ['images/a.png', 'images/b.png'], 'each picture fetched once');
  assert.equal(manyFileName(2, '2026-12-09'), 'apex-training-2-workouts-2026-12-09.html');
});

test('the class timer calls out each step: exercise, block, round, rest and what is next', () => {
  const t = { type: 'blocks', blocks: [
    { kind: 'work', name: 'A', sec: 150, rounds: 2, exercises: [1] },
    { kind: 'rest', sec: 60 },
    { kind: 'work', name: 'C', sec: 40, rest_sec: 20, rounds: 1, exercises: [2, 3], mode: 'turns' }] };
  const segs = buildSegments(t, ['Bulgarian split squat', 'Farmer hold L', 'Farmer hold R']);
  assert.deepEqual(segs.map((_, i) => spokenFor(segs, i)), [
    'Get ready. First: Bulgarian split squat.',
    'Block A. Bulgarian split squat. Round 1 of 2.',
    'Round 2 of 2.',
    'Rest. Next: Farmer hold L.',
    'Block C. Farmer hold L.',
    'Rest. Next: Farmer hold R.',
    'Farmer hold R.']);
  const plain = buildSegments({ type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 2 }, ['Squat']);
  assert.equal(spokenFor(plain, 1), 'Squat. Round 1 of 2.');
  assert.deepEqual(plain.slice(2).map((_, i) => spokenFor(plain, i + 2)), ['Rest. Next: round 2.', 'Round 2 of 2.'], 'the same exercise again: just the round');
  const two = buildSegments({ type: 'blocks', blocks: [{ kind: 'work', name: 'A', sec: 60, exercises: [1] }, { kind: 'work', name: 'B', sec: 60, exercises: [2] }] }, ['Squat', 'Row']);
  assert.equal(spokenFor(two, 2), 'Recovery, 2 minutes. Next: Block B, Row.');
});

test('quick add: every ready-made format makes a block the checks accept; ladders play each round time', () => {
  for (const f of FORMATS) {
    const t = cleanTimer({ type: 'blocks', blocks: [{ ...quickBlock(f.id), exercises: [1] }] });
    assert.ok(buildSegments(t, ['Squat']).length > 1, `${f.id} plays`);
    if (f.how) assert.equal(t.blocks[0].format, f.id);
  }
  assert.deepEqual(quickBlock('tabata'), { kind: 'work', name: '', sec: 20, rounds: 8, rest_sec: 10, exercises: [], mode: 'together', format: 'tabata' });
  const t = cleanTimer({ type: 'blocks', blocks: [{ ...quickBlock('pyramid'), exercises: [1] }] });
  assert.deepEqual(t.blocks[0], { kind: 'work', name: '', sec: 20, rounds: 7, rest_sec: 20, exercises: [1], mode: 'together', ladder: [20, 30, 40, 50, 40, 30, 20], format: 'pyramid' });
  const segs = buildSegments(t, ['Squat']);
  assert.deepEqual(segs.filter((s) => s.phase === 'work').map((s) => s.sec), [20, 30, 40, 50, 40, 30, 20]);
  assert.equal(totalSeconds(segs), 230 + 6 * 20);
  assert.deepEqual(blockTitles(t.blocks), ['Work 1 · Pyramid'], 'named after its format until the coach names it');
  // typed by the coach as a list; refused when it is not a list of times
  assert.deepEqual(cleanTimer({ type: 'blocks', blocks: [{ kind: 'work', ladder: '60, 50, 40', exercises: [] }] }).blocks[0].ladder, [60, 50, 40]);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'work', sec: 30, ladder: [30, 'x'] }] }), /work times each round/);
  // members: the format named and explained
  const plan = workoutPlan({ category: 'Grid', exercises: [{ name: 'Squat' }], timer: t });
  assert.equal(plan.blocks[0].heading, 'Pyramid');
  assert.deepEqual(plan.blocks[0].facts.slice(0, 2), [['Format', 'Pyramid'], ['Work', '20 → 30 → 40 → 50 → 40 → 30 → 20 sec']]);
  assert.match(plan.blocks[0].how, /climbs each round/);
});

test('rest ladder: a different rest after each round (the Hyrox ladder: 30 s to 2 min, rest 10/15/20, 25 s between blocks)', () => {
  const block = (k) => ({ kind: 'work', name: String(k), ladder: [30, 60, 90, 120], rest_ladder: '10, 15, 20', exercises: [2 * k - 1, 2 * k] });
  const t = cleanTimer({ type: 'blocks', block_rest_sec: 25, blocks: [1, 2, 3, 4, 5, 6].map(block) });
  assert.deepEqual(t.blocks[0].rest_ladder, [10, 15, 20]);
  const names = Array.from({ length: 12 }, (_, i) => (i % 2 ? 'Burpee' : `Move ${i / 2 + 1}`));
  const segs = buildSegments(t, names);
  assert.equal(totalSeconds(segs), 36 * 60 + 35, 'the same as the coach’s own timer app: 36:35 plus its 3 s prepare');
  assert.equal(segs.filter((s) => s.phase === 'work').length, 24);
  assert.equal(segs.filter((s) => s.phase === 'rest').length, 23);
  assert.deepEqual(segs.slice(1, 10).map((s) => `${s.phase}${s.sec}`), ['work30', 'rest10', 'work60', 'rest15', 'work90', 'rest20', 'work120', 'rest25', 'work30']);
  assert.equal(spokenFor(segs, 3), 'Round 2 of 4. 1 minute.', 'a ladder says how long the round is');
  assert.equal(blockLines(t, names)[0], 'Work 1 · 1: 4 rounds of 30 → 60 → 90 → 120 sec on / 10 → 15 → 20 sec off · Move 1 + Burpee');
  const plan = workoutPlan({ category: 'Conditioning', exercises: names.map((name) => ({ name })), timer: t });
  assert.deepEqual(plan.blocks[0].facts.slice(0, 3), [['Work', '30 → 60 → 90 → 120 sec'], ['Rest', '10 → 15 → 20 sec'], ['Rounds', '4']]);
  assert.deepEqual(plan.glance.find(([k]) => k === 'Exercises'), ['Exercises', '7'], 'the burpee in every block counts once');
  assert.deepEqual(plan.glance.find(([k]) => k === 'Recovery between blocks'), ['Recovery between blocks', '25 sec']);
  assert.throws(() => cleanTimer({ type: 'blocks', blocks: [{ kind: 'work', sec: 30, rest_ladder: [10, -5] }] }), /rest after each round/);
});

test('the timer says "Halfway" in the middle of each work round of 20 sec or more', () => {
  const segs = buildSegments({ type: 'blocks', blocks: [{ kind: 'work', name: 'A', ladder: [30, 60, 90, 120], rest_ladder: [10, 15, 20], exercises: [1] }] }, ['Squat']);
  assert.deepEqual(segs.map(halfwayAt), [null, 15, null, 30, null, 45, null, 60], 'work rounds only, not the get-ready or rests');
  assert.equal(halfwayAt({ phase: 'work', sec: 10 }), null, 'too short: the 3-2-1 would crowd it');
  assert.equal(halfwayAt({ phase: 'work', sec: 600, countUp: true }), null, 'not on a stopwatch');
  assert.equal(halfwayAt({ phase: 'work', sec: 20 }), 10);
});

test('what you need: worked out from the exercises, each with what to use instead; the coach can write their own', () => {
  const kit = autoKit([{ name: 'Goblet squat', equipment: 'Dumbbell' }, { name: 'Kettlebell swing', equipment: 'Kettlebell' }, { name: 'Air squat', equipment: 'Mat and bodyweight' }, { name: 'Box step-up', equipment: '' }]);
  assert.deepEqual(kit.map((k) => k.item), ['Dumbbells', 'A kettlebell', 'A bench or step', 'A mat', 'Water and a towel']);
  assert.match(kit[0].instead, /water bottles/);
  const gym = autoKit([{ name: 'Battle rope waves', equipment: 'Battle rope' }, { name: 'Box jump', equipment: 'Box or step' }, { name: 'Sled pull', equipment: 'Sled' },
    { name: 'Plate front raise', equipment: 'Weight plate' }, { name: 'Inverted row', equipment: 'Pull-up bar or rack' }, { name: 'Single unders', equipment: 'Skipping rope' }]).map((k) => k.item);
  assert.deepEqual(gym, ['A bench or step', 'A sturdy box (for box jumps)', 'A weight plate', 'A sled', 'Battle ropes', 'A pull-up bar or a bar in a rack', 'A skipping rope', 'A mat', 'Water and a towel']);
  assert.ok(!autoKit([{ name: 'Battle rope slams', equipment: 'Battle rope' }]).some((k) => k.item === 'A skipping rope'), 'a battle rope is not a skipping rope');
  assert.match(autoKit([{ name: 'Box jump', equipment: 'Box or step' }])[1].instead, /Never jump onto a chair/);
  assert.ok(kit.slice(0, 4).every((k) => k.instead), 'every piece of kit has something to use instead');
  assert.ok(noKit(autoKit([{ name: 'Burpee', equipment: 'Mat and bodyweight' }, { name: 'Push-up', equipment: '' }])), 'body weight only: no equipment');
  assert.ok(!noKit(kit));
  const own = [{ item: 'A resistance band', instead: 'Use a towel.' }];
  assert.deepEqual(kitOf({ kit: own, exercises: [{ name: 'Row', equipment: 'Dumbbell' }] }), own);
  assert.deepEqual(kitOf({ kit: [], exercises: [] }), [{ item: 'Water and a towel', instead: '' }]);
  // every library equipment group is covered
  const library = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'data', 'exercises.json'), 'utf8'));
  for (const eq of [...new Set(library.exercises.map((x) => x.equipment))]) assert.ok(autoKit([{ name: 'x', equipment: eq }]).length > 1, eq);
});

test('own workouts are not tied to a class; older workouts with a club count as class workouts', () => {
  const base = { id: 1, title: 'Full body', exercises: [] };
  assert.equal(cleanWorkouts({ workouts: [base] }).workouts[0].kind, 'own');
  assert.equal(cleanWorkouts({ workouts: [{ ...base, club: 'Virgin Active Sandton', time: '06:00' }] }).workouts[0].kind, 'class');
  const w = cleanWorkouts({ workouts: [{ ...base, kind: 'own', kit: [{ item: ' Dumbbells ', instead: 'Water bottles' }] }] }).workouts[0];
  assert.deepEqual(w.kit, [{ item: 'Dumbbells', instead: 'Water bottles' }]);
  assert.throws(() => cleanWorkouts({ workouts: [{ ...base, kit: [{ item: '', instead: 'x' }] }] }), /required/);
  assert.throws(() => cleanWorkouts({ workouts: [{ ...base, kit: Array(16).fill({ item: 'a' }) }] }), /up to 15/);
});

test('the link to the coach\'s classes on Virgin Active: only a virginactive.co.za https address', () => {
  assert.equal(cleanVaLink(''), '');
  assert.equal(cleanVaLink('https://www.virginactive.co.za/club-timetable?instructor=breeze'), 'https://www.virginactive.co.za/club-timetable?instructor=breeze');
  assert.equal(cleanVaLink('Look: https://virginactive.co.za/gym-classes/grid'), 'https://virginactive.co.za/gym-classes/grid', 'pasted with words around it');
  assert.throws(() => cleanVaLink('https://example.com/virginactive.co.za'), /virginactive\.co\.za/);
  assert.throws(() => cleanVaLink('https://virginactive.co.za.evil.com/'), /virginactive\.co\.za/);
  assert.equal(cleanVaLink('http://www.virginactive.co.za/'), 'https://www.virginactive.co.za/', 'http is made https');
  assert.equal(cleanSettings({ va_link: 'https://www.virginactive.co.za/x' }).va_link, 'https://www.virginactive.co.za/x');
});

test('donations by phone: South African numbers are tidied, and turn the Support page on', () => {
  assert.deepEqual(cleanDonate({ phones: ['0625311081', ' 084 875 5467 ', '+27 62 531 1081'] }).phones, ['062 531 1081', '084 875 5467']);
  assert.deepEqual(cleanDonate({}).phones, []);
  assert.throws(() => cleanDonate({ phones: ['12345'] }), /South African phone number/);
  assert.throws(() => cleanDonate({ phones: ['0625311081', '0848755467', '0111111111', '0222222222'] }), /up to 3/);
  const s = cleanSettings(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/settings.json'), 'utf8')));
  assert.deepEqual(s.donate.phones, ['062 531 1081'], 'the coach\'s WhatsApp number is published (084 removed)');
});

test('move of the day changes at 12am South African time', () => {
  const at = (s) => Date.parse(s);
  // 23:59 and 00:00 SA time (21:59 and 22:00 UTC) are different days; 00:00 and 23:59 the same day
  assert.notEqual(moveIndex(1000, at('2026-12-13T21:59:00Z')), moveIndex(1000, at('2026-12-13T22:00:00Z')));
  assert.equal(moveIndex(1000, at('2026-12-13T22:00:00Z')), moveIndex(1000, at('2026-12-14T21:59:59Z')));
  // the next day is the next move, so it does not repeat two days running
  assert.equal(moveIndex(1000, at('2026-12-14T22:00:00Z')), (moveIndex(1000, at('2026-12-13T22:00:00Z')) + 1) % 1000);
  assert.equal(msToSaMidnight(at('2026-12-13T21:00:00Z')), 3600e3, '11pm in SA: an hour to go');
});

test('move of the day stays the same all day, even when exercises are added that day', () => {
  const at = (s) => Date.parse(s);
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')).exercises.filter((x) => x.image);
  let changed = 0, repeats = 0, prev = null;
  for (let d = 0; d < 365; d++) {
    const morning = at('2026-12-13T22:00:00Z') + d * 86400e3; // 12am SA
    const pick = moveOfDay(lib, morning);
    assert.equal(moveOfDay(lib, morning + 86399e3).id, pick.id, 'same move at 11:59pm');
    // a new exercise with a demo is added during the day: the move only changes if the new one is not even in the list
    const more = [...lib, { id: 9000 + d, image: 'x.webp' }];
    if (moveOfDay(more, morning + 3600e3).id !== pick.id) changed++;
    if (prev === pick.id) repeats++;
    prev = pick.id;
  }
  assert.ok(changed <= 5, `adding an exercise changed the move on ${changed} of 365 days`);
  assert.equal(repeats, 0, 'never the same move two days running');
  assert.ok(new Set(Array.from({ length: 60 }, (_, d) => moveOfDay(lib, at('2026-12-13T22:00:00Z') + d * 86400e3).id)).size >= 50, 'varies from day to day');
});

test('next week: cancelled weekly classes are left off that day only', () => {
  const cls = cleanClasses(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/classes.json'), 'utf8')));
  const on = (d) => classesOn(cls, d).map((c) => c.time).join(' ');
  assert.deepEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].map(on),
    ['06:30', '06:00', '', '', '06:30 17:30', '', '09:00']);
  assert.equal(on('2026-12-23'), '17:30 18:30', 'the week after is back to normal');
});

test('every exercise and stretch says which muscles it works and why it helps', () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  assert.equal(lib.exercises.filter((e) => / stretches$/.test(e.equipment)).length, 55);
  assert.deepEqual(lib.exercises.filter((e) => !e.muscles || !e.benefit).map((e) => e.name), []);
  assert.equal(lib.exercises.find((e) => e.name === 'Kettlebell swing').muscles, 'Glutes, hamstrings, lower back, core, grip');
  assert.equal(lib.exercises.find((e) => e.name === 'Standing quad stretch').muscles, 'Quads (front of the thigh), hip flexors');
});

test('a ladder built as one timer block per round shows its real blocks and rests at a glance', () => {
  const work = (b, r) => ({ kind: 'work', name: `Block ${b}, round ${r}`, sec: 30 * r, rounds: 1, rest_sec: 15, exercises: [1, 2], mode: 'turns' });
  const blocks = [1, 2, 3, 4].map((r) => work(1, r)).concat([{ kind: 'rest', name: 'Rest before Block 2', sec: 90 }], [1, 2, 3, 4].map((r) => work(2, r)));
  const w = { category: 'Conditioning', exercises: [{ name: 'A' }, { name: 'B' }], timer: { type: 'blocks', block_rest_sec: 60, rounds_per_block: 4, blocks } };
  const g = Object.fromEntries(workoutPlan(w).glance);
  assert.equal(g.Blocks, '2');
  assert.equal(g['Rounds per block'], '4');
  assert.equal(g['Rest between rounds'], '1 min');
  assert.equal(g['Rest between blocks'], '1 min 30 sec');
  // without it, every timer block still counts as a block
  const plain = Object.fromEntries(workoutPlan({ ...w, timer: { ...w.timer, rounds_per_block: undefined } }).glance);
  assert.equal(plain.Blocks, '8');
});

test('a ladder with no rest between rounds says so at a glance', () => {
  const work = (b, r) => ({ kind: 'work', name: `Block ${b}, round ${r}`, sec: 30 * r, rounds: 1, rest_sec: 0, exercises: [1, 2], mode: 'turns' });
  const blocks = [1, 2, 3, 4].map((r) => work(1, r)).concat([{ kind: 'rest', name: 'Rest before Block 2', sec: 60 }], [1, 2, 3, 4].map((r) => work(2, r)));
  const w = { exercises: [{ name: 'A' }, { name: 'B' }], timer: { type: 'blocks', block_rest_sec: 0, rounds_per_block: 4, blocks } };
  const g = Object.fromEntries(workoutPlan(w).glance);
  assert.equal(g['Rest between rounds'], 'None');
  assert.equal(g['Rest between blocks'], '1 min');
  const segs = buildSegments(w.timer, ['A', 'B']);
  assert.equal(segs.filter((s) => s.phase === 'rest').length, 1); // only the rest between the two blocks
  assert.equal(totalSeconds(segs), 2 * 600 + 60);
});

test('a variation keeps its own name but shows the library demo', () => {
  const index = new Map([[165, { id: 165, name: 'Sprawl', equipment: 'Mat and bodyweight', image: 'images/x.webp', summary: 'Drop down, kick back, jump in.', movement: 'm', key_points: [] }]]);
  const own = resolveWorkout({ exercises: [{ library_id: 165, name: 'Sprawl with tuck jump', cues: 'Add a tuck jump.' }, { library_id: 165, name: '' }] }, index).exercises;
  assert.equal(own[0].name, 'Sprawl with tuck jump');
  assert.equal(own[0].image, 'images/x.webp');
  assert.equal(own[0].variation, true);
  assert.equal(own[1].name, 'Sprawl');
  assert.equal(own[1].variation, false);
});

test('a workout keeps its warm-up and cool-down stretches, and they show in the download', async () => {
  const [w] = cleanWorkouts({ workouts: [{ id: 1, title: 'T', warmup: [217, '217', 222], cooldown: [232], exercises: [] }] }).workouts;
  assert.deepEqual(w.warmup, [217, 222]);
  assert.deepEqual(w.cooldown, [232]);
  assert.deepEqual(cleanWorkouts({ workouts: [{ id: 2, title: 'U', exercises: [] }] }).workouts[0].warmup, []);
  assert.throws(() => cleanWorkouts({ workouts: [{ id: 3, title: 'V', warmup: 'arm circles', exercises: [] }] }), DataError);
  const index = libraryIndex({ exercises: [{ id: 217, name: 'Arm circles', muscles: 'Shoulders', image: 'images/a.webp' }, { id: 232, name: 'Standing quad stretch', muscles: 'Quads' }] });
  const r = resolveWorkout(w, index);
  assert.deepEqual(r.warmupMoves.map((x) => x.name), ['Arm circles']); // an unknown id is skipped
  assert.equal(r.cooldownMoves[0].muscles, 'Quads');
  const page = await buildWorkoutPage(r, 'Site', async () => null);
  assert.ok(page.indexOf('Warm-up') < page.indexOf('Cool-down') && page.includes('Arm circles') && page.includes('Standing quad stretch'));
});

test('visit counting sends only a page name, never anything personal', async () => {
  const { pageOf } = await import('../site/js/count.js');
  assert.equal(pageOf('#/w/12'), 'w:12');
  assert.equal(pageOf('/t/3'), 't:3');
  assert.equal(pageOf('/e/217'), 'e:217');
  assert.equal(pageOf('/'), 'home');
  assert.equal(pageOf('/classes/next'), null);
  assert.equal(pageOf('/build/123?name=Thandi'), null);
});

test('an accumulator that builds up and back down shows its rests and repeats at a glance', () => {
  const w = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/workouts.json'), 'utf8')).workouts.find((x) => x.id === 13);
  const named = { ...w, exercises: w.exercises.map((e, i) => ({ ...e, name: `Move ${i + 1}` })) };
  const p = workoutPlan(named);
  const g = Object.fromEntries(p.glance);
  assert.equal(g.Blocks, '3');
  assert.equal(g['Rounds per block'], '6');
  assert.equal(g['Rest between rounds'], '10 sec or 30 sec');
  assert.equal(g['Rest between blocks'], '1 min');
  assert.equal(g.Exercises, '9');
  const work = p.blocks.filter((b) => b.kind === 'work');
  assert.deepEqual(work[3].again, ['Move 3']); // round 4 is exercise 3 again
  assert.deepEqual(work[5].again, ['Move 3', 'Move 2', 'Move 1']);
  assert.equal(totalSeconds(buildSegments(w.timer, named.exercises.map((e) => e.name))), 2490);
});

test('a workout with no timer says so at a glance, with its rounds and reps', () => {
  const p = workoutPlan({ category: 'Strength and Power', timer: { type: '' }, exercises: [{ name: 'Row', sets: '8', reps: '8 reps' }, { name: 'Curl', sets: '8', reps: '8 reps' }] });
  const g = Object.fromEntries(p.glance);
  assert.equal(g.Timer, 'None: your own pace');
  assert.equal(g.Rounds, '8');
  assert.equal(g['Reps of each'], '8');
  const mixed = Object.fromEntries(workoutPlan({ timer: { type: '' }, exercises: [{ name: 'A', sets: '3', reps: '10' }, { name: 'B', sets: '4', reps: '10' }] }).glance);
  assert.equal(mixed.Rounds, undefined);
});

test('exercise library by goal: five goals, every exercise but the stretches has at least one, unknown goals are refused', async () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  assert.deepEqual(lib.goals.map((g) => g.name), ['Weight loss', 'Toning', 'Muscle gain', 'Conditioning', 'Cardiovascular']);
  for (const x of lib.exercises) {
    if (/ stretches$/.test(x.equipment)) assert.equal(x.goals, undefined, `${x.name}: stretches suit every goal`);
    else assert.ok(x.goals?.length, `${x.name} has a goal`);
  }
  const by = (id) => lib.exercises.filter((x) => x.goals?.includes(id)).map((x) => x.name);
  assert.ok(by('cardio').includes('Rowing') && by('cardio').includes('Burpee') && !by('cardio').includes('Bicep curl'));
  assert.ok(by('muscle-gain').includes('Bicep curl') && !by('muscle-gain').includes('Jumping jack'));
  assert.ok(by('weight-loss').includes('Kettlebell swing') && !by('weight-loss').includes('Concentration curl'));
  assert.ok(by('conditioning').includes('Forearm plank'));
  assert.ok(by('toning').includes('Lateral raise') && by('toning').includes('Glute bridge') && !by('toning').includes('Rowing sprint'));
  assert.throws(() => cleanLibrary({ goals: [{ id: 'cardio', name: 'Cardio' }], exercises: [{ id: 1, name: 'A', goals: ['flexibility'] }] }), /unknown goal "flexibility"/);
  const { pageOf } = await import('../site/js/count.js');
  assert.equal(pageOf('#/exercises/goal/weight-loss'), 'exercises');
});

test('workouts by goal: every workout has goals from the library, cleaned and kept', () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  const ws = cleanWorkouts(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/workouts.json'), 'utf8'))).workouts;
  const ids = new Set(lib.goals.map((g) => g.id));
  for (const w of ws) assert.ok(w.goals.length && w.goals.every((g) => ids.has(g)), `${w.title} goals`);
  assert.deepEqual(ws.find((w) => w.id === 16).goals, ['toning', 'muscle-gain']);
  assert.deepEqual(ws.find((w) => w.id === 14).goals, ['weight-loss', 'conditioning', 'cardio']);
  assert.deepEqual(cleanWorkouts({ workouts: [{ id: 1, title: 'A', goals: ['toning', 'toning', ''] }] }).workouts[0].goals, ['toning']);
  assert.deepEqual(cleanWorkouts({ workouts: [{ id: 1, title: 'A' }] }).workouts[0].goals, []);
});

test('coach on leave: no classes on those days, the next class is the first one back', async () => {
  const { classesOn, awayOn } = await import('../site/js/classes.js');
  const c = cleanClasses({ types: [{ name: 'Grid' }], weekly: [{ day: 2, time: '06:30', type: 'Grid', club: 'Gym' }], away: [{ from: '2026-12-27', to: '2027-01-11' }] });
  assert.deepEqual(c.away, [{ from: '2026-12-27', to: '2027-01-11' }]);
  assert.equal(classesOn(c, '2026-12-28').length, 0);
  assert.equal(classesOn(c, '2027-01-05').length, 0);
  assert.equal(classesOn(c, '2027-01-12').length, 1);
  assert.ok(awayOn(c, '2027-01-11') && !awayOn(c, '2027-01-12'));
  assert.throws(() => cleanClasses({ away: [{ from: '2027-01-11', to: '2026-12-27' }] }), /before the first day/);
  const live = cleanClasses(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/classes.json'), 'utf8')));
  assert.ok(awayOn(live, '2027-01-11') && classesOn(live, '2027-01-12').length, 'classes start again on Mon 12 Jan 2027');
});

test('exercise variations: kept when cleaned, must point at a library exercise', () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  const v = lib.exercises.filter((x) => x.variation_of).map((x) => [x.id, x.variation_of]);
  assert.deepEqual(v, [[279, 274], [280, 276], [281, 277], [282, 278]]);
  for (const [id, of] of v) assert.notEqual(lib.exercises.find((x) => x.id === id).image, lib.exercises.find((x) => x.id === of).image, 'each version has its own demo');
  assert.throws(() => cleanLibrary({ exercises: [{ id: 1, name: 'A', variation_of: 9 }] }), /not in the library/);
});
