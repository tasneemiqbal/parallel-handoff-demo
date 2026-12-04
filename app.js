import { SEED_SHIPMENTS, STORAGE_KEY, freshState, restoreState, availableAt, waitMinutes, isAtRisk, suggestedPickup, formatTime, parseTime, metrics, applyDelay, reschedulePickup } from './domain.js';

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  container: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 8v8m5-8v8m5-8v8M5 19v2m14-2v2"/>',
  chart: '<path d="M4 4v16h16M8 15v-4m5 4V7m5 8V4"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  route: '<circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M5 7v8a4 4 0 0 0 4 4h8M7 5h8a4 4 0 0 1 4 4v2m-3-3 3 3 3-3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5m0 3h.01"/>',
  reset: '<path d="M3 4v5h5M3.5 9a8.5 8.5 0 1 1 .7 8M12 7v5l3 2"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  alert: '<path d="m10.3 4-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  truck: '<path d="M3 5h11v12H3zM14 9h4l3 4v4h-7M18 9v5h3"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  quote: '<path d="M10 5H4v7h5c0 3-1 4-4 5v2c5-1 7-4 7-9V5Zm11 0h-6v7h5c0 3-1 4-4 5v2c5-1 7-4 7-9V5Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.container}</svg>`;
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });

let state;
try { state = restoreState(localStorage.getItem(STORAGE_KEY)); } catch { state = freshState(); }
let view = ['overview', 'shipments', 'performance', 'activity'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
let filter = 'all';
let query = '';
let route = 'all';
let selectedId = null;
let draftPickup = null;
let toastTimeout;
function persist() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* Session remains usable when storage is unavailable. */ } }
function routeShipments() { return state.shipments.filter(s => route === 'all' || s.destination === route); }
function visibleShipments() {
  return routeShipments().filter(s => filter === 'all' || (filter === 'risk' && isAtRisk(s)) || (filter === 'ready' && s.rail === 'Ready')).filter(s => `${s.id} ${s.container} ${s.customer} ${s.destination}`.toLowerCase().includes(query.toLowerCase().trim()));
}
function railStatus(s) { return `<span class="status ${s.rail === 'Ready' ? 'ready' : s.rail === 'Loading' ? 'loading' : s.rail === 'Held' ? 'held' : ''}">${escapeHtml(s.rail)}</span>`; }
function handoffStatus(s) { return isAtRisk(s) ? `<span class="handoff-tag risk">${icon('alert')}${waitMinutes(s)} min mismatch</span>` : `<span class="handoff-tag">${icon('check')}${s.updated ? 'Pickup updated' : 'Aligned'}</span>`; }
function renderMetrics() {
  const values = metrics(routeShipments());
  const cards = [
    { label: 'Active shipments', value: values.active, caption: route === 'all' ? 'Across 2 concept routes' : `Savannah → ${route}`, icon: 'container', class: '', bars: true },
    { label: 'Ready for pickup', value: values.ready, caption: 'Terminal handling complete', icon: 'truck', class: 'featured' },
    { label: 'Pickup risks', value: values.risks, caption: values.risks ? 'Appointments need coordination' : 'All pickup appointments aligned', icon: 'alert', class: values.risks ? 'warning' : '' },
    { label: 'Potential truck wait', value: values.wait, unit: 'min', caption: 'Modeled from timing mismatch', icon: 'clock', class: '' }
  ];
  $('metric-grid').innerHTML = cards.map(c => `<article class="metric-card ${c.class}"><div class="metric-top"><span class="metric-label">${c.label}</span><span class="metric-symbol">${icon(c.icon)}</span></div><div class="metric-value">${c.value}${c.unit ? `<span class="metric-unit">${c.unit}</span>` : ''}</div><div class="metric-caption"><span class="caption-dot"></span>${c.caption}</div>${c.bars ? '<div class="mini-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>' : ''}</article>`).join('');
}
function renderBanner() {
  const s = state.shipments.find(s => s.id === 'PH-1042');
  $('simulate-delay').disabled = state.delayApplied;
  $('simulate-delay').innerHTML = `${icon(state.delayApplied ? 'check' : 'bolt')}${state.delayApplied ? 'Delay simulated' : 'Simulate a delay'}`;
  $('scenario-banner').hidden = !state.delayApplied;
  if (!state.delayApplied) return;
  const resolved = !isAtRisk(s);
  $('scenario-banner').className = `scenario-banner${resolved ? ' resolved' : ''}`;
  $('scenario-banner').innerHTML = resolved ? `<div><strong>Pickup coordinated. The next move is back in sync.</strong><p>PH-1042’s appointment is now ${formatTime(s.pickup)} PT. Its 35-minute timing mismatch has been removed in this scenario.</p></div><button data-open="PH-1042">Review update ↗</button>` : `<div><strong>A 45-minute rail hold changed the plan.</strong><p>PH-1042 will be available at 09:20 PT, after its ${formatTime(s.pickup)} truck appointment. Review the handoff to coordinate a new pickup.</p></div><button data-open="PH-1042">Review handoff ↗</button>`;
}
function renderMap() {
  $('route-cordele').style.opacity = route === 'Macon' ? '.18' : '1';
  $('route-macon').style.opacity = route === 'Cordele' ? '.18' : '1';
  const points = [
    { id: 'PH-1042', x: 420, y: 202 }, { id: 'PH-1048', x: 248, y: 218 },
    { id: 'PH-1044', x: 414, y: 108 }, { id: 'PH-1046', x: 569, y: 160 }
  ];
  $('map-vehicles').innerHTML = points.filter(p => routeShipments().some(s => s.id === p.id)).map(p => {
    const s = state.shipments.find(s => s.id === p.id);
    return `<g class="map-vehicle${isAtRisk(s) ? ' risk' : ''}" transform="translate(${p.x} ${p.y})"><title>${s.id}, ${s.vehicle}, ${escapeHtml(s.rail)}</title><rect x="-12" y="-7" width="24" height="14" rx="3"/><line x1="-5" x2="-5" y1="-3" y2="3"/><line x1="0" x2="0" y1="-3" y2="3"/><line x1="5" x2="5" y1="-3" y2="3"/><text x="0" y="-15" text-anchor="middle">${s.vehicle}</text></g>`;
  }).join('');
  $('network-vehicle-count').textContent = routeShipments().length;
}
function renderAttention() {
  const risks = routeShipments().filter(isAtRisk).sort((a, b) => waitMinutes(b) - waitMinutes(a));
  $('attention-count').textContent = risks.length;
  $('attention-list').innerHTML = risks.length ? risks.map(s => `<div class="attention-card${risks.length > 1 ? ' compact' : ''}"><div class="attention-card-top"><span><span class="risk-dot"></span>${s.id} · ${escapeHtml(s.destination)}</span><span>${waitMinutes(s)} MIN</span></div><h3>Pickup precedes availability</h3><p>Available ${formatTime(availableAt(s))} · Truck booked ${formatTime(s.pickup)}</p><button data-open="${s.id}">Review handoff ${icon('arrow')}</button></div>`).join('') : `<div class="all-clear">${icon('check')}<div><strong>Every pickup is in sync.</strong><p>No timing mismatches in this view.</p></div></div>`;
  const upcoming = routeShipments().filter(s => !isAtRisk(s)).sort((a, b) => a.pickup - b.pickup).slice(0, risks.length > 1 ? 1 : 3);
  $('upcoming-list').innerHTML = upcoming.map(s => `<button class="upcoming-row" data-open="${s.id}"><span class="upcoming-icon">${icon('truck')}</span><span class="upcoming-id">${s.id}<small>${escapeHtml(s.destination)} terminal</small></span><span class="upcoming-time">${formatTime(s.pickup)}</span></button>`).join('');
}
function renderTable() {
  const shipments = visibleShipments();
  const all = routeShipments();
  $('shipment-count').textContent = `${all.length} shipments`;
  $('tab-all').textContent = all.length;
  $('tab-risk').textContent = all.filter(isAtRisk).length;
  $('tab-ready').textContent = all.filter(s => s.rail === 'Ready').length;
  document.querySelectorAll('[data-filter]').forEach(b => { b.classList.toggle('selected', b.dataset.filter === filter); b.setAttribute('aria-pressed', String(b.dataset.filter === filter)); });
  $('shipment-rows').innerHTML = shipments.map(s => `<tr data-shipment="${s.id}" class="${isAtRisk(s) ? 'at-risk' : ''}"><td><div class="shipment-cell"><span class="container-icon">${icon('container')}</span><div><button class="shipment-link" data-open="${s.id}" aria-label="Review shipment ${s.id}">${s.id}</button><span class="cell-sub">${escapeHtml(s.customer)}</span></div></div></td><td><span class="destination-cell">${icon('pin')}${escapeHtml(s.destination)}</span><span class="cell-sub">From Savannah</span></td><td>${railStatus(s)}</td><td><span class="time-main${isAtRisk(s) ? ' amber' : ''}">${formatTime(availableAt(s))}</span><span class="time-estimate">${escapeHtml(s.confidence)}</span><span class="cell-sub">Rail ETA ${formatTime(s.arrival)} + 15 min</span></td><td><span class="time-main">${formatTime(s.pickup)}</span><span class="cell-sub">${s.updated ? 'Updated in demo' : 'Scheduled pickup'}</span></td><td>${handoffStatus(s)}</td><td>${icon('arrow').replace('<svg ', '<svg class="row-arrow" ')}</td></tr>`).join('');
  $('empty-state').hidden = shipments.length > 0;
  $('table-summary').textContent = `Showing ${shipments.length} of ${all.length} shipments`;
  $('export-csv').disabled = shipments.length === 0;
}
function renderPerformance() {
  const current = routeShipments();
  const values = metrics(current);
  const avoided = state.events.reduce((sum, e) => sum + (Number.isFinite(e.avoided) ? e.avoided : 0), 0);
  const scale = Math.max(45, ...current.map(waitMinutes));
  $('performance-content').innerHTML = `<div class="alignment-big">${values.aligned}% <span>of pickup appointments aligned</span></div><p class="alignment-description">${current.length - values.risks} of ${current.length} appointments start at or after modeled container availability.</p><div class="chart-axis"><strong>Potential waiting by shipment</strong><span>0–${scale} min scale</span></div><div class="performance-bars">${current.map(s => `<div class="performance-bar-row"><button data-open="${s.id}">${s.id}</button><div class="performance-bar-track" aria-hidden="true"><div class="performance-bar-fill risk" style="width:${waitMinutes(s) / scale * 100}%"></div></div><span>${isAtRisk(s) ? `${waitMinutes(s)} min gap` : 'Aligned'}</span></div>`).join('')}</div><p class="performance-legend">${avoided ? `<strong>${avoided} potential wait minutes</strong> removed by appointment changes in this demo. ` : ''}Bars show modeled waiting minutes, not real delivery performance. Truck wait is modeled as max(0, availability − appointment). Handling is fixed at 15 minutes; actual operations would require validated estimates.</p>`;
}
function renderActivity() {
  document.querySelector('.activity-dot').hidden = state.events.length === 0;
  $('activity-content').innerHTML = state.events.length ? state.events.map(e => `<article class="activity-event"><span class="activity-event-icon">${icon(e.kind === 'delay' ? 'alert' : e.kind === 'owner' ? 'user' : 'bell')}</span><div><h3>${escapeHtml(e.title)}</h3><p>${escapeHtml(e.detail)}</p>${e.avoided ? `<div class="activity-meta">${Number(e.avoided)} min of potential waiting removed in the model</div>` : ''}</div><time>${escapeHtml(e.time)} PT</time></article>`).join('') : `<div class="activity-empty"><span>${icon('activity')}</span><h3>A clear record of every change.</h3><p>Simulate a delay, then coordinate a pickup.<br>Your demo updates will appear here.</p><button class="button primary" data-action="simulate">${icon('bolt')}Simulate a delay</button></div>`;
}
function renderView() {
  const copy = {
    overview: ['Handoff overview', 'Keep freight moving. Keep pickups in sync.'],
    shipments: ['Shipment workspace', 'Find a shipment. Coordinate its next move.'],
    performance: ['Performance signals', 'Connect the planning decisions to customer outcomes.'],
    activity: ['Coordination activity', 'One shared record of the changes that matter.']
  };
  $('page-title').innerHTML = `${copy[view][0]}<span>.</span>`;
  $('page-description').textContent = copy[view][1];
  document.querySelectorAll('[data-view]').forEach(b => { b.classList.toggle('active', b.dataset.view === view); if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('overview-section').hidden = view !== 'overview';
  $('shipments-section').hidden = !['overview', 'shipments'].includes(view);
  $('performance-section').hidden = view !== 'performance';
  $('activity-section').hidden = view !== 'activity';
}
function render() { renderView(); renderMetrics(); renderBanner(); renderMap(); renderAttention(); renderTable(); renderPerformance(); renderActivity(); }
function navigate(next) { view = next; history.replaceState(null, '', `#${next}`); render(); }
function toast(message) {
  clearTimeout(toastTimeout);
  $('toast').innerHTML = `${icon('check')}${escapeHtml(message)}`;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 4200);
}
function simulate() {
  if (applyDelay(state)) { persist(); render(); toast('Delay simulated. PH-1042 now needs pickup coordination.'); }
  else { navigate('overview'); openShipment('PH-1042'); }
}
function reset() {
  state = freshState(); query = ''; filter = 'all'; route = 'all'; selectedId = null; draftPickup = null;
  $('shipment-search').value = ''; $('route-filter').value = 'all';
  if ($('shipment-dialog').open) $('shipment-dialog').close();
  persist(); render(); toast('Demo reset. All fictional shipments restored.');
}
function openShipment(id) {
  if (!state.shipments.some(s => s.id === id)) return;
  selectedId = id; draftPickup = null;
  renderDrawer();
  if (!$('shipment-dialog').open) $('shipment-dialog').showModal();
}
function renderDrawer() {
  const s = state.shipments.find(s => s.id === selectedId);
  if (!s) return;
  const risk = isAtRisk(s);
  const value = Math.max(s.pickup, suggestedPickup(s));
  $('shipment-detail').innerHTML = `<div class="drawer-header"><div><div class="drawer-eyebrow">SHIPMENT HANDOFF</div><h2 id="drawer-title">${s.id}</h2></div><button class="icon-button" data-action="close-drawer" aria-label="Close shipment details">${icon('close')}</button></div><div class="drawer-content"><div class="drawer-subtitle"><div>${escapeHtml(s.customer)}<small>${escapeHtml(s.container)} · ${escapeHtml(s.cargo)}</small></div>${railStatus(s)}</div><div class="detail-route"><div><strong>Savannah</strong><small>PORT TERMINAL</small></div><span class="route-connector"></span><div><strong>${escapeHtml(s.destination)}</strong><small>INLAND TERMINAL</small></div></div><div class="detail-alert${risk ? '' : ' success'}" role="status"><strong>${icon(risk ? 'alert' : 'check')}${risk ? `${waitMinutes(s)} min of potential truck waiting` : s.updated ? 'Pickup appointment updated' : 'Pickup appointment aligned'}</strong><p>${risk ? `The truck is scheduled before this container is available. Coordinate a later appointment to remove the timing mismatch.` : s.updated ? `The demo appointment is now ${formatTime(s.pickup)} PT. A simulated carrier notification has been recorded in Activity.` : 'The current truck appointment starts after modeled terminal handling is complete.'}</p></div><h3 class="detail-section-title">THE HANDOFF TIMELINE<span>ALL TIMES PACIFIC</span></h3><div class="timing-list"><div class="timing-row"><div>Rail arrival estimate<small>${s.rail === 'Held' ? '45-minute hold included · ' : ''}${escapeHtml(s.confidence)}</small></div><strong>${formatTime(s.arrival)}</strong></div><div class="timing-row handling"><div>Terminal handling<small>Demo assumption: unload and prepare</small></div><strong>+ 15 min</strong></div><div class="timing-row"><div>Available for pickup<small>${s.rail === 'Ready' ? 'Container ready at terminal' : 'Estimated, after terminal handling'}</small></div><strong>${formatTime(availableAt(s))}</strong></div><div class="timing-row pickup"><div>Truck appointment<small>${s.updated ? 'Updated in this demo' : 'Current pickup schedule'}</small></div><strong>${formatTime(s.pickup)}</strong></div></div><form id="pickup-form" class="pickup-form" novalidate><h3>Coordinate a pickup</h3><p>Preview a new appointment and the update a carrier would receive.</p><label for="pickup-time">Proposed pickup time · PT</label><div class="time-input-row"><input id="pickup-time" type="time" value="${formatTime(value)}" min="${formatTime(availableAt(s))}" max="23:59" required aria-describedby="pickup-error"><span>PT</span></div><button type="button" class="suggestion-button" data-action="use-suggestion">Use ${formatTime(suggestedPickup(s))} · 15 min after availability</button><div id="pickup-error" class="form-error" role="alert" hidden></div><button type="submit" id="preview-pickup" class="button full secondary">${icon('bell')}Preview pickup update</button><div id="notification-preview" class="notification-preview" hidden></div></form><div class="detail-owner"><span class="owner-avatar">${escapeHtml(s.owner.split(' ').map(w => w[0]).join(''))}</span><div><small>COORDINATION OWNER</small><strong>${escapeHtml(s.owner)}</strong></div>${s.owner === 'Alex Kim' ? '<span class="cell-sub" style="margin-left:auto">Assigned to you</span>' : '<button data-action="assign">Assign to me</button>'}</div><p class="detail-footnote">Simulated data, illustrative route, and demo actions only. The rail hold remains in place when a truck appointment changes. This workspace does not control rail movements.</p></div>`;
  $('pickup-form').addEventListener('submit', previewPickup);
  $('pickup-time').addEventListener('input', () => { draftPickup = null; $('notification-preview').hidden = true; $('pickup-error').hidden = true; });
}
function previewPickup(event) {
  event.preventDefault();
  const s = state.shipments.find(s => s.id === selectedId);
  const proposed = parseTime($('pickup-time').value);
  let message = '';
  if (proposed === null) message = 'Enter a valid pickup time.';
  else if (proposed < availableAt(s)) message = `Choose ${formatTime(availableAt(s))} PT or later, after the container is available.`;
  else if (proposed === s.pickup) message = 'Choose a different pickup time to preview an update.';
  if (message) { $('pickup-error').textContent = message; $('pickup-error').hidden = false; $('notification-preview').hidden = true; $('pickup-time').focus(); return; }
  draftPickup = proposed;
  $('pickup-error').hidden = true;
  $('notification-preview').hidden = false;
  $('notification-preview').innerHTML = `<div class="eyebrow">CARRIER UPDATE · DEMO PREVIEW</div><p><strong>${s.id} · ${escapeHtml(s.destination)} terminal</strong><br>Container available from ${formatTime(availableAt(s))} PT.<br>Pickup appointment: <strong>${formatTime(s.pickup)} → ${formatTime(proposed)} PT</strong>.<br>${riskMessage(s, proposed)}</p><p class="notification-note">In a real workflow, the carrier’s approval and acknowledgment would need to be defined. This demo records the change locally; no message is sent.</p><button type="button" class="button primary full" data-action="confirm-pickup">${icon('check')}Confirm demo update</button>`;
  $('notification-preview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('notification-preview').querySelector('button').focus({ preventScroll: true });
}
function riskMessage(s, proposed) { return isAtRisk(s) ? `${waitMinutes(s)} min timing mismatch removed. ${proposed - availableAt(s)} min pickup buffer.` : `${proposed - availableAt(s)} min between availability and the proposed pickup.`; }
function confirmPickup() {
  if (draftPickup === null || !selectedId) return;
  try { reschedulePickup(state, selectedId, draftPickup); persist(); draftPickup = null; render(); renderDrawer(); $('pickup-time').focus({ preventScroll: true }); }
  catch (error) { $('pickup-error').textContent = error.message; $('pickup-error').hidden = false; }
}
function assignToMe() {
  const s = state.shipments.find(s => s.id === selectedId);
  if (!s || s.owner === 'Alex Kim') return;
  s.owner = 'Alex Kim';
  state.events.unshift({ kind: 'owner', title: 'Coordination owner assigned', detail: `${s.id} · Alex Kim is now responsible for pickup coordination.`, time: '06:43' });
  persist(); render(); renderDrawer();
}
function clearFilters() { filter = 'all'; query = ''; route = 'all'; $('shipment-search').value = ''; $('route-filter').value = 'all'; render(); }
function exportCsv() {
  const escapeCell = value => `"${String(value).replace(/"/g, '""')}"`;
  const rows = [['DEMO DATA — independent Parallel Handoff concept'], ['Shipment', 'Container', 'Fictional customer', 'Origin', 'Illustrative destination', 'Rail status', 'Rail ETA (PT)', 'Available for pickup (PT)', 'Truck appointment (PT)', 'Modeled wait (minutes)', 'Coordination owner'], ...visibleShipments().map(s => [s.id, s.container, s.customer, 'Savannah', s.destination, s.rail, formatTime(s.arrival), formatTime(availableAt(s)), formatTime(s.pickup), waitMinutes(s), s.owner])];
  const blob = new Blob(['\uFEFF' + rows.map(row => row.map(escapeCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'parallel-handoff-demo.csv'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); toast('Current shipment view exported with simulated data.');
}

document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.view)));
document.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; renderTable(); }));
$('route-filter').addEventListener('change', e => { route = e.target.value; render(); });
$('shipment-search').addEventListener('input', e => { query = e.target.value; renderTable(); });
$('clear-filters').addEventListener('click', clearFilters);
$('simulate-delay').addEventListener('click', simulate);
$('reset-demo').addEventListener('click', reset);
$('export-csv').addEventListener('click', exportCsv);
['brief-sidebar', 'brief-top', 'brief-performance', 'brief-footer'].forEach(id => $(id).addEventListener('click', () => $('brief-dialog').showModal()));
$('close-brief').addEventListener('click', () => $('brief-dialog').close());
$('start-walkthrough').addEventListener('click', () => { $('brief-dialog').close(); clearFilters(); navigate('overview'); simulate(); openShipment('PH-1042'); });
document.addEventListener('click', event => {
  const open = event.target.closest('[data-open]');
  if (open) { openShipment(open.dataset.open); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'simulate') { navigate('overview'); simulate(); }
  if (action === 'close-drawer') $('shipment-dialog').close();
  if (action === 'use-suggestion') { const s = state.shipments.find(s => s.id === selectedId); $('pickup-time').value = formatTime(suggestedPickup(s)); $('pickup-time').dispatchEvent(new Event('input')); }
  if (action === 'confirm-pickup') confirmPickup();
  if (action === 'assign') assignToMe();
  const row = event.target.closest('[data-shipment]');
  if (row && !event.target.closest('button, a, input, select')) openShipment(row.dataset.shipment);
});
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target !== dialog) return; const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); }));
$('shipment-dialog').addEventListener('close', () => { selectedId = null; draftPickup = null; });
document.addEventListener('keydown', event => { if (event.key === '/' && !event.ctrlKey && !event.metaKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !$('shipment-dialog').open && !$('brief-dialog').open) { event.preventDefault(); if (!['overview', 'shipments'].includes(view)) navigate('shipments'); $('shipment-search').focus(); } });
window.addEventListener('hashchange', () => { const next = location.hash.slice(1); if (['overview', 'shipments', 'performance', 'activity'].includes(next)) { view = next; render(); } });
render();
