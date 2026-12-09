// The coach's own voice for the class timer. The coach records each phrase once in the coach app (admin.js,
// "My voice"); the recordings are saved with the site (site/voice/*.wav, listed in data/voice.json) and the
// members' timer plays them instead of the phone's voice. Anything not recorded yet is said by the phone.
// Pure functions only (no page code), so the coach app, the members' app and the tests share them.
import { buildSegments, spokenParts, halfwayAt, timerName } from './timer.js';

// "Round 2 of 4." → "round 2 of 4": the same phrase always finds the same recording
export const voiceKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Always worth recording, in the order a class uses them
export const BASE_PHRASES = ['Get ready', 'First', '3', '2', '1', 'Halfway', 'Rest', 'Next', 'Recovery', 'and', 'Done. Great work!'];

// Every phrase one workout's timer says (names: the exercise names as the timer says them)
export function timerPhrases(timer, names) {
  const segs = buildSegments(timer, names);
  if (!segs.length) return [];
  const out = segs.flatMap((_, i) => spokenParts(segs, i));
  if (segs.some((x) => halfwayAt(x) !== null)) out.push('Halfway');
  if (segs.some((x) => x.sec >= 6)) out.push('3', '2', '1');
  out.push('Done. Great work!');
  return out;
}

// What the coach needs to record: the base phrases, then each workout's (newest first), each phrase once.
// workouts: with exercise names filled in from the library. Returns [{ text, key, workouts: [titles] }].
export function neededPhrases(workouts = []) {
  const seen = new Map();
  const add = (text, title) => {
    const key = voiceKey(text);
    if (!key) return;
    if (!seen.has(key)) seen.set(key, { text, key, workouts: [] });
    if (title && !seen.get(key).workouts.includes(title)) seen.get(key).workouts.push(title);
  };
  for (const t of BASE_PHRASES) add(t);
  const newest = [...workouts].sort((a, b) => `${b.date || ''}${b.time || ''}`.localeCompare(`${a.date || ''}${a.time || ''}`));
  for (const w of newest) for (const t of timerPhrases(w.timer, (w.exercises || []).map(timerName))) add(t, w.title);
  return [...seen.values()];
}

// ---------- sound: a recording made on any phone becomes a small WAV every phone can play ----------
export const VOICE_RATE = 22050;

// Cut the silence before and after the words (keeping a little breath), and bring the volume up to a steady level.
// Returns null when nothing was said.
export function tidyClip(samples, rate = VOICE_RATE) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.02) return null;
  const level = Math.max(0.02, peak * 0.12);
  const win = Math.round(rate * 0.02);
  const loud = (k) => { let m = 0; for (let j = k; j < Math.min(samples.length, k + win); j++) m = Math.max(m, Math.abs(samples[j])); return m >= level; };
  let start = 0; while (start < samples.length && !loud(start)) start += win;
  let end = samples.length; while (end > start && !loud(Math.max(0, end - win))) end -= win;
  start = Math.max(0, start - Math.round(rate * 0.05));
  end = Math.min(samples.length, end + Math.round(rate * 0.12));
  if (end - start < rate * 0.15) return null;
  const gain = 0.9 / peak;
  const out = new Float32Array(end - start);
  const fade = Math.min(Math.round(rate * 0.01), out.length >> 2);
  for (let k = 0; k < out.length; k++) {
    const f = k < fade ? k / fade : k >= out.length - fade ? (out.length - 1 - k) / fade : 1;
    out[k] = Math.max(-1, Math.min(1, samples[start + k] * gain * f));
  }
  return out;
}

// 16-bit mono WAV
export function encodeWav(samples, rate = VOICE_RATE) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let k = 0; k < samples.length; k++) v.setInt16(44 + k * 2, Math.round(Math.max(-1, Math.min(1, samples[k])) * 0x7fff), true);
  return new Uint8Array(buf);
}
