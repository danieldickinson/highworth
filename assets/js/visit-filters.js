/* Visitor filters: published days, not live opening status. No dependencies. */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    var filters = factory();
    var fallback = window.HighworthVisitHours;
    if (location.hostname !== 'discoverhighworth.com' || !window.fetch || !window.AbortController) {
      filters.init(document, window, fallback);
      return;
    }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 2500);
    fetch('/api/visit-hours', {signal: controller.signal})
      .then(function (response) {
        if (!response.ok) throw new Error('Schedule request failed');
        return response.json();
      })
      .then(function (data) {
        if (data.schema_version !== 1 || !data.records || typeof data.records !== 'object')
          throw new Error('Unexpected schedule format');
        return data;
      })
      .catch(function () { return fallback; })
      .then(function (catalog) { clearTimeout(timer); filters.init(document, window, catalog); });
  }
})(function () {
  'use strict';
  function londonDate(instant) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(instant);
    function part(type) { return parts.find(function (p) { return p.type === type; }).value; }
    return part('year') + '-' + part('month') + '-' + part('day');
  }
  function current(record, date) {
    return !!(record && record.checked_on <= date && record.review_due >= date);
  }
  function openingOn(record, date) {
    if (!current(record, date)) return null;
    if (Object.prototype.hasOwnProperty.call(record.exceptions, date)) return record.exceptions[date];
    var range = record.exceptions_ranges.find(function (r) { return r.from <= date && r.to >= date; });
    if (range) return range.open;
    return record.weekly_open_days.indexOf(new Date(date + 'T12:00:00Z').getUTCDay()) !== -1;
  }
  function weekends(record, date) {
    return current(record, date) && (record.weekly_open_days.indexOf(0) !== -1 || record.weekly_open_days.indexOf(6) !== -1);
  }
  function matches(dogsWelcome, record, filters, date) {
    return (!filters.dogs || dogsWelcome) && (!filters.today || openingOn(record, date) === true) && (!filters.weekends || weekends(record, date));
  }
  function init(doc, win, catalog) {
    var form = doc.querySelector('.visit-filters');
    if (!form) return;
    if (catalog === undefined) catalog = win.HighworthVisitHours;
    var records = catalog ? catalog.records : {};
    var main = doc.querySelector('main');
    var listings = Array.from(main.querySelectorAll('[data-listing-id]'));
    var sections = Array.from(main.querySelectorAll('section.block'));
    var inputs = ['dogs', 'today', 'weekends'].map(function (name) { return form.elements.namedItem(name); });
    var result = form.querySelector('.filter-results');
    var empty = doc.querySelector('.filter-empty');
    var help = form.querySelector('.filter-help');
    var initialHelp = help.textContent;
    var hiddenByFilter = new Set();
    function hide(el) {
      if (!el.hidden) { el.hidden = true; el.setAttribute('data-visit-hidden', ''); hiddenByFilter.add(el); }
    }
    function restore() {
      hiddenByFilter.forEach(function (el) { el.hidden = false; el.removeAttribute('data-visit-hidden'); });
      hiddenByFilter.clear();
    }
    // Keep practical hours beside each venue and their evidence in the page credits.
    var sourcePanel = main.querySelector('details.sources');
    var sourceList;
    if (sourcePanel) {
      var sourceHeading = doc.createElement('h3'); sourceHeading.textContent = 'Opening information';
      sourceList = doc.createElement('ul'); sourceList.className = 'opening-source-notes';
      sourcePanel.appendChild(sourceHeading); sourcePanel.appendChild(sourceList);
    }
    listings.forEach(function (el) {
      var record = records[el.dataset.listingId];
      if (!record) return;
      var details = doc.createElement('details');
      details.className = 'opening-details';
      var summary = doc.createElement('summary'); summary.textContent = 'Published opening hours';
      var p = doc.createElement('p'); p.textContent = record.summary;
      var evidence = doc.createElement('li');
      evidence.textContent = record.name + ' — checked ' + record.checked_on + '. ' + (record.source_date_note || '') + ' ';
      record.source_urls.forEach(function (url, index) {
        if (!/^https?:\/\//i.test(url)) return;
        if (index) evidence.appendChild(doc.createTextNode(' · '));
        var a = doc.createElement('a'); a.href = url; a.textContent = index ? 'Additional opening source' : 'Official opening information'; evidence.appendChild(a);
      });
      if (sourceList) sourceList.appendChild(evidence);
      details.appendChild(summary); details.appendChild(p);
      var target = el.querySelector('.card-body') || el;
      var before = target.querySelector('.source-check, .card-link');
      target.insertBefore(details, before && before.parentNode === target ? before : null);
    });
    function update() {
      restore();
      var date = londonDate(new Date());
      var filters = {dogs: inputs[0].checked, today: inputs[1].checked, weekends: inputs[2].checked};
      var active = filters.dogs || filters.today || filters.weekends;
      var count = 0;
      listings.forEach(function (el) {
        if (matches(el.dataset.dogFriendly === 'true', records[el.dataset.listingId], filters, date)) count++;
        else hide(el);
      });
      if (active) Array.from(main.children).forEach(function (child) {
        if (!child.classList.contains('visit-tools') && !child.classList.contains('review-note') && !child.classList.contains('sources') && !child.querySelector('[data-listing-id]')) hide(child);
      });
      if (active) sections.forEach(function (section) {
        var found = Array.from(section.querySelectorAll('[data-listing-id]')).some(function (el) { return !el.hidden; });
        if (!found) { hide(section); return; }
        Array.from(section.children).forEach(function (child) {
          if (child.classList.contains('section-head')) {
            var lede = child.querySelector('.lede'); if (lede) hide(lede);
          } else if (!child.hasAttribute('data-listing-id') && !Array.from(child.querySelectorAll('[data-listing-id]')).some(function (el) { return !el.hidden; })) hide(child);
        });
      });
      var shownDate = new Intl.DateTimeFormat('en-GB', {weekday:'long', day:'numeric', month:'long', timeZone:'Europe/London'}).format(new Date(date+'T12:00:00Z'));
      result.textContent = active ? count + ' of ' + listings.length + ' places match' + (filters.today ? ' · ' + shownDate : '') : 'Showing all ' + listings.length + ' places';
      empty.hidden = !active || count !== 0;
      var uncertain = listings.filter(function (el) {
        return filters.today ? openingOn(records[el.dataset.listingId], date) === null : !current(records[el.dataset.listingId], date);
      }).length;
      help.textContent = initialHelp + ((filters.today || filters.weekends) && uncertain ? ' ' + uncertain + ' listings on this page have unconfirmed or overdue opening information.' : '');
      if (!catalog) help.textContent += ' Opening information could not be loaded; the opening filters are unavailable.';
    }
    if (!catalog) { inputs[1].disabled = true; inputs[2].disabled = true; }
    form.hidden = false;
    form.addEventListener('submit', function (event) { event.preventDefault(); });
    form.addEventListener('change', update);
    form.addEventListener('reset', function (event) {
      event.preventDefault(); inputs.forEach(function (input) { input.checked = false; }); update();
    });
    // Refresh after a day change even when a visitor leaves the tab open overnight.
    var lastDate = londonDate(new Date());
    function refreshDate() {
      var date = londonDate(new Date());
      if (date !== lastDate) { lastDate = date; update(); }
    }
    win.setInterval(refreshDate, 60000);
    doc.addEventListener('visibilitychange', refreshDate);
    update();
  }
  return {londonDate:londonDate, current:current, openingOn:openingOn, weekends:weekends, matches:matches, init:init};
});
