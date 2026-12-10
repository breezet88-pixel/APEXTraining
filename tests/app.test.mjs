import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanVaLink, cleanVoice, cleanWorkouts, cleanClasses, cleanTimer, cleanMusic, cleanSocial, usedImages, addOnce, cleanSettings, cleanDonate, cleanComments, cleanLibrary, checkLinks, validDay, DataError } from '../site/js/validate.js';
import { libraryIndex, resolveWorkout, searchLibrary, closeMatches } from '../site/js/common.js';
import { createGitHub, bytesToBase64 } from '../site/js/github.js';
import { buildWorkoutPage, buildWorkoutsPage, fileName, manyFileName } from '../site/js/download.js';
import { classesOn, suggestClass, typeInfo, clubsOf, weekdayOf } from '../site/js/classes.js';
import { buildSegments, timerSummary, totalSeconds, blockLines, blockTitles, spokenFor, spokenParts, halfwayAt } from '../site/js/timer.js';
import { voiceKey, neededPhrases, tidyClip, encodeWav } from '../site/js/voice.js';
import { FORMATS, quickBlock } from '../site/js/formats.js';
import { workoutPlan } from '../site/js/plan.js';
import { autoKit, kitOf, noKit } from '../site/js/kit.js';
import { checkData } from '../tools/check-data.mjs';
import { fakeGitHub } from './fake-github.mjs';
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

