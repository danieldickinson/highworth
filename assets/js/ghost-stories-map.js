/* Interactive story settings. Use the release snapshot only on static pages. */
(() => {
  'use strict';
  const container = document.getElementById('ghost-stories-map');
  if (!container) return;
  const controls = document.getElementById('ghost-map-controls');
  const select = document.getElementById('ghost-story-choice');
  const status = document.getElementById('ghost-map-status');
  const selection = document.getElementById('ghost-map-selection');
  const selectionText = document.getElementById('ghost-map-selection-text');
  const storyLink = document.getElementById('ghost-map-story-link');
  const dataset = document.getElementById('map-locations');
  const data = dataset ? {locations:JSON.parse(dataset.textContent)} : window.HighworthGhostStoryLocations;
  if (!window.L || !data || !Array.isArray(data.locations)) {
    status.textContent = 'The interactive map could not load. Use the story links above; the accounts and location notes remain available below.';
    return;
  }
  const locations = data.locations;
  const anchor = record => dataset ? record.anchor : record.id;
  const wordsLink = record => {
    const a = document.createElement('a');
    a.href = 'https://what3words.com/'+encodeURIComponent(record.words);
    a.textContent = '///'+record.words;
    return a;
  };
  container.hidden = false;
  const map = L.map(container, {scrollWheelZoom:false, zoomSnap:0.25, maxZoom:19});
  const markers = new Map();
  const areas = new Map();
  const bounds = L.latLngBounds([]);
  const centreBounds = L.latLngBounds([]);
  let tileErrors = false;
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  tiles.on('tileerror', () => {
    tileErrors = true;
    status.textContent = 'Some background map tiles could not load. Markers, the story selector and the accounts below are still available.';
  });
  function updateSelection(record) {
    select.value = record.id;
    if (!tileErrors) status.textContent = record.kind === 'unlocated' ? 'No confirmed location for this story.' : 'Selected: ' + record.name + (record.kind === 'area' ? ' — approximate setting.' : ' — building location.');
    selection.hidden = false;
    selectionText.textContent = record.name + ' — ' + record.note;
    storyLink.hidden = !anchor(record);
    storyLink.href = '#' + (anchor(record) || 'story-map');
    if (record.words) selectionText.append(' ', wordsLink(record));
    storyLink.textContent = 'Read ' + record.name + ' story';
  }
  function showAll() {
    map.closePopup();
    select.value = '';
    selection.hidden = true;
    if (bounds.isValid()) map.fitBounds(bounds, {padding:[32,32], maxZoom:16, animate:false});
    if (!tileErrors) status.textContent = markers.size+' mapped settings. Unconfirmed locations have no pin.';
  }
  function showStory(id) {
    const record = locations.find(item => item.id === id);
    if (!record) { showAll(); return; }
    map.closePopup();
    updateSelection(record);
    if (!record.coordinates) {
      if (bounds.isValid()) map.fitBounds(bounds, {padding:[32,32], maxZoom:16, animate:false});
      return;
    }
    if (areas.has(id)) map.fitBounds(areas.get(id).getBounds(), {padding:[38,38], maxZoom:16, animate:false});
    else map.setView(record.coordinates, 18, {animate:false});
    markers.get(id).openPopup();
  }
  locations.forEach(record => {
    if (!record.coordinates) return;
    bounds.extend(record.coordinates);
    if (record.kind === 'building') centreBounds.extend(record.coordinates);
    if (record.lines) {
      const road = L.polyline(record.lines, {color:'#9B6500', weight:6, opacity:0.75, dashArray:'8 7'}).addTo(map);
      road.on('click', () => showStory(record.id));
      areas.set(record.id, road);
      bounds.extend(road.getBounds());
    }
    const label = record.number + '. ' + record.name + (record.kind === 'area' ? ' — approximate setting' : ' — building location');
    const icon = L.divIcon({className:'ghost-story-marker ghost-story-marker--'+record.kind, html:String(record.number), iconSize:[28,28], iconAnchor:[14,14]});
    const marker = L.marker(record.coordinates, {icon, title:label, alt:label, keyboard:true, riseOnHover:true});
    marker.on('add', () => marker.getElement().setAttribute('aria-label', label));
    marker.addTo(map);
    const popup = document.createElement('div');
    const heading = document.createElement('strong'); heading.textContent = record.name;
    const note = document.createElement('p'); note.textContent = record.note;
    const link = document.createElement('a'); link.href = '#'+anchor(record); link.textContent = 'Read the story';
    popup.append(heading, note);
    if (record.words) popup.append(wordsLink(record), document.createElement('br'));
    if (anchor(record)) popup.append(link);
    marker.bindPopup(popup, {maxWidth:280, autoPanPaddingTopLeft:[12,90], autoPanPaddingBottomRight:[12,20]});
    marker.on('click', () => updateSelection(record));
    markers.set(record.id, marker);
  });
  container.hidden = !bounds.isValid();
  document.getElementById('ghost-map-centre').hidden = !centreBounds.isValid();
  controls.hidden = !locations.length;
  select.addEventListener('change', () => showStory(select.value));
  document.getElementById('ghost-map-reset').addEventListener('click', showAll);
  document.getElementById('ghost-map-centre').addEventListener('click', () => {
    map.closePopup();
    select.value = '';
    selection.hidden = true;
    map.fitBounds(centreBounds, {padding:[65,65], maxZoom:18, animate:false});
    if (!tileErrors) status.textContent = 'Building locations. Choose Show all settings to see the roads again.';
  });
  document.querySelectorAll('[data-ghost-story]').forEach(button => {
    const record = locations.find(item => anchor(item) === button.dataset.ghostStory);
    if (!record) return;
    button.hidden = false;
    button.addEventListener('click', () => {
      showStory(record.id);
      document.getElementById('story-map').scrollIntoView({behavior:'auto', block:'start'});
      select.focus({preventScroll:true});
    });
  });
  showAll();
})();
