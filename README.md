# Apex Training

A **free** workout app for **everyone**, built around Breeze's own workouts. The heart of it is the **Workout Library**: the coach's own workouts (for anyone, at home, outdoors or at any gym, added whenever the coach likes) plus workouts from the classes the coach runs, each with what you need (and what to use instead) and its YouTube playlist. The classes at Virgin Active are mentioned, with a link to the timetable, but the app is not only for gym members. Members can **download any workout** (one, or several together in one file) or save it for offline use, run the **class timer** the coach used (it calls out each exercise), look up exercises in the **exercise library** (or search Google for anything not in it), and comment. There is no daily workout: the coach adds workouts any time. Every workout is created by the coach. Only the coach can add, change or remove anything.

It runs entirely on **GitHub**, free, with no server to look after:

| Part | Where it lives |
|---|---|
| Website (member app + coach page) | **GitHub Pages**, published from the `site/` folder |
| Workout Library (the coach's classes), class schedule (weekly timetable, ad hoc classes, class type descriptions), exercise library (155 exercises), donation settings | files in `site/data/` in this repository |
| Exercise pictures | files in `site/images/` in this repository |
| Problem reports and visit counts | the **Apex Training inbox**: a small free Cloudflare Worker with a database (`worker/inbox.js`), set up with `tools/deploy-inbox.mjs` |
| My progress (each member's logged workouts and best lifts), which workouts they have seen | only on the member's own phone |
| Comments & reviews | this repository's **GitHub Discussions**, shown with [giscus](https://giscus.app): a members' **Comments** page for general feedback, plus comments under each workout |

| Who | Can |
|---|---|
| **Anyone** | view workouts, download or save any workout for offline use, run the class timer, read comments, donate (optional). No account needed. |
| **Members with a free GitHub account** | everything above, plus post comments and reactions |
| **The coach** | add, edit and remove everything, from the coach page (`/admin.html`). Saving writes to this repository with the coach's own GitHub key, so GitHub itself guarantees only the coach can change content. |

Free to use for everyone; donations are voluntary and unlock nothing. GitHub's Pages terms allow donation buttons. GitHub Pages has no visitor limit, only a soft 100 GB/month bandwidth guideline (roughly 100,000 workout views a month with pictures).

## One-time setup

1. **Publish the site**: repository *Settings* → *Pages* → *Build and deployment* → Source: **GitHub Actions**. Then *Actions* → *Check and publish* → *Run workflow* (or push any change). The site appears at **https://breezet88-pixel.github.io/APEXTraining/**.
2. **Coach key**: open `…/APEXTraining/admin.html` and follow the steps on screen to create a *fine-grained personal access token* for this repository only (Contents: Read and write; Discussions: Read). Paste it to sign in.
3. **Comments** (optional): coach page → *Comments* tab: switch on Discussions, add a "Workout comments" category, install the giscus app, tap *Find my settings*, save.
4. **Donations** (optional): coach page → *Donations* tab. Either a payment link (see [docs/donations.md](docs/donations.md) for South African payment links) or phone numbers members can call for donation details, or both. With phone numbers, the Support page says "If you would like to support Coach Breeze with a donation, contact him directly at … for details" with a WhatsApp button for each number (it opens a chat with a first message ready to send).

## Everyday use

- **Exercise library**: coach page → *Exercise library*. It holds your 155 exercises (kettlebell, dumbbell, light barbell, Skillmill, SkiErg, rower, sandbag, medicine ball, mat and bodyweight), each with a moving demo, with their movement descriptions, image cues, equipment safety notes and sources. Each one has a **✨ Create image prompt** button built from its image cue ([docs/image-prompts.md](docs/image-prompts.md)); upload the picture **once** there and every workout using that exercise shows it. The list shows how many pictures are still missing.
- **Home screen**: members open the app on a short home screen: what Apex Training is, a big *Start the latest workout* button, a swipeable strip of exercise pictures, the day's music, a *Move of the day*, three steps and, last, a small *Train with Breeze in person* note linking to the classes. On phones the navigation sits at the bottom like an app (Home, Workouts, Exercises, Progress, Classes, and Comments once you add your Facebook or Instagram link). *Classes* shows your timetable for the week (plus a *Breeze's classes at Virgin Active* button once you paste that link under coach app → Schedule → Your classes on Virgin Active) (Monday to Sunday, today highlighted, extra classes included) with each class type's description and a link to its Virgin Active page, and there is a ↻ Refresh button at the bottom of every page (members and coach): a hard refresh that fetches fresh copies of every file, past the phone's cache, keeping workouts saved for offline use. When a new version is published, the members' app loads it by itself on the next open (not in the middle of the timer or while typing: then it says a new version is ready). The coach app has its own bottom menu: Workouts, Exercises, Schedule, Music and More (comments, donations, members' app, sign out).
- **Workouts tab**: every workout you have uploaded, newest first, with search and filters. Members tap one to redo it, tap *⬇ Download* on its card, or tick *Select* on several and download them together in one file (phones block several downloads in a row). Workouts posted since a member's last visit get a red number on the tab and a *New* label; the phone remembers what it has seen, and nothing is sent anywhere.
- **Comments**: members comment on Breeze Kobola's Facebook and Instagram. Add the links in the coach app under *More → Comments: Facebook & Instagram*; until then the buttons and the *Comments* tab are hidden.
- **Music**: coach app → *Music*: paste the day's YouTube playlist. Each workout also keeps its own *Class playlist*. Members tap *🎵 Music* at the top of any page for the Music library: the day's playlist plus every class's playlist, newest first, each opening YouTube (in their own YouTube account if they are signed in).
- **Apex Training Admin app**: open `…/APEXTraining/admin.html` on your phone and tap *Install app* (or Safari → Share → *Add to Home Screen*). It installs as its own app, **Apex Training Admin**, and remembers your key on your own phone so you stay signed in.
- **Class schedule**: coach page → *Class schedule*. Your weekly timetable (day, time, class type, club), **ad hoc classes** (date, time, class type, club) and a **short description of each class type** (Grid, Lift Club, Hyrox…), which members see on every workout of that type. It started from the timetable in your income and spending app; change it here any time.
- **Add a workout**: coach page → *Workout Library* → **+ New workout**. *What are you adding?* starts on **🏋️ My own workout** (no class, club or time: just a name, a date, the type such as Full body or HIIT, and the exercises). Choose **📅 A workout from one of my classes** for a class: *Your classes* also lists today's and yesterday's classes from the schedule with **+ Add workout**, and the date, time, club, class type and name are **filled in from your schedule**. Members can filter *Breeze's workouts* / *From classes* / *🧰 No equipment*.
- **🧰 What you need**: every workout shows what members need and what to use if they don't have it ("No dumbbells? Use two filled water bottles…"). It is worked out from the exercises; tap *✏️ Change this list* on the workout to write your own.
  1. **⏱ Class timer** (set it first): **Blocks**, Intervals (work / rest / rounds, optional longer rest between rounds, circuit or station by station), Tabata, EMOM, AMRAP or For time, plus optional notes and a screenshot of your timer app. **Blocks** is for classes whose timing changes part-way ("A) Every 2:30 x 4, B) E2MOM x 4, C) 40:20 x 6"): add as many work and rest blocks as you need. They are numbered in order (Work 1, Rest 1, Work 2…) and can be named ("A", "Warm up"); each work block has its own time per round (minutes and seconds), rounds, optional rest after each round, and the exercises done in it, either all together each round or taking turns. Members get a timer that runs it, showing the block and round and calling out each exercise, rest, what is next and 3-2-1 in the phone's own voice (off with the sound button). **🎙 My voice** (under More) lets you record every phrase the timer says in your own voice: it prompts you one phrase at a time (Record, Stop, Listen, Keep), tidies the sound and saves it with the app. Members then hear your voice, with the phone's voice filling in anything not yet recorded, and can switch between Coach's voice and Phone voice on the timer. New exercises in new workouts are added to the list to record.
  2. **🎤 Talk it through, or paste your notes**: tap *Start talking* (Chrome, Edge, Safari), type, paste notes, or **upload a text file** from your notes app. Notes work best one exercise per line, e.g. `Timer: 40/20 x 4`, `10 kettlebell swings`, `12 goblet squats`. For handwritten notes or a screenshot, use your phone's "copy text from photo" (Google Lens, or Live Text on iPhone) and paste. Tap **Draft my workout**: exercises are matched to your library with sets, reps, time and rest, timers like "40 on 20 off", "20 minute AMRAP", "E2MOM x 6" or "Tabata" are picked up, and it only asks about what it couldn't work out. **Programme sheets** work too: paste the text with its blocks ("Warm up: Mobility x 5 mins", "A) Every 2.30 x 4" or "Block A" with the timing underneath, "B) E2mom x 4", "C) 40:20 x 6") and each block becomes a timer block with its exercises ticked; set-by-set lines ("Set 2 - 8 reps @ 70%"), RPE, options and regressions go into the exercise notes, and the sheet's heading names the workout. Other names coaches use are understood (shoulder press, press-ups, RDL, star jumps, 7es for 7 each side, S/A for single arm, DB/KB).
  3. **📷 Pictures & screenshots**: add as many as you need (up to 20 per workout, choose several at once): whiteboard, timer, notes, the class. Add captions and put them in order. Big photos are made smaller automatically.
  4. Check and edit everything, add the **YouTube playlist** link(s) you played, then *Save*. You can also build or change a workout by hand: *Add from the library* (type a few letters, e.g. "swing", or tap a group, then tap the exercise; Enter adds the top match); change any exercise with its *Change* button (the same search, and your sets, reps and notes stay), or *Exercise not in the library* (members get a Google link for those). The drafting runs on the phone or computer itself: no account and no cost.
