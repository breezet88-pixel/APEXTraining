// What members need for a workout, and what to use if they don't have it.
// Worked out from the exercises (their library equipment, or the words the coach typed), unless the coach wrote
// their own list on the workout (w.kit). Kept here so the members' app, the coach app and downloads agree.

// [what to look for in the equipment or exercise name, what it is called, what to use instead]
export const KIT_RULES = [
  [/dumbbell|\bdbs?\b/, 'Dumbbells', 'No dumbbells? Use two filled water bottles (1.5 or 2 litre) or a backpack with books in it.'],
  [/kettlebell|\bkbs?\b/, 'A kettlebell', 'No kettlebell? Hold one dumbbell by its end, or a backpack with books in it by the top strap.'],
  [/barbell|\bbb\b/, 'A light barbell', 'No barbell? Use two dumbbells or two filled water bottles, or a broomstick to practise the movement.'],
  [/sandbag/, 'A sandbag', 'No sandbag? Fill a backpack or sports bag with books or bottles of water and hug it to your chest.'],
  [/medicine ball|med ball|wall ball|slam ball/, 'A medicine ball', 'No medicine ball? Use a dumbbell or a filled backpack. For throws, do jump squats instead.'],
  [/skillmill|treadmill|\brun(?:ning)?\b/, 'A treadmill', 'No treadmill? Run outside, or run on the spot with high knees for the same time.'],
  [/ski ?erg/, 'A SkiErg', 'No SkiErg? Do burpees or jumping jacks for the same time.'],
  [/rower|rowing|\brow machine/, 'A rowing machine', 'No rowing machine? Do burpees or squat thrusts for the same time.'],
  [/\bbike\b|cycle|assault/, 'An exercise bike', 'No bike? Do fast high knees or jumping jacks for the same time.'],
  [/resistance band|\bbands?\b/, 'A resistance band', 'No band? Use light dumbbells or filled water bottles.'],
  [/\bbench\b|\bbox\b|\bstep\b/, 'A bench or step', 'No bench? Use a sturdy chair against a wall, a stair or a low wall.'],
  [/box jump/, 'A sturdy box (for box jumps)', 'No box? Do squat jumps on the floor instead. Never jump onto a chair.'],
  [/weight plate|\bplate\b/, 'A weight plate', 'No plate? Use a dumbbell held by its ends, or a filled water bottle.'],
  [/\bsled\b/, 'A sled', 'No sled? Push a heavy object across a smooth floor, or do fast high knees with your hands on a wall. For pulls, do band rows.'],
  [/battle rope/, 'Battle ropes', 'No battle ropes? Slam a medicine ball or a filled backpack, or do fast jumping jacks.'],
  [/pull-up bar|\brack\b|hanging|inverted row/, 'A pull-up bar or a bar in a rack', 'No bar? For rows, lie under a sturdy table and pull your chest to its edge. For knee raises, do lying knee tucks.'],
  [/skipping|jump rope|single unders|double unders/, 'A skipping rope', 'No rope? Jump on the spot as if you had one.'],
  [/\bmat\b|bodyweight|body weight/, 'A mat', 'No mat? A towel, carpet or grass works fine.'],
];
export const KIT_WATER = { item: 'Water and a towel', instead: '' };

// The automatic list for a workout's exercises (resolved, so library exercises carry their equipment).
export function autoKit(exercises = []) {
  const found = new Set();
  for (const e of exercises) {
    const said = `${e.equipment || ''} ${e.name || ''}`.toLowerCase();
    KIT_RULES.forEach(([re], i) => { if (re.test(said)) found.add(i); });
  }
  if (exercises.length) found.add(KIT_RULES.length - 1); // a mat or towel always helps on the floor
  return [...[...found].sort((a, b) => a - b).map((i) => ({ item: KIT_RULES[i][1], instead: KIT_RULES[i][2] })), KIT_WATER];
}

// What members see: the coach's own list, or the automatic one.
export const kitOf = (w) => (w.kit?.length ? w.kit : autoKit(w.exercises));

// Only a mat, water and a towel: no equipment needed.
export const noKit = (list) => list.every((k) => k.item === 'A mat' || k.item === KIT_WATER.item);
