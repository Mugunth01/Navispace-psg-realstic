import React, { useMemo, useState } from 'react';
import { ArrowLeft, Footprints, Loader2, Search, SlidersHorizontal, Toilet, X } from 'lucide-react';
import { LiftIcon } from './icons.jsx';
import { RoomIcon, floorName, norm } from './hospital/common.jsx';

const isPoint = (p) => p.kind === 'ANCHOR' || p.kind === 'QR';      // entrances and kiosks
const catId = (p) => p.store?.category?.id || null;
const sub = (model, p) => [floorName(model, p.floor), isPoint(p) ? (p.id.startsWith('kiosk') ? 'QR point' : 'Entrance') : p.store?.category?.name].filter(Boolean).join(' · ');

// The one search of the app, for both ends of the route (mode 'start' | 'dest'): the phone shows it full screen,
// the desktop in its side panel. Pick a place and it becomes the start or the destination.
export default function PlacePicker({ mode, model, places, onSelect, onClose, onNearest, onShowLifts, initialQuery = '', full = false }) {
  const [q, setQ] = useState(initialQuery);
  const [floor, setFloor] = useState('');
  const [cat, setCat] = useState('');
  // Picking a place can hold the screen for a moment while the route and the 3D view are made: the tapped row shows a
  // spinner first (painted before the work starts), so the tap is seen to have landed.
  const [busy, setBusy] = useState(null);
  const choose = (key, run) => { if (busy) return; setBusy(key); requestAnimationFrame(() => requestAnimationFrame(() => { run(); setTimeout(() => setBusy(null), 1500); })); };
  const isStart = mode === 'start', t = norm(q).trim();
  const cats = useMemo(() => model.categories.filter((c) => places.some((p) => catId(p) === c.id)), [model, places]);
  const found = useMemo(() => {
    const hit = (p) => [p.name, p.nameTa, p.unit, p.store?.category?.name, p.store?.keywords].some((x) => norm(x).includes(t));
    const rank = (p) => (norm(p.name).startsWith(t) ? 0 : norm(p.name).split(/\s+/).some((w) => w.startsWith(t)) ? 1 : 2);
    return places.filter((p) => !p.vacant && (!floor || p.floor === floor) && (!cat || catId(p) === cat) && (!t || hit(p)))
      .sort((a, b) => (t ? rank(a) - rank(b) : 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [places, t, floor, cat]);
  const points = found.filter(isPoint), rooms = found.filter((p) => !isPoint(p));

  const row = (key, icon, title, small, onClick, color) => (
    <div key={key} className={'srRow' + (busy === key ? ' busy' : '')}><button type="button" className="srMainBtn" aria-busy={busy === key || undefined} onClick={() => choose(key, onClick)}>
      <span className="srIcon" style={color ? { color } : undefined}>{icon}</span>
      <span className="srMain"><b>{title}</b><small>{small}</small></span>
      {busy === key && <Loader2 size={18} className="srSpin" aria-label="Loading" />}
    </button></div>
  );
  const group = (title, list) => list.length > 0 && (
    <div className="srGroup"><div className="srHead">{title} · {list.length}</div>
      {list.map((p) => row(p.id, <RoomIcon place={p} />, p.name, sub(model, p), () => onSelect(p.id), p.store?.category?.color))}
    </div>
  );
  const quick = !isStart && !floor && !cat && [
    (!t || /^(rest|toil|wash|wc|loo)/.test(t)) && row('wc', <Toilet size={18} aria-hidden="true" />, 'Nearest restroom', 'Closest one to where you are', () => onNearest('restroom')),
    (!t || /^(stair|exit|fire)/.test(t)) && row('stairs', <Footprints size={18} aria-hidden="true" />, 'Nearest stairs', 'Closest staircase to where you are', () => onNearest('fire')),
    /^(lift|elev)/.test(t) && row('lifts', <LiftIcon size={18} />, 'Lifts', 'Show them on this floor', onShowLifts),
  ].filter(Boolean);
  const title = isStart ? 'Starting point' : 'Destination';
  return (
    <div className={'placePicker' + (full ? ' full' : '')} role="dialog" aria-modal={full || undefined} aria-label={title}>
      <div className="ppHead">
        <button type="button" className="mIconBtn" aria-label="Close search" onClick={onClose}><ArrowLeft size={20} /></button>
        <div className="srInput">
          <Search size={17} aria-hidden="true" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={isStart ? 'Where are you now?' : 'Where do you want to go?'} aria-label={isStart ? 'Search starting point' : 'Search destination'} />
          {q && <button type="button" className="ppClear" aria-label="Clear search" onClick={() => setQ('')}><X size={16} /></button>}
        </div>
      </div>
      <div className="srFilters" role="group" aria-label="Filters">
        <SlidersHorizontal size={15} aria-hidden="true" />
        <select value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Floor filter">
          <option value="">All floors</option>{model.floors.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Department type">
          <option value="">All departments</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="ppList">
        {quick?.length > 0 && <div className="srGroup"><div className="srHead">Nearby</div>{quick}</div>}
        {isStart && group('Entrances & QR points', points)}
        {group('Departments & rooms', rooms)}
        {!isStart && group('Entrances & QR points', points)}
        {!found.length && !quick?.length && <div className="muted small srEmpty">No matches{q ? ` for “${q}”` : ''}. Try “scan”, “billing” or “onco”.</div>}
      </div>
    </div>
  );
}
