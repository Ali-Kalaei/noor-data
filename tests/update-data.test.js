const assert = require('assert');
const U = require('../tools/update-data.js');
const row = (d, t) => '<tr><td>' + d + '</td>' + t.map(x => '<td>' + x + '</td>').join('') + '<td>11:29 AM</td></tr>';
const html = '<table><tbody>' + row(1, ['5:25 AM', '5:45 AM', '7:00 AM', '12:12 PM', '5:23 PM', '5:43 PM']) + row(2, ['5:26 AM', '5:46 AM', '7:00 AM', '12:12 PM', '5:23 PM', '5:43 PM']) + '</tbody></table>';
const rows = U.parseMonth(html);
assert.deepStrictEqual(rows[0], [1, 325, 345, 420, 732, 1043, 1063]);
assert.strictEqual(U.clock('12:05 AM'), 5); assert.strictEqual(U.clock('12:05 PM'), 725);
assert.throws(() => U.checkMonth(rows, 2026, 1), /2 rows/);                        // wrong day count is rejected
assert.throws(() => U.checkMonth([[1, 9, 8, 7, 6, 5, 4]], 2026, 2), /rows|increasing/);
assert.throws(() => U.parseMonth('<html>blocked</html>'), /no timetable/);          // block page is never accepted
assert.strictEqual(U.hijriOf('۱۳ رجب'), '7-13'); assert.strictEqual(U.hijriOf('March 21'), null);
assert.strictEqual(U.hijriOf('۱ شوال'), '10-1');
assert.strictEqual(U.hijriOf('۱۰ ذوالحجه'), '12-10'); assert.strictEqual(U.hijriOf('۳ جمادی الثانیه'), '6-3'); assert.strictEqual(U.hijriOf('۱ ذوالقعده'), '11-1');
assert.strictEqual(U.jalaliToIso(1405)['1-1'], '2026-03-21'); assert.strictEqual(U.jalaliToIso(1405)['12-29'], '2027-03-20');
const ev = (d, m, t, extra = '') => '<div class="x_root"><span class="x_root__date ' + extra + '">' + d + '<!-- --> <!-- -->' + m + '</span><span class="x__event ' + extra + '"><span class="y_title   ">' + t + '</span></span></div>';
const page = '<h2 class="a">مناسبت‌های ماه فروردین</h2>' + ev(1, 'فروردین', 'جشن نوروز', 'holiday') + ev(3, 'فروردین', 'روز تست') + '<h2 class="a">مناسبت‌های ماه اسفند</h2>' + ev(5, 'اسفند', 'روز دیگر');
const list = U.parseEvents(page, 1405);
assert.deepStrictEqual(list.map(e => [e.date, e.holiday]), [['2026-03-21', true], ['2026-03-23', false], ['2027-02-24', false]]);
assert.throws(() => U.checkEvents(list), /only 3/);                                  // a stub page is never accepted
const y1 = { '01-01': [1, 2, 3, 4, 5, 6] }, y2 = { '01-01': [1, 2, 3, 4, 5, 7] };
assert(U.isStale(y1, JSON.parse(JSON.stringify(y1))));               // same table as last year: not accepted
assert(!U.isStale(y1, y2)); assert(!U.isStale(undefined, y2));       // a changed table, or no prior year, is accepted
console.log('PASS update-data');