- Changes reach members **about a minute** after saving, once GitHub Pages has republished.
- **My progress**: members tap *✓ I did this workout* on a workout (or at the end of the class timer) and can note the weight and reps per exercise. The *Progress* tab shows only the current week (Monday to Sunday, the days trained ticked, and that week's workouts), then the streaks that apply (weeks in a row, days in a row, and the best ever when it is longer), then personal bests; each exercise shows "your last time" and "your best". **% weights**: on exercises whose notes say "@ 70%" (Lift Club), members add their best lift (or it is estimated from what they logged) and see their kilograms for each percentage, rounded to 2.5 kg; their best lifts are listed on the Progress page. No sign-in: it is kept only on the member's phone, with a backup file they can save and load on a new phone.
- **Report a problem**: at the bottom of every page, and on each workout and exercise ("Something wrong? Report it"). Reports are anonymous (what they type, the page, and the phone type). New reports are flagged on the coach app: a red number on *More* and a banner on the Workout Library. Read them under *More → Members*, mark them fixed or delete them. They are deleted after 12 months.
- **Visitors**: *More → Members* shows visitors and pages opened today, in the last 7 and 30 days, day by day, and the most opened workouts and exercises. Counted without cookies or personal details (see Privacy below).
- **Moderating comments**: on GitHub → *Discussions*: delete, hide, lock or block.
- **Health note**: workouts, the class timer and downloads say to train within your limits and to check with a doctor first if injured, unwell, pregnant or new to exercise.
- **Installing on phones**: members open the site and tap *Install app* (Android, Windows, Mac, Chromebook) or Safari → Share → *Add to Home Screen* (iPhone/iPad).

## Good to know

- The repository must be **public** for free GitHub Pages and comments, so everything in it is public, including workouts marked *hidden* (they are just not shown in the app) and your class schedule.
- Pictures: PNG, JPG, WebP or GIF up to 5 MB each; around 300 KB each keeps the site fast.
- Every save is a normal commit, so the full history is kept and any mistake can be undone on GitHub.
- The coach key lives only in your browser. Use *Sign out* on shared devices; if a key is ever exposed, delete it on GitHub (Settings → Developer settings → Personal access tokens).
- **Privacy (POPIA)**: members see a plain-English *Privacy* page (footer). Visit counts store only the page and day and whether it was a phone's first visit that day: no names, no IP addresses, no cookies, no device ids, and Cloudflare request logs stay off, so a count cannot be traced to a person. Members can switch counting off on the Privacy page, and phones with Global Privacy Control are never counted. Problem reports are anonymous and deleted after 12 months. *My progress* (with best lifts) and the list of workouts a member has seen never leave the member's phone. Comments are posted under the social network's own privacy terms.
- **The inbox** is set up at `https://apex-inbox.breezet88-pixel.workers.dev` (Cloudflare free plan; reports and counts need no further setup). To set it up again or on another account: create a free Cloudflare account and an API token (*Edit Cloudflare Workers* template plus *D1 Edit*), then run `CLOUDFLARE_API_TOKEN=… node tools/deploy-inbox.mjs`. Put the address it prints in `site/js/config.js` (`inbox`) and in `connect-src` in `site/index.html` and `site/admin.html`. With `inbox` empty, *Report a problem* and visit counting are switched off. After changing `worker/inbox.js`, run the script again to update it.

## For developers

No dependencies and no build step: plain HTML, CSS and JavaScript modules.

```
npm start        # preview at http://localhost:8080/ (coach page: /admin.html)
npm test         # data rules, GitHub save logic (against a GitHub stand-in), drafting, my progress, the inbox (on a local database)
npm run check    # validates site/data/*.json and pictures, as the publish workflow does
```

```
site/            the published website
  index.html     member app          admin.html   coach page
  js/            app.js, admin.js, github.js (saving), validate.js (data rules), draft.js (talk/notes → workout),
                 classes.js (class schedule), kit.js (what you need), timer.js (class timer), download.js, progress.js (my progress),
                 inbox.js (report a problem, visit counts), config.js
  data/          exercises.json (library), workouts.json, classes.json (class schedule), settings.json
  images/        exercise pictures
worker/          inbox.js: the Apex Training inbox (Cloudflare Worker: problem reports, visit counts)
tests/           automated tests     tools/       local preview server, data check, deploy-inbox.mjs
docs/            image prompts, donations
```
