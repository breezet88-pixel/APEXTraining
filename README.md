# Apex Training

A **free** workout app for **everyone**, built around Breeze's own workouts. The heart of it is the **Workout Library**: Breeze's own workouts (for anyone, at home, outdoors or at any gym) plus workouts from the classes Breeze runs, each with what you need (and what to use instead) and its YouTube playlist. The classes at Virgin Active are mentioned, with a link to the timetable, but the app is not only for gym members. Members can **download any workout** (one, or several together in one file) or save it for offline use, run the **class timer** (it calls out each exercise in the phone's own voice), look up exercises in the **exercise library** (or search Google for anything not in it), and comment on Facebook or Instagram.

There is **no coach app**. Breeze asks Claude for changes (new workouts, exercises, classes, settings), and Claude edits the files in `site/data/` and publishes them.

It runs entirely on **GitHub**, free, with no server to look after:

| Part | Where it lives |
|---|---|
| Website | **GitHub Pages**, published from the `site/` folder |
| Workout Library (`workouts.json`), class schedule (`classes.json`), exercise library (`exercises.json`, 281 exercises in 19 groups, including warm-up and cool-down stretches; every exercise except the stretches is also tagged with its goals: weight loss, toning, muscle gain, conditioning, cardiovascular; every workout has `goals` too), settings (`settings.json`: music, donations, social links, Virgin Active link) | files in `site/data/` in this repository |
| Exercise pictures and demos | files in `site/images/` in this repository |
| My progress (each member's logged workouts and best lifts), which workouts they have seen | only on the member's own phone |

Only visit totals are sent (js/count.js, to the counter at apex-inbox.breezet88-pixel.workers.dev): the page opened and whether it is a phone's first visit that day. No names, cookies, IP addresses or accounts; members can switch it off on the Privacy page. No problem reports. Free to use for everyone; contributions are voluntary and unlock nothing. GitHub Pages has no visitor limit, only a soft 100 GB/month bandwidth guideline (roughly 100,000 workout views a month with pictures).

## Publishing

Repository *Settings* → *Pages* → *Build and deployment* → Source: **GitHub Actions**. Every push to `main` runs the tests and the data check, then publishes. The site is at **https://breezet88-pixel.github.io/APEXTraining/**. Changes reach members about a minute after publishing.

## What members see

- **Home**: *Breeze's workouts. Any time. Free.*, a big *Start the latest workout* button, a swipeable strip of exercise demos, the day's music, a *Move of the day*, three steps, a small *Train with Breeze in person* note linking to the classes (and the *Breeze's classes at Virgin Active* link when `settings.json` has `va_link`), and *♥ Support Coach Breeze*. The navigation sits at the bottom like an app: Home, Workouts, Exercises, Progress, Classes (and Comments once a Facebook or Instagram link is set).
- **Workouts**: every published workout, newest first, with search and filters (*Breeze's workouts* / *From classes* / *🧰 No equipment*, and by type). Download one, or tick *Select* on several and download them in one file; the download bar sits at the bottom of the list. New workouts since the last visit get a red number and a *New* label (remembered on the phone only).
- **A workout**: at a glance (type, timer, blocks, exercises, total time), **🧰 What you need** with what to use instead (worked out from the exercises, or the workout's own `kit` list), the timer, how to do every move, pictures, the playlist, and *✓ I did this workout*.
- **Exercise library**: *View by: Equipment* or *Goal* (Weight loss, Toning, Muscle gain, Conditioning, Cardiovascular, then the stretches, which suit every goal); the choice is remembered on the phone. Each exercise page shows *Good for:* with its goals, and tapping one opens that goal (`#/exercises/goal/<id>`).
- **Workouts by goal**: the Workouts page has a *🎯 Goal* filter, and each workout shows *Good for:* under *At a glance*; tapping a goal shows the workouts for it (`#/workouts/goal/<id>`). Every workout in `workouts.json` lists its `goals` (checked by `npm run check`).
- **Leave**: `classes.json` `away: [{ from, to, note? }]` hides every class on those days (both included). The Classes page shows *🌴 Breeze is on leave. No classes until …* with the first class back, and home says *on leave* with the next class date.
- **Variations**: a library exercise can have `variation_of: <id>` (another version of that exercise with its own demo). Each version's page shows *🔁 Variations* linking to the others.
- **Class timer**: full screen with the current and next exercise and their demos; calls out each exercise, block, round, rest, *Halfway* and 3-2-1 in the phone's own voice (off with the sound button). Blocks, intervals, Tabata, EMOM, AMRAP, For time, ladders and rest ladders, with a recovery between blocks.
- **Progress**: only the current week (Monday to Sunday, the days trained ticked, and that week's workouts), then the streaks that apply (weeks in a row, days in a row, best ever), then the best lifts used for % weights. Kept only on the phone, with a backup file.
- **Classes**: the week's timetable with each class type's description and its Virgin Active page, plus a note that every workout in the app is for everyone.
- **Support Coach Breeze**: on home and its own page: *Apex Training is free to use. If you would like to make a contribution or support the app, message Breeze for details on how to contribute.*, with a WhatsApp button for each number in `settings.json` (`donate.phones`); a payment link (`donate.url`) also works.
- **↻ Refresh** (bottom of every page): a hard refresh that fetches fresh copies of every file, keeping workouts saved for offline use. When a new version is published, the app loads it by itself on the next open (not in the middle of the timer or while typing).
- **Branded apparel** (home card and footer): T-shirts, caps and shorts, marked *Coming soon*. Nothing can be ordered yet; a WhatsApp button lets members ask to hear when it is ready.
- **Privacy** (footer): a plain-English page (POPIA). Explains the visit counting (with a switch to turn it off on that phone); progress and the list of seen workouts stay on the phone.
- **Health note**: workouts, the timer and downloads say to train within your limits and to check with a doctor first if injured, unwell, pregnant or new to exercise.

## Good to know

- The repository must be **public** for free GitHub Pages, so everything in it is public, including workouts with `"published": false` (they are just not shown in the app), the class schedule and the donation phone numbers.
- Pictures: PNG, JPG, WebP or GIF (animated WebP for demos), named by their MD5 (`images/<32 hex>.webp`); around 300 KB each keeps the site fast.
- Every change is a normal commit, so the full history is kept and any mistake can be undone.

## For developers

No dependencies and no build step: plain HTML, CSS and JavaScript modules.

```
npm start        # preview at http://localhost:8080/
npm test         # data rules, timer, formats, what you need, downloads, my progress
npm run check    # validates site/data/*.json and pictures, as the publish workflow does
```

```
site/            the published website (index.html)
  js/            app.js, validate.js (data rules), classes.js (class schedule), timer.js (class timer), formats.js (block formats),
                 plan.js (how a workout reads), kit.js (what you need), download.js, progress.js (my progress), config.js
  data/          exercises.json (library), workouts.json, classes.json (class schedule), settings.json
  images/        exercise pictures and demos
tests/           automated tests     tools/       local preview server, data check
docs/            image prompts, donations
```

Updates reach every phone by themselves: bump `apex-shell-vNN` in `site/sw.js` on each change, and the app reloads into the new version (an app left open checks when it comes back and every 30 minutes). To make every phone do one full ↻ Refresh as well, change `HARD_REFRESH_ALL` in `site/js/app.js` to today's date.