test('saving a new workout twice on weak signal adds it once', () => {
  const list = [{ id: 1, title: 'Old' }, { id: 4, title: 'Other' }];
  // first try: GitHub saved it, but the phone never heard back
  const first = addOnce(list, { title: 'New', updated_at: 'T1' }, undefined, () => false);
  assert.equal(first, 5);
  // second press: the earlier copy is found and updated, not added again
  const second = addOnce(list, { title: 'New', updated_at: 'T2' }, first, (x) => x.updated_at === 'T1');
  assert.equal(second, 5);
  assert.deepEqual(list.map((x) => x.id), [1, 4, 5]);
  assert.equal(list[2].updated_at, 'T2');
  // the earlier try never reached GitHub, and another phone has since used that id: add it with a fresh id
  const other = [{ id: 1 }, { id: 5, title: 'From the laptop', updated_at: 'L' }];
  assert.equal(addOnce(other, { title: 'New', updated_at: 'T3' }, 5, (x) => x.updated_at === 'T2'), 6);
  assert.deepEqual(other.map((x) => x.id), [1, 5, 6]);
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
  assert.deepEqual(cleanClasses(undefined), { version: 1, types: [], weekly: [], extra: [] });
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

test('both apps can be installed: Apex Training and Apex Training Admin', () => {
  const member = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/manifest.webmanifest'), 'utf8'));
  const admin = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/admin.webmanifest'), 'utf8'));
  assert.equal(admin.name, 'Apex Training Admin');
  assert.equal(admin.start_url, 'admin.html');
  assert.notEqual(admin.id, member.id ?? member.start_url, 'installed as a separate app');
  for (const m of [member, admin]) for (const i of m.icons) assert.ok(fs.existsSync(path.join(ROOT, 'site', i.src)), i.src);
  assert.match(fs.readFileSync(path.join(ROOT, 'site/admin.html'), 'utf8'), /<link rel="manifest" href="admin.webmanifest">/);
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

test('exercise library: the coach\'s 156 exercises load, with equipment groups and sources', () => {
  const lib = cleanLibrary(JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/exercises.json'), 'utf8')));
  assert.equal(lib.exercises.length, 157);
  assert.equal(new Set(lib.exercises.map((e) => e.id)).size, 157);
  for (let id = 1; id <= 97; id++) {
    const x = lib.exercises.find((e) => e.id === id);
    assert.ok(x.image && x.movement && x.image_cue, `exercise ${id} has a picture, movement and image cue`);
  }
  const count = (q) => lib.exercises.filter((x) => x.equipment === q).length;
  assert.deepEqual(['Kettlebell', 'Dumbbell', 'Light barbell', 'Skillmill', 'SkiErg', 'Rower', 'Sandbag', 'Medicine ball', 'Mat and bodyweight'].map(count), [28, 39, 19, 7, 5, 2, 3, 2, 52]);
  assert.equal(lib.exercises[0].name, 'Kettlebell swing');
  assert.ok(!lib.exercises.some((e) => /around-the-world/i.test(e.name)), 'around the world is the Halo, not a second exercise');
  assert.equal(lib.exercises.at(-1).name, 'Single-leg glute bridge');
  for (const id of [1, 2, 12, 17, 26, 28, 31, 42, 43, 48, 49, 51, 72, 80, 89, 90, 91, 92, 40, 45, 50, 55, 93, 94, 95, 96, 97, 5, 7, 9, 10, 11, 32, 33, 34, 35, 36, 37, 38, 39, 41, 62, 64, 66, 68, 69, 44, 65, 76, 85, 110, 151, 78, 79, 81, 83, 84, 56, 57, 67, 74, 75, 46, 47, 52, 53, 54, 20, 21, 22, 23, 24, 25, 27, 29, 30, 58, 59, 60, 61, 63, 70, 71, 73, 86, 87, 88, 3, 4, 6, 8, 13, 14, 15, 16, 18, 19, 77, 82, 145, 146, 147, 148, 149, 150, 98, 99, 100, 101, 102, 103, 105, 106, 107, 108, 109, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144]) assert.match(lib.exercises.find((e) => e.id === id).image, /\.webp$/, `exercise ${id} has its moving demo`);
  for (const x of lib.exercises.filter((e) => e.image)) assert.ok(fs.existsSync(path.join(ROOT, 'site', x.image)), `${x.name}: picture file exists`);
  assert.deepEqual(lib.exercises.filter((e) => !e.image).map((e) => e.name), [], 'every exercise has a picture');
  assert.deepEqual(lib.exercises.filter((e) => !/\.webp$/.test(e.image)).map((e) => e.name), [], 'every exercise has a moving demo');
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

// ---------------------------------------------------------------- saving to GitHub
const seed = () => ({
  'site/data/workouts.json': JSON.stringify({ version: 1, workouts: [workout()] }),
  'site/images/.gitkeep': '',
  [`site/images/${'a'.repeat(32)}.png`]: 'x',
});

test('GitHub: one commit adds, changes and deletes files together', async () => {
  const gh0 = await fakeGitHub({ files: seed() });
  try {
    const gh = createGitHub({ token: gh0.token, repo: gh0.repo, apiUrl: gh0.url });
    assert.deepEqual(await gh.check(), { canSave: true, isPublic: true, nodeId: 'R_fake', hasDiscussions: true });
    const head = await gh.headSha();
    assert.match(await gh.readText('site/data/workouts.json', head), /Legs/);
    assert.equal(await gh.readText('site/data/nope.json', head), null);
    const pics = await gh.listFiles('site/images', head);
    assert.equal(pics.length, 2);
    const newPic = `site/images/${'b'.repeat(32)}.png`;
    await gh.commit({
      message: 'Coach: test', expectedHead: head,
      files: [{ path: 'site/data/workouts.json', text: '{"changed":"é ✓"}' }, { path: newPic, base64: bytesToBase64(new Uint8Array(PNG)) }],
      deletes: [pics.find((p) => p.endsWith('.png'))],
    });
    assert.equal(gh0.file('site/data/workouts.json').toString(), '{"changed":"é ✓"}', 'text saved as UTF-8');
    assert.ok(gh0.file(newPic).equals(PNG), 'picture saved byte for byte');
    assert.ok(!gh0.paths().includes(pics.find((p) => p.endsWith('.png'))), 'old picture deleted');
    assert.deepEqual(gh0.log().slice(0, 2), ['Coach: test', 'initial']);
  } finally { await gh0.close(); }
});

test('GitHub: never overwrites changes made on another device', async () => {
  const gh0 = await fakeGitHub({ files: seed() });
  try {
    const gh = createGitHub({ token: gh0.token, repo: gh0.repo, apiUrl: gh0.url });
    const head = await gh.headSha();
    gh0.pushFromElsewhere('site/data/workouts.json', '{"from":"phone"}');
    await assert.rejects(gh.commit({ message: 'x', files: [{ path: 'site/data/workouts.json', text: '{}' }], expectedHead: head }), (e) => e.status === 409);
    assert.equal(gh0.file('site/data/workouts.json').toString(), '{"from":"phone"}');
  } finally { await gh0.close(); }
});

test('GitHub: a dropped connection or a GitHub hiccup is tried again; progress is reported', async () => {
  const gh0 = await fakeGitHub({ files: seed() });
  try {
    let n = 0;
    const flaky = (url, init) => {
      n++;
      if (n === 3) return Promise.reject(new TypeError('Failed to fetch')); // signal drop
      if (n === 5) return Promise.resolve(new Response('{"message":"Server Error"}', { status: 502 }));
      return fetch(url, init);
    };
    const gh = createGitHub({ token: gh0.token, repo: gh0.repo, apiUrl: gh0.url, fetchImpl: flaky, retryDelay: 1 });
    const head = await gh.headSha();
    const said = [];
    const pic = `site/images/${'c'.repeat(32)}.png`;
    await gh.commit({ message: 'Coach: flaky', expectedHead: head, progress: (m) => said.push(m),
      files: [{ path: pic, base64: bytesToBase64(new Uint8Array(PNG)) }, { path: `site/images/${'d'.repeat(32)}.png`, base64: bytesToBase64(new Uint8Array(PNG)) }] });
    assert.ok(gh0.file(pic).equals(PNG));
    assert.deepEqual(said, ['Uploading picture 1 of 2…', 'Uploading picture 2 of 2…', 'Saving to GitHub…']);
    const down = createGitHub({ token: gh0.token, repo: gh0.repo, apiUrl: gh0.url, fetchImpl: () => Promise.reject(new TypeError('offline')), retryDelay: 1 });
    await assert.rejects(down.headSha(), (e) => e.status === 0 && /internet/.test(e.message));
    const ro = createGitHub({ token: 'nope', repo: gh0.repo, apiUrl: gh0.url, fetchImpl: (u, i) => { n++; return fetch(u, i); }, retryDelay: 1 });
    const before = n;
    await assert.rejects(ro.headSha(), (e) => e.status === 401);
    assert.equal(n - before, 1, 'a refused key is not tried again');
  } finally { await gh0.close(); }
});

test('GitHub: wrong, expired or read-only keys cannot save', async () => {
  const gh0 = await fakeGitHub({ files: seed() });
  try {
    const bad = createGitHub({ token: 'nope', repo: gh0.repo, apiUrl: gh0.url });
    await assert.rejects(bad.check(), (e) => e.status === 401 && /expired/.test(e.message));
    const ro = createGitHub({ token: gh0.readOnlyToken, repo: gh0.repo, apiUrl: gh0.url });
    assert.equal((await ro.check()).canSave, false);
    await assert.rejects(ro.commit({ message: 'x', files: [{ path: 'a', text: 'b' }] }), (e) => e.status === 403 && /Read and write/.test(e.message) && /Resource not accessible/.test(e.message));
    // GitHub's "too many requests at once" also comes as 403: that is retried, not blamed on the key
    let tries = 0;
    const busy = createGitHub({ token: 'x', repo: gh0.repo, retryDelay: 1, fetchImpl: async () => (++tries < 3
      ? new Response(JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }), { status: 403, headers: { 'retry-after': '60' } })
      : new Response(JSON.stringify({ object: { sha: 'abc' } }), { status: 200 })) });
    assert.equal(await busy.headSha(), 'abc');
    assert.equal(tries, 3);
    assert.throws(() => createGitHub({ token: 'x', repo: 'not a repo' }), /not valid/);
  } finally { await gh0.close(); }
});

test('GitHub: finds the comment settings for giscus', async () => {
  const gh0 = await fakeGitHub({ files: seed() });
  try {
    const gh = createGitHub({ token: gh0.token, repo: gh0.repo, apiUrl: gh0.url });
    const r = await gh.discussionCategories();
    assert.equal(r.repoId, 'R_fake');
    assert.ok(r.categories.some((c) => c.name === 'Workout comments'));
  } finally { await gh0.close(); }
});

// ---------------------------------------------------------------- download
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
  for (const page of ['index.html', 'admin.html']) {
    const s = fs.readFileSync(path.join(ROOT, 'site', page), 'utf8');
    assert.match(s, /http-equiv="Content-Security-Policy"/, page);
    assert.match(s, /object-src 'none'/, page);
  }
  // the pages may only talk to GitHub (coach page) and the Apex Training inbox
  const connect = (page) => fs.readFileSync(path.join(ROOT, 'site', page), 'utf8').match(/connect-src ([^;]+);/)[1];
  const inbox = SITE.inbox ? ` ${SITE.inbox}` : '';
  assert.equal(connect('admin.html'), `'self' https://api.github.com${inbox}`);
  assert.equal(connect('index.html'), `'self'${inbox}`);
  if (SITE.inbox) assert.match(SITE.inbox, /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/);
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
  assert.deepEqual(names('swing'), ['Kettlebell swing', 'Single-arm kettlebell swing']);
  assert.deepEqual(names('KB Swings'), names('swing'));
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
  assert.ok(names('shoulder press').length >= 3 && names('shoulder press').every((n) => /overhead press/i.test(n)), names('shoulder press').join());
  assert.deepEqual(names('military press'), names('shoulder press'));
  assert.deepEqual(names('chest press').slice(0, 2), ['Dumbbell chest press', 'Barbell bench press']);
  assert.deepEqual(names('bench press').slice(0, 2), ['Barbell bench press', 'Dumbbell chest press']);
  assert.equal(names('press ups')[0], 'Push-up');
  assert.equal(names('pushups')[0], 'Push-up');
  assert.equal(names('situps')[0], 'Sit-up');
  assert.equal(names('deadbug')[0], 'Dead bug');
  assert.ok(names('rdl').every((n) => /romanian deadlift/i.test(n)) && names('rdl').length >= 3);
  assert.equal(names('star jumps')[0], 'Jumping jack');
  assert.equal(names('jump lunges')[0], 'Split jump');
  assert.equal(names("farmers walk")[0], "Farmer's carry");
  assert.equal(names('around the world')[0], 'Halo');
  assert.ok(names('ski erg').every((n) => /^SkiErg/.test(n)) && names('ski erg').length >= 4);
  assert.ok(names('wood chop').includes('Dumbbell woodchop'));
  assert.deepEqual(names('upright row'), ['Upright row']);
  // not in the library: nothing found, but similar ones are offered
  for (const q of ['pull ups', 'skipping', 'hollow hold', 'box jumps']) assert.deepEqual(names(q), [], q);
  assert.equal(closeMatches(lib, 'hollow hold')[0].name, 'Hollow rock');
  assert.ok(closeMatches(lib, 'box jumps').every((x) => /jump/i.test(x.name)));
  assert.deepEqual(closeMatches(lib, 'skipping'), []);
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
  const plan = workoutPlan({ category: 'Hyrox', exercises: names.map((name) => ({ name })), timer: t });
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

test('my voice: the timer says the same words as separate phrases, so the coach\'s recordings can be joined', () => {
  const t = cleanTimer({ type: 'blocks', block_rest_sec: 25, blocks: [
    { kind: 'work', name: '1', ladder: [30, 60], rest_ladder: [10], exercises: [1, 2] },
    { kind: 'work', name: 'B', sec: 40, rounds: 2, rest_sec: 20, exercises: [3] }] });
  const segs = buildSegments(t, ['Air squat', 'Burpee', 'Single-arm farmer hold, left hand']);
  assert.deepEqual(segs.map((_, i) => spokenParts(segs, i)), [
    ['Get ready', 'First', 'Air squat', 'and', 'Burpee'],
    ['Block 1', 'Air squat', 'and', 'Burpee', 'Round 1 of 2', '30 seconds'],
    ['Rest', 'Next', 'Round 2 of 2'],
    ['Round 2 of 2', '1 minute'],
    ['Recovery', '25 seconds', 'Next', 'Block B', 'Single-arm farmer hold', 'left hand'],
    ['Block B', 'Single-arm farmer hold', 'left hand', 'Round 1 of 2'],
    ['Rest', 'Next', 'Round 2 of 2'],
    ['Round 2 of 2']]);
  // every part is in the full sentence the phone says
  segs.forEach((_, i) => { for (const p of spokenParts(segs, i)) assert.ok(spokenFor(segs, i).toLowerCase().includes(p.toLowerCase()) || ['and', 'Round 2 of 2'].includes(p), `${p} in "${spokenFor(segs, i)}"`); });
  assert.equal(voiceKey('Done. Great work!'), 'done great work');
  assert.equal(voiceKey(' Round 2 of 4. '), 'round 2 of 4');
});

test('my voice: the list to record has the base phrases, then each workout\'s, each once', () => {
  const list = neededPhrases([
    { title: 'Old', date: '2026-12-01', timer: { type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 2 }, exercises: [{ name: 'Squat' }] },
    { title: 'New', date: '2026-12-09', timer: { type: 'intervals', work_sec: 40, rest_sec: 20, rounds: 2 }, exercises: [{ name: 'Row' }, { name: 'Squat' }] }]);
  const texts = list.map((p) => p.text);
  assert.deepEqual(texts.slice(0, 11), ['Get ready', 'First', '3', '2', '1', 'Halfway', 'Rest', 'Next', 'Recovery', 'and', 'Done. Great work!']);
  assert.ok(texts.indexOf('Row') < texts.indexOf('Squat'), 'the newest workout first');
  assert.equal(new Set(list.map((p) => p.key)).size, list.length, 'each phrase once');
  assert.deepEqual(list.find((p) => p.text === 'Squat').workouts, ['New', 'Old']);
});

test('my voice: recordings are tidied (silence cut, volume levelled) and saved as WAV; the list is checked', () => {
  const rate = 22050;
  const s = new Float32Array(rate * 2); // 0.5 s silence, 1 s of "voice" (a quiet tone), 0.5 s silence
  for (let k = rate / 2; k < rate * 1.5; k++) s[k] = 0.2 * Math.sin(k / 8);
  const clip = tidyClip(s, rate);
  assert.ok(clip.length > rate * 1.0 && clip.length < rate * 1.3, `about 1 s kept (${clip.length / rate})`);
  assert.ok(Math.max(...clip) > 0.85, 'louder');
  assert.equal(tidyClip(new Float32Array(rate), rate), null, 'silence: nothing to keep');
  const wav = encodeWav(clip, rate);
  assert.equal(Buffer.from(wav.subarray(0, 4)).toString(), 'RIFF');
  assert.equal(wav.length, 44 + clip.length * 2);
  assert.deepEqual(cleanVoice(null), { version: 1, clips: {} });
  assert.deepEqual(cleanVoice({ clips: { 'get ready': 'voice/0123456789abcdef0123456789abcdef.wav' } }).clips, { 'get ready': 'voice/0123456789abcdef0123456789abcdef.wav' });
  assert.throws(() => cleanVoice({ clips: { 'get ready': '../secret.wav' } }), /not a valid sound file/);
  assert.throws(() => cleanVoice({ clips: { '<b>': 'voice/0123456789abcdef0123456789abcdef.wav' } }), /not valid/);
});

test('what you need: worked out from the exercises, each with what to use instead; the coach can write their own', () => {
  const kit = autoKit([{ name: 'Goblet squat', equipment: 'Dumbbell' }, { name: 'Kettlebell swing', equipment: 'Kettlebell' }, { name: 'Air squat', equipment: 'Mat and bodyweight' }, { name: 'Box step-up', equipment: '' }]);
  assert.deepEqual(kit.map((k) => k.item), ['Dumbbells', 'A kettlebell', 'A bench or step', 'A mat', 'Water and a towel']);
  assert.match(kit[0].instead, /water bottles/);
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
  assert.deepEqual(s.donate.phones, ['062 531 1081', '084 875 5467'], 'the coach\'s numbers are published');
});
