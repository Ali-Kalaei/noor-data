'use strict';
// Yearly data updater. Needs Node 18+, no dependencies.
//   node tools/update-data.js salat  [year]   run on 1 January: monthly timings from the mosque site
//   node tools/update-data.js events [jalaliYear]   run after 1 Farvardin: Iranian events from time.ir
//   node tools/update-data.js auto    what the weekly job runs: fetches only the current year's data if missing
// Writes js/salat.js and js/events.js (loaded by index.html). Both files are rewritten atomically
// and only if the new data passes validation, so a failed run never damages the app.
// Pass --from=<dir|file> to parse saved HTML instead of fetching (used by the tests).
const fs = require('fs');
const path = require('path');

const SALAT_URL = 'https://1god.org/alrasool/public/monthlysalattimings/';
const EVENTS_URL = 'https://www.time.ir/event-year';
const CRAWL_DELAY_MS = 15000; // 1god.org robots.txt asks for a 15 s delay between requests
const HEADERS = { // the mosque's firewall rejects clients without browser-style headers
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9'
};
const root = path.join(__dirname, '..');
// The page does not print an address: Masjid AlRasool AlAkram (Houston area). Times are used for cities within radiusKm.
const PLACE = { name: 'Masjid AlRasool AlAkram, Houston', lat: 29.62, lon: -95.63, radiusKm: 60 };
const pad = n => String(n).padStart(2, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(url + ' -> HTTP ' + res.status);
  return res.text();
}
const text = h => h.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const digits = s => s.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

// ---- Salat timings (one HTML page per month) ----
const clock = s => { // "5:25 AM" -> minutes after midnight
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(s);
  if (!m) throw new Error('bad time "' + s + '"');
  return (+m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2];
};
// -> [[imsak, fajr, sunrise, dhuhr, sunset, maghrib], ...] indexed by day-1.
// The site's "Midnight" column is unreliable (AM/PM typos), so it is ignored; the app computes it.
function parseMonth(html) {
  const body = (/<tbody>([\s\S]*?)<\/tbody>/.exec(html) || [])[1];
  if (!body) throw new Error('no timetable found');
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r => {
    const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => text(c[1]));
    if (cells.length < 7) throw new Error('short row');
    return [+cells[0], ...cells.slice(1, 7).map(clock)];
  });
}
function checkMonth(rows, year, month) {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (rows.length !== days) throw new Error(`month ${month}: ${rows.length} rows, expected ${days}`);
  rows.forEach(([d, ...t], i) => {
    if (d !== i + 1) throw new Error(`month ${month}: day ${d} out of order`);
    for (let k = 1; k < 6; k++) if (!(t[k] > t[k - 1])) throw new Error(`month ${month} day ${d}: times not increasing`);
  });
}
async function salat(year, from) {
  const days = {};
  for (let m = 1; m <= 12; m++) {
    const html = from ? fs.readFileSync(path.join(from, `m${m}.html`), 'utf8') : await get(SALAT_URL + m);
    let rows = parseMonth(html);
    // The site's table always has a 29 February row; drop it in non-leap years.
    if (m === 2 && rows.length === 29 && new Date(Date.UTC(year, 2, 0)).getUTCDate() === 28) rows = rows.slice(0, 28);
    checkMonth(rows, year, m);
    rows.forEach(([d, ...t]) => { days[pad(m) + '-' + pad(d)] = t; });
    if (!from && m < 12) await sleep(CRAWL_DELAY_MS);
  }
  return days;
}

