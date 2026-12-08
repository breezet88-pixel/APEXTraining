// Apex Training site settings. Change `repo` if the GitHub repository is renamed or moved.
export const SITE = {
  name: 'Apex Training',
  coach: 'Breeze Kobola', // shown to members wherever the app talks about the coach
  repo: 'breezet88-pixel/APEXTraining', // where the coach page saves changes
  branch: 'main',
  root: 'site',                          // folder in the repository that GitHub Pages publishes
  timezone: 'Africa/Johannesburg',       // South African time: decides "today" for class dates and the class schedule
  inbox: 'https://apex-inbox.breezet88-pixel.workers.dev', // the Apex Training inbox (worker/inbox.js): problem reports and visit counts. Empty: switched off
};
