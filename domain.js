export const SCENARIO_MINUTE = 6 * 60 + 42;
export const HANDLING_MINUTES = 15;
// Keep the key stable so existing demo sessions can migrate from ET to PT.
export const STORAGE_KEY = 'parallel-handoff-concept-v1';

export const SEED_SHIPMENTS = [
  { id: 'PH-1042', container: 'PRLU 204812-6', customer: 'Coastline Beverage', destination: 'Cordele', cargo: 'Beverages · 40 ft container', rail: 'In transit', arrival: 500, pickup: 525, progress: 63, vehicle: 'PV-028', owner: 'Alex Kim', confidence: '± 10 min' },
  { id: 'PH-1048', container: 'PRLU 308274-1', customer: 'Palmetto Foods', destination: 'Cordele', cargo: 'Packaged food · 40 ft container', rail: 'In transit', arrival: 430, pickup: 430, progress: 88, vehicle: 'PV-036', owner: 'Jordan Lee', confidence: '± 5 min' },
  { id: 'PH-1043', container: 'PRLU 148903-2', customer: 'Pine Distribution', destination: 'Macon', cargo: 'Consumer goods · 40 ft container', rail: 'Ready', arrival: 375, pickup: 420, progress: 100, vehicle: 'PV-021', owner: 'Alex Kim', confidence: 'Available now' },
  { id: 'PH-1044', container: 'PRLU 482301-8', customer: 'Coastline Beverage', destination: 'Macon', cargo: 'Beverages · 40 ft container', rail: 'In transit', arrival: 530, pickup: 570, progress: 47, vehicle: 'PV-024', owner: 'Sam Rivera', confidence: '± 10 min' },
  { id: 'PH-1045', container: 'PRLU 572194-5', customer: 'Oakfield Supply', destination: 'Cordele', cargo: 'Industrial supplies · 40 ft container', rail: 'Loading', arrival: 630, pickup: 675, progress: 9, vehicle: 'PV-041', owner: 'Jordan Lee', confidence: '± 15 min' },
  { id: 'PH-1046', container: 'PRLU 638152-0', customer: 'Palmetto Foods', destination: 'Cordele', cargo: 'Packaged food · 40 ft container', rail: 'In transit', arrival: 575, pickup: 610, progress: 31, vehicle: 'PV-032', owner: 'Sam Rivera', confidence: '± 10 min' },
  { id: 'PH-1047', container: 'PRLU 721930-4', customer: 'Pine Distribution', destination: 'Macon', cargo: 'Consumer goods · 40 ft container', rail: 'Ready', arrival: 380, pickup: 435, progress: 100, vehicle: 'PV-019', owner: 'Alex Kim', confidence: 'Available now' },
  { id: 'PH-1049', container: 'PRLU 893721-9', customer: 'Oakfield Supply', destination: 'Macon', cargo: 'Industrial supplies · 40 ft container', rail: 'Loading', arrival: 670, pickup: 720, progress: 4, vehicle: 'PV-043', owner: 'Jordan Lee', confidence: '± 15 min' }
];

export function freshState() {
  return { version: 2, delayApplied: false, shipments: structuredClone(SEED_SHIPMENTS), events: [], updates: 0 };
}

export function availableAt(shipment) { return shipment.arrival + HANDLING_MINUTES; }
export function waitMinutes(shipment) { return Math.max(0, availableAt(shipment) - shipment.pickup); }
export function isAtRisk(shipment) { return waitMinutes(shipment) > 0; }
export function suggestedPickup(shipment) { return Math.ceil((availableAt(shipment) + 15) / 5) * 5; }
export function formatTime(minute) { return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`; }
export function parseTime(value) {
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}
export function metrics(shipments) {
  return {
    active: shipments.length,
    ready: shipments.filter(s => s.rail === 'Ready').length,
    risks: shipments.filter(isAtRisk).length,
    wait: shipments.reduce((sum, s) => sum + waitMinutes(s), 0),
    aligned: shipments.length ? Math.round(shipments.filter(s => !isAtRisk(s)).length / shipments.length * 100) : 0
  };
}
export function applyDelay(state) {
  if (state.delayApplied) return false;
  const shipment = state.shipments.find(s => s.id === 'PH-1042');
  shipment.arrival += 45;
  shipment.rail = 'Held';
  shipment.confidence = '± 15 min';
  state.delayApplied = true;
  state.events.unshift({ kind: 'delay', title: '45-minute hold introduced', detail: 'PH-1042 · Estimated availability moved from 08:35 to 09:20 PT.', time: '06:42' });
  return true;
}
export function reschedulePickup(state, id, pickup) {
  const shipment = state.shipments.find(s => s.id === id);
  if (!shipment || !Number.isInteger(pickup) || pickup < 0 || pickup >= 1440) throw new Error('Enter a valid pickup time.');
  if (pickup < availableAt(shipment)) throw new Error(`Choose ${formatTime(availableAt(shipment))} or later, after the container is available.`);
  if (pickup === shipment.pickup) throw new Error('Choose a different pickup time to preview an update.');
  const oldPickup = shipment.pickup;
  const avoided = waitMinutes(shipment);
  shipment.pickup = pickup;
  shipment.updated = true;
  state.updates += 1;
  state.events.unshift({ kind: 'pickup', title: 'Pickup appointment updated', detail: `${id} · ${formatTime(oldPickup)} → ${formatTime(pickup)} PT. Carrier notification recorded in this demo.`, time: '06:43', avoided });
  return { oldPickup, pickup, avoided };
}
export function restoreState(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (![1, 2].includes(parsed?.version) || !Array.isArray(parsed.shipments) || parsed.shipments.length !== SEED_SHIPMENTS.length || !Array.isArray(parsed.events) || typeof parsed.delayApplied !== 'boolean' || !Number.isInteger(parsed.updates)) return freshState();
    if (parsed.version === 1) {
      const pacificClock = value => {
        const minute = parseTime(value);
        return minute === null ? value : formatTime((minute + 1440 - 180) % 1440);
      };
      parsed.shipments = parsed.shipments.map(s => ({ ...s, arrival: s.arrival - 180, pickup: s.pickup - 180 }));
      parsed.events = parsed.events.map(e => e && ({ ...e, time: pacificClock(e.time), detail: typeof e.detail === 'string' ? e.detail.replace(/\b\d{2}:\d{2}\b/g, pacificClock).replace(/\bET\b/g, 'PT') : e.detail }));
      parsed.version = 2;
    }
    for (const seed of SEED_SHIPMENTS) {
      const s = parsed.shipments.find(x => x.id === seed.id);
      if (!s || !Number.isInteger(s.arrival) || !Number.isInteger(s.pickup) || s.arrival < 0 || s.arrival > 1400 || s.pickup < 0 || s.pickup >= 1440 || !['In transit', 'Ready', 'Loading', 'Held'].includes(s.rail) || !['Alex Kim', 'Jordan Lee', 'Sam Rivera'].includes(s.owner)) return freshState();
    }
    const events = parsed.events.filter(e => e && ['delay', 'pickup', 'owner'].includes(e.kind) && typeof e.title === 'string' && typeof e.detail === 'string' && parseTime(e.time) !== null && (e.avoided === undefined || (Number.isFinite(e.avoided) && e.avoided >= 0)));
    return { ...parsed, events, shipments: SEED_SHIPMENTS.map(seed => ({ ...seed, ...parsed.shipments.find(s => s.id === seed.id) })) };
  } catch { return freshState(); }
}
