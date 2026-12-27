// Checks the published data before it goes live (runs on every change, and with `npm run check`).
// Fails if a data file is broken or a workout points to a picture that is not in site/images.
import fs from 'node:fs';
import { artImages } from '../site/js/config.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanWorkouts, cleanClasses, cleanSettings, cleanLibrary, checkLinks, usedImages, IMAGE_PATH } from '../site/js/validate.js';

const SITE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');

export function checkData(siteDir = SITE_DIR) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(siteDir, 'data', f), 'utf8'));
  const workouts = cleanWorkouts(read('workouts.json'));
  const classes = cleanClasses(read('classes.json'));
  cleanSettings(read('settings.json'));
  const library = cleanLibrary(read('exercises.json'));
  checkLinks(workouts, library);
  // every workout has a warm-up and a cool-down, picked from the library's warm-up and cool-down stretches
  const groupOf = new Map(library.exercises.map((x) => [x.id, x.equipment]));
  for (const w of workouts.workouts) {
    for (const [key, group] of [['warmup', 'Warm-up stretches'], ['cooldown', 'Cool-down stretches']]) {
      if (!w[key].length) throw new Error(`Workout ${w.id} (${w.title}) has no ${key === 'warmup' ? 'warm-up' : 'cool-down'}.`);
      const wrong = w[key].filter((id) => groupOf.get(id) !== group);
      if (wrong.length) throw new Error(`Workout ${w.id} ${key}: ${wrong.join(', ')} not in ${group}.`);
    }
  }
  // every workout says which goals it suits, from the library's goals
  const goalIds = new Set(library.goals.map((g) => g.id));
  for (const w of workouts.workouts) {
    if (!w.goals.length) throw new Error(`Workout ${w.id} (${w.title}) has no goals.`);
    const bad = w.goals.filter((g) => !goalIds.has(g));
    if (bad.length) throw new Error(`Workout ${w.id} has unknown goals: ${bad.join(', ')}`);
  }
  // every exercise except the stretches is listed under at least one goal (the library's "View by: Goal")
  const noGoal = library.exercises.filter((x) => !/ stretches$/.test(x.equipment) && !x.goals?.length).map((x) => x.name);
  if (noGoal.length) throw new Error(`Exercises with no goal: ${noGoal.join(', ')}`);
  const used = new Set([...usedImages(workouts, library), ...classes.types.map((t) => t.image).filter(Boolean), ...artImages()]);
  const stored = fs.readdirSync(path.join(siteDir, 'images')).map((f) => `images/${f}`).filter((p) => IMAGE_PATH.test(p));
  const missing = [...used].filter((p) => !stored.includes(p));
  if (missing.length) throw new Error(`Pictures missing from site/images: ${missing.join(', ')}`);
  // the coach's pictures are kept for offline use, so the service worker must list every one
  const sw = fs.readFileSync(path.join(siteDir, 'sw.js'), 'utf8');
  const notKept = [...classes.types.map((t) => t.image).filter(Boolean), ...artImages()].filter((p) => !sw.includes(`'${p}'`));
  if (notKept.length) throw new Error(`Pictures not kept for offline in sw.js: ${notKept.join(', ')}`);
  return { workouts: workouts.workouts.length, library: library.exercises.length, pictures: stored.length, classes: classes.weekly.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const r = checkData();
    console.log(`Data OK: ${r.workouts} workouts, ${r.classes} weekly classes, ${r.library} library exercises, ${r.pictures} pictures.`);
  } catch (e) { console.error(`Data check failed: ${e.message}`); process.exit(1); }
}
