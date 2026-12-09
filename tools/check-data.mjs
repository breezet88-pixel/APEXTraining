// Checks the published data before it goes live (runs on every change, and with `npm run check`).
// Fails if a data file is broken or a workout points to a picture that is not in site/images.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanWorkouts, cleanClasses, cleanSettings, cleanLibrary, cleanVoice, checkLinks, usedImages, IMAGE_PATH } from '../site/js/validate.js';

const SITE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');

export function checkData(siteDir = SITE_DIR) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(siteDir, 'data', f), 'utf8'));
  const workouts = cleanWorkouts(read('workouts.json'));
  const classes = cleanClasses(read('classes.json'));
  cleanSettings(read('settings.json'));
  const library = cleanLibrary(read('exercises.json'));
  checkLinks(workouts, library);
  const used = usedImages(workouts, library);
  const stored = fs.readdirSync(path.join(siteDir, 'images')).map((f) => `images/${f}`).filter((p) => IMAGE_PATH.test(p));
  const missing = [...used].filter((p) => !stored.includes(p));
  if (missing.length) throw new Error(`Pictures missing from site/images: ${missing.join(', ')}`);
  // the coach's voice recordings (optional)
  const voiceFile = path.join(siteDir, 'data', 'voice.json');
  const voice = cleanVoice(fs.existsSync(voiceFile) ? read('voice.json') : null);
  const lost = Object.values(voice.clips).filter((p) => !fs.existsSync(path.join(siteDir, p)));
  if (lost.length) throw new Error(`Voice recordings missing from site/voice: ${lost.join(', ')}`);
  return { workouts: workouts.workouts.length, library: library.exercises.length, pictures: stored.length, classes: classes.weekly.length, voice: Object.keys(voice.clips).length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const r = checkData();
    console.log(`Data OK: ${r.workouts} workouts, ${r.classes} weekly classes, ${r.library} library exercises, ${r.pictures} pictures, ${r.voice} voice recordings.`);
  } catch (e) { console.error(`Data check failed: ${e.message}`); process.exit(1); }
}
