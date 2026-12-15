// Apex Training site settings. Change `repo` if the GitHub repository is renamed or moved.
export const SITE = {
  name: 'Apex Training',
  coach: 'Breeze Kobola', // shown to members wherever the app talks about the coach
  repo: 'breezet88-pixel/APEXTraining', // the GitHub repository (comments use it)
  counter: 'https://apex-inbox.breezet88-pixel.workers.dev', // visit counts (js/count.js). Empty: switched off
  timezone: 'Africa/Johannesburg',       // South African time: decides "today" for class dates and the class schedule
};

// The coach's own pictures (in site/images), shown around the app
// The coach's drawings, shown as faint watermarks behind sections (white lines on a see-through background).
export const ART = {
  types: { Conditioning: 'images/a1a4090f0c8fa7ba68cb0da6a316ac9d.webp', 'Strength and Power': 'images/42d8899f22a9cbef9159de20805f295c.webp' },
  coachWave: 'images/8ef90c33fe6d6eea0fc5b00e94fc0ece.webp', // moving, already faded onto the card colour
  thanks: 'images/ef139546c94bfa54dd8f800ea8fdcfbe.webp',
  start: 'images/401064ede3a2a35b1392ad38a7f7625c.webp',
  done: 'images/dd36673ec0d224beaecd198161939751.webp',
  create: 'images/3ef322d808600dd5afe87e39795e23f5.webp',
  music: 'images/92e5bd9fc7e52bc270a85c74eceda763.webp',
  workouts: 'images/a472ee0e196f56cda2f1862ab5c476c6.webp',
  exercises: 'images/c7eb67bc8d214d6124e4db3feb25bbd6.webp',
  progress: 'images/b1c8a45b6228ecb78ef99a1c91a53713.webp',
  // small full-colour drawings beside page titles, in place of an emoji
  mini: {
    workouts: 'images/99f8cac3bfca661cc114e07ea5d8184e.webp',
    build: 'images/252b0748f71a119eea13b52df799e4c7.webp',
    progress: 'images/12f37cb075fd9bba4914778164346860.webp',
    library: 'images/90cd9a52674a0909a0864fffc6115ebd.webp',
  },
  // one picture per exercise library group
  groups: {
    'Warm-up stretches': 'images/542bbb7f2293c26a2fcced53c86ab5ef.webp',
    Kettlebell: 'images/5279284e77151716920d9565f52fea7c.webp',
    Dumbbell: 'images/b8d6515f46c16b6df9e37f9ffb863d4c.webp',
    'Light barbell': 'images/687209fce92a693640a398b2642fa5f4.webp',
    Skillmill: 'images/6123c8b06c40a1e5f8f687afabbc0730.webp',
    SkiErg: 'images/30ecc6426ff64ac38fcd3cb894dfc892.webp',
    'Assault bike': 'images/788a5881fd5f3e7c16d839f093db54de.webp',
    Rower: 'images/d9c995feac977a2c9c1912dfe6bdc7b7.webp',
    Sandbag: 'images/0b1bb8863e4b53b2757f613318ab68ce.webp',
    'Medicine ball': 'images/153e0f5077ace15d1b27928a864e79c3.webp',
    'Weight plate': 'images/0d5de1dc1d234ff14d783f8d1f0fedf0.webp',
    Sled: 'images/dcaf7bf0b6369b56487f99622bfe42cf.webp',
    'Battle rope': 'images/73db85c4f8407148921355e042b34b41.webp',
    'Resistance band': 'images/c3fa9c1fc67c0399d221dc62935f1756.webp',
    'Skipping rope': 'images/9af40b789d98c6643da4940ab5ff5749.webp',
    'Box or step': 'images/9cb4e3d13d6c623ba61cc95778d19371.webp',
    'Pull-up bar or rack': 'images/df1d8e4eb4c958aff49ae392518aa472.webp',
    'Mat and bodyweight': 'images/2fd6b3bc25e11ef6c61c00c38493ae1c.webp',
    'Cool-down stretches': 'images/e71943bd34c19ea85709f2c9b7706b1f.webp',
  },
  // "What you need" items: the first rule that matches the item's name (the automatic names in kit.js, or the coach's own)
  kitItems: [
    [/dumbbell/i, 'images/b8d6515f46c16b6df9e37f9ffb863d4c.webp'],
    [/kettlebell/i, 'images/5279284e77151716920d9565f52fea7c.webp'],
    [/barbell/i, 'images/687209fce92a693640a398b2642fa5f4.webp'],
    [/sandbag/i, 'images/0b1bb8863e4b53b2757f613318ab68ce.webp'],
    [/medicine ball|med ball/i, 'images/153e0f5077ace15d1b27928a864e79c3.webp'],
    [/skillmill|treadmill/i, 'images/6123c8b06c40a1e5f8f687afabbc0730.webp'],
    [/ski ?erg/i, 'images/30ecc6426ff64ac38fcd3cb894dfc892.webp'],
    [/rowing|rower/i, 'images/d9c995feac977a2c9c1912dfe6bdc7b7.webp'],
    [/bike/i, 'images/788a5881fd5f3e7c16d839f093db54de.webp'],
    [/band/i, 'images/c3fa9c1fc67c0399d221dc62935f1756.webp'],
    [/box jump/i, 'images/4bcd85a7960da71b67f72818229fc45b.webp'],
    [/bench/i, 'images/01e2654a8b980309df1a8174986339cf.webp'],
    [/step|box/i, 'images/9cb4e3d13d6c623ba61cc95778d19371.webp'],
    [/plate/i, 'images/0d5de1dc1d234ff14d783f8d1f0fedf0.webp'],
    [/sled/i, 'images/dcaf7bf0b6369b56487f99622bfe42cf.webp'],
    [/battle rope/i, 'images/73db85c4f8407148921355e042b34b41.webp'],
    [/pull-up|rack/i, 'images/76f8cceac1df2c4b99ab77e71a0a4513.webp'],
    [/skipping|jump rope/i, 'images/9af40b789d98c6643da4940ab5ff5749.webp'],
    [/\bmat\b/i, 'images/2fd6b3bc25e11ef6c61c00c38493ae1c.webp'],
  ],
};
export const kitArt = (item) => ART.kitItems.find(([re]) => re.test(item))?.[1] || '';
export const artImages = () => [...new Set([...Object.values(ART.types), ART.coachWave, ART.thanks, ART.start, ART.done, ART.create, ART.music, ART.workouts, ART.exercises, ART.progress, ...Object.values(ART.mini), ...Object.values(ART.groups), ...ART.kitItems.map((r) => r[1])])];