// ---- Iranian events (one page lists the whole Jalali year) ----
const FA_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const monthIndex = s => FA_MONTHS.indexOf(s.replace(/‌/g, '').replace('اَمرداد', 'مرداد').replace(/[ً-ٟ]/g, ''));
// Gregorian ISO date for each Jalali (month, day) of a Jalali year, using the platform calendar.
function jalaliToIso(jy) {
  const map = {};
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  for (let t = Date.UTC(jy + 621, 2, 15); t < Date.UTC(jy + 622, 2, 25); t += 864e5) {
    const p = {}; fmt.formatToParts(t).forEach(x => { p[x.type] = +x.value; });
    if (p.year === jy) map[p.month + '-' + p.day] = new Date(t).toISOString().slice(0, 10);
  }
  return map;
}
function parseEvents(html, jy) {
  const iso = jalaliToIso(jy), out = [];
  const sections = html.split(/<h2[^>]*>/).slice(1);
  for (const sec of sections) {
    const head = text(sec.split('</h2>')[0]);
    const mm = /مناسبت.?های ماه (.+)/.exec(head);
    if (!mm) continue;
    const m = monthIndex(mm[1].trim()) + 1;
    if (!m) throw new Error('unknown month ' + mm[1]);
    for (const it of sec.split('</h2>')[1].split(/<div class="[^"]*root">(?=<span class="[^"]*__date)/).slice(1)) {
      const date = /__date([^"]*)">([\s\S]*?)<\/span>/.exec(it), title = /_title[^"]*">([\s\S]*?)<\/span>/.exec(it);
      const other = /__otherBase[^"]*">([\s\S]*?)<\/span>/.exec(it);
      if (!date || !title) continue;
      const d = +digits(text(date[2])).split(' ')[0];
      const day = iso[m + '-' + d];
      if (!day) throw new Error(`no date for ${m}/${d}`);
      out.push({ date: day, fa: text(title[1]), holiday: /holiday/.test(date[1]) || /__event[^"]*holiday/.test(it),
        alt: other ? text(other[1]).replace(/^\[|\]$/g, '').trim() : '' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function checkEvents(list) {
  if (list.length < 100) throw new Error('only ' + list.length + ' events found');
  const days = new Set(list.map(e => e.date));
  if (!list.some(e => e.holiday) || days.size < 80) throw new Error('events look incomplete');
}
// "alt" brackets name a Hijri or Gregorian date; Hijri ones are kept so the app can match them.
const HIJRI = ['محرم', 'صفر', 'ربیع الاول', 'ربیع الثانی', 'جمادی الاول', 'جمادی الثانی', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذی القعده', 'ذی الحجه'];
// time.ir spells some months differently (ذوالقعده / جمادی الثانیه), so names are compared in a normalised form.
const flat = s => s.replace(/[\u200c\s]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/^ذی/, 'ذو').replace(/ه$/, '');
function hijriOf(alt) {
  const m = /^(\d+)\s+(.+)$/.exec(digits(alt));
  const i = m ? HIJRI.findIndex(h => flat(h) === flat(m[2])) : -1;
  return i < 0 ? null : (i + 1) + '-' + m[1];
}

// ---- Output: JS bundles the widget loads with <script> (no network needed on the TV) ----
function readBundle(file, name) {
  try { return JSON.parse(new RegExp('const ' + name + ' = (.*);\\n').exec(fs.readFileSync(file, 'utf8'))[1]); }
  catch (e) { return {}; }
}
function writeBundle(file, name, comment, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, `// ${comment}\nconst ${name} = ${JSON.stringify(data)};\nif (typeof module !== 'undefined') module.exports = ${name};\n`);
  fs.renameSync(tmp, file);
  // Plain JSON copy for hosting: the TV refreshes from it when DATA_URL is set (see js/data.js).
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', name.toLowerCase() + '.json'), JSON.stringify(data));
}
const jalaliYearNow = () => +new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { year: 'numeric' }).format(Date.now()).split(' ')[0];
const bundle = name => { const f = path.join(root, 'js', name + '.js'); return [f, readBundle(f, name.toUpperCase())]; };
const isYear = y => /^\d+$/.test(y);
// A new year's table identical to last year's means the mosque has not published it yet.
const isStale = (prev, next) => !!prev && JSON.stringify(prev) === JSON.stringify(next);
async function runSalat(year, from) {
  const [file, all] = bundle('salat');
  const fresh = await salat(year, from);
  if (isStale(all[year - 1], fresh)) throw new Error('the site still shows last year\'s table; not saved (will retry)');
  all[year] = fresh;
  all.place = PLACE;
  for (const y of Object.keys(all)) if (isYear(y) && +y < year - 1) delete all[y]; // keep this and last year
  writeBundle(file, 'SALAT', 'Generated by tools/update-data.js salat. SALAT[year]["MM-DD"] = [imsak, fajr, sunrise, dhuhr, sunset, maghrib] in minutes.', all);
  console.log('salat', year, Object.keys(all[year]).length, 'days written');
}
async function runEvents(jy, from) {
  const html = from ? fs.readFileSync(from, 'utf8') : await get(EVENTS_URL);
  const list = parseEvents(html, jy).map(e => ({ ...e, h: hijriOf(e.alt) }));
  checkEvents(list);
  const [file, all] = bundle('events');
  all[jy] = list;
  for (const y of Object.keys(all)) if (isYear(y) && +y < jy - 1) delete all[y];
  writeBundle(file, 'EVENTS', 'Generated by tools/update-data.js events (source: time.ir). EVENTS[jalaliYear] = [{date, fa, holiday, alt, h}].', all);
  console.log('events', jy, list.length, 'written');
}
async function main() {
  const [kind, arg] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const from = (process.argv.find(a => a.startsWith('--from=')) || '').slice(7) || null;
  if (kind === 'salat') await runSalat(+arg || new Date().getFullYear(), from);
  else if (kind === 'events') await runEvents(+arg || jalaliYearNow(), from);
  else if (kind === 'auto') { // scheduled weekly: fetch only what the current year is still missing
    const year = new Date().getFullYear(), jy = jalaliYearNow();
    let failed = 0;
    if (!bundle('salat')[1][year]) await runSalat(year).catch(e => { failed++; console.error('salat FAILED:', e.message); });
    if (!bundle('events')[1][jy]) await runEvents(jy).catch(e => { failed++; console.error('events FAILED:', e.message); });
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', 'checked.json'), JSON.stringify({ checked: new Date().toISOString().slice(0, 10), salatYear: year, eventsYear: jy }));
    if (failed) process.exit(1);
  } else {
    console.log('usage: node tools/update-data.js salat [year] | events [jalaliYear] | auto   (--from=<path> uses saved HTML)');
    process.exit(1);
  }
}
if (require.main === module) main().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
module.exports = { isStale, parseMonth, checkMonth, parseEvents, checkEvents, hijriOf, clock, jalaliToIso };
