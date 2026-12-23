const puppeteer = require('puppeteer-core');
const fs = require('fs');
const OUT = __dirname + '/img/';
fs.mkdirSync(OUT, { recursive: true });
const WEB = 'http://localhost:3000';
const only = process.argv[2];
const plan = [
  ['admin@demo.school', [['admin-dashboard', '/dashboard'], ['students-list', '/students'], ['student-overview', '/students/2'], ['student-grades', '/students/2?tab=grades'],
    ['student-attendance', '/students/2?tab=attendance'], ['student-development', '/students/2?tab=development'], ['student-ai', '/students/2?tab=ai'],
    ['attendance-reports', '/attendance?tab=reports'], ['exams-list', '/examinations'], ['exam-detail', '/examinations/2'], ['announcements', '/announcements'],
    ['people', '/admin/people'], ['school-admin', '/admin/school'], ['school-classes', '/admin/school?tab=classes'], ['school-grading', '/admin/school?tab=grading'], ['reports', '/reports'], ['moderation', '/moderation'],
    ['curriculum', '/curriculum'], ['profile', '/profile']]],
  ['principal@demo.school', [['principal-ai', '/ai']]],
  ['counselor@demo.school', [['counselor-dashboard', '/dashboard']]],
  ['teacher1@demo.school', [['teacher-dashboard', '/dashboard'], ['attendance-record', '/attendance'], ['attendance-explanations', '/attendance?tab=explanations'], ['homework-teacher', '/homework'],
    ['homework-detail', '/homework/1'], ['exam-marks', '/examinations/4'], ['messages-teacher', '/messages'], ['meetings-teacher', '/meetings'], ['ai-teacher', '/ai'], ['timetable-teacher', '/timetable']]],
  ['parent1@demo.school', [['parent-dashboard', '/dashboard'], ['parent-attendance', '/attendance'], ['parent-homework', '/homework'], ['parent-messages', '/messages'],
    ['parent-meetings', '/meetings'], ['parent-child', '/students/1?tab=grades'], ['parent-portfolio', '/students/1?tab=portfolio'], ['notifications', '/notifications'], ['parent-timetable', '/timetable']]],
  ['student1@demo.school', [['student-dashboard', '/dashboard'], ['student-homework', '/homework'], ['student-portfolio', '/students/1?tab=portfolio']]],
  ['superadmin@slppcs.local', [['superadmin-schools', '/admin/schools']]],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-first-run'] });
  const issues = [];
  if (!only) {
    const page = await browser.newPage(); await page.setViewport({ width: 1366, height: 820 });
    await page.goto(`${WEB}/login`, { waitUntil: 'networkidle0' }); await sleep(500);
    await page.screenshot({ path: OUT + 'login.jpg', type: 'jpeg', quality: 82 }); await page.close();
  }
  for (const [email, all] of plan) {
    const pages = only ? all.filter(([n]) => only.split(',').includes(n)) : all;
    if (!pages.length) continue;
    const ctx = await browser.createIncognitoBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1366, height: 820 });
    let cur = '';
    page.on('response', (r) => { if (r.url().includes(':4300') && r.status() >= 400) issues.push(`${email} ${cur}: ${r.status()} ${r.url()}`); });
    await page.goto(`${WEB}/login`, { waitUntil: 'networkidle0' });
    await page.type('input[type=email]', email); await page.type('input[type=password]', 'Demo@12345');
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {}), page.click('button[type=submit]')]);
    await sleep(1200);
    for (const [name, url] of pages) {
      cur = url;
      await page.goto(WEB + url, { waitUntil: 'networkidle0', timeout: 90000 }).catch((e) => issues.push(`${url} nav ${e.message}`));
      await sleep(/ai/.test(url) ? 7000 : 3500);
      if (name === 'messages-teacher' || name === 'parent-messages') {
        const list = await page.$x("//main//*[contains(@class,'MuiListItemButton-root')]");
        if (list[0]) { await list[0].click(); await sleep(1500); }
      }
      await page.screenshot({ path: OUT + name + '.jpg', type: 'jpeg', quality: 85, clip: { x: 0, y: 0, width: 1366, height: 860 }, captureBeyondViewport: false });
    }
    await ctx.close();
  }
  await browser.close();
  console.log(issues.length ? issues.join('\n') : 'no API errors');
})().catch((e) => { console.error(e); process.exit(1); });
