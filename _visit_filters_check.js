'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const filters = require('./assets/js/visit-filters.js');
const records = require('./assets/js/visit-hours.js').records;
const today = '2026-12-10';
const market = records['highworth-saturday-market'];
const steam = records['steam-museum-of-the-great-western-railway'];
const halo = records['highworth-recreation-centre'];
const hotel = records['the-highworth-highworth-hotel'];
assert.equal(filters.londonDate(new Date('2026-07-01T23:30:00Z')), '2026-07-02', 'UK summer midnight');
assert.equal(filters.londonDate(new Date('2026-12-10T23:30:00Z')), '2026-12-10', 'UK winter date');
assert.equal(filters.openingOn(market, today), false, 'Saturday market excluded Thursday');
assert.equal(filters.openingOn(market, '2026-12-12'), true);
assert.equal(filters.weekends(market, today), true, 'Saturday-only counts as weekend');
assert.equal(filters.openingOn(records['andrews-quality-meats'], '2026-12-13'), false, 'Sunday closure');
assert.equal(filters.openingOn(steam, '2026-12-25'), false, 'dated Christmas closure');
assert.equal(filters.openingOn(steam, '2026-12-27'), true, 'dated opening overrides unknown festive range');
assert.equal(filters.openingOn(halo, '2026-12-31'), false, 'leisure centre New Year Eve closure');
assert.equal(filters.openingOn(steam, '2026-12-31'), true, 'museum New Year Eve opening');
assert.equal(filters.openingOn(hotel, '2026-12-25'), null, 'unverified festive hours are not open');
assert.equal(filters.openingOn(undefined, today), null, 'unknown schedule');
assert.equal(filters.openingOn(hotel, '2027-01-11'), null, 'overdue schedules excluded');
assert.equal(filters.weekends(hotel, '2027-01-11'), false);
assert.equal(filters.matches(true, hotel, {dogs:true,today:true,weekends:true}, today), true);
assert.equal(filters.matches(false, hotel, {dogs:true,today:true}, today), false, 'AND combination');
assert.equal(filters.matches(true, undefined, {dogs:true,today:true}, today), false);
assert.equal(filters.matches(true, undefined, {dogs:true}, today), true, 'dog-only does not require opening hours');
assert.equal(filters.matches(false, undefined, {}, today), true, 'clear restores unknown listings');
for (const record of Object.values(records)) {
 assert(record.checked_on && record.review_due >= record.checked_on && record.source_urls.length);
 assert(record.weekly_open_days.every(day => Number.isInteger(day) && day >= 0 && day <= 6));
}
let count=0, friendly=0, red=0;
for (const file of fs.readdirSync('visit').filter(x=>x.endsWith('.html'))) {
 const source = fs.readFileSync('visit/'+file,'utf8');
 assert(source.includes('class="visit-filters" hidden'), 'progressive enhancement');
 assert(!source.includes('class="dog-status '), 'old boxes removed');
 assert(!/<summary[^>]*>Dogs: not confirmed<\/summary>/.test(source), 'unknown dog badges do not expand');
 assert(!source.includes('class="source-check"'), 'listing evidence moved to credits');
 assert.equal((source.match(/<details class="sources"/g)||[]).length,1, 'one source panel');
 const listingCount = (source.match(/data-listing-id=/g)||[]).length;
 assert.equal((source.match(/<(?:details|span) class="dog-access /g)||[]).length,listingCount);
 count+=listingCount;friendly+=(source.match(/data-dog-friendly="true"/g)||[]).length;
 red+=(source.match(/dog-access--red/g)||[]).length;
}
assert.equal(count,63);assert.equal(friendly,5);assert.equal(red,1);
console.log('PASS: UK dates, opening exceptions, stale/unknown hours, weekend semantics, combined filters and 63 badge records.');
