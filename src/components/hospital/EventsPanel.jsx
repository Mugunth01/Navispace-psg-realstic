import React from 'react';
import { CalendarHeart, Droplet, Syringe, Megaphone, Stethoscope, Sparkles, MapPin } from 'lucide-react';

// Events announced from the admin (camps, blood donation drives …), each pinned to a block.
export const EVENT_KINDS = {
  camp: { label: 'Medical camp', Icon: Stethoscope, color: '#0e9f6e' },
  blood_donation: { label: 'Blood donation', Icon: Droplet, color: '#e5484d' },
  vaccination: { label: 'Vaccination', Icon: Syringe, color: '#2f80ff' },
  awareness: { label: 'Awareness programme', Icon: Megaphone, color: '#f08c00' },
  screening: { label: 'Free screening', Icon: Sparkles, color: '#8b5cf6' },
  other: { label: 'Event', Icon: CalendarHeart, color: '#0f766e' },
};
export const kindOf = (e) => EVENT_KINDS[e.kind] || EVENT_KINDS.other;
export const isLive = (e, now = Date.now()) => new Date(e.starts_at).getTime() <= now && new Date(e.ends_at).getTime() > now;

const fmt = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export function when(e) {
  const a = new Date(e.starts_at), b = new Date(e.ends_at);
  return a.toDateString() === b.toDateString() ? `${fmt(a)} – ${fmtTime(b)}` : `${fmt(a)} – ${fmt(b)}`;
}

export function EventCard({ e, onDirections, onRoom }) {
  const k = kindOf(e), live = isLive(e);
  return (
    <div className="hEvent" style={{ '--ev': k.color }}>
      <span className="hEventIcon" aria-hidden="true"><k.Icon size={20} /></span>
      <span className="hEventText">
        <small className="hEventKind">{k.label}{live && <b className="hEventLive">Happening now</b>}</small>
        <b>{e.title}</b>
        <small>{when(e)}</small>
        {e.place && <button type="button" className="hEventWhere" onClick={() => onRoom?.(e.place)} disabled={!onRoom}><MapPin size={13} aria-hidden="true" /> {e.place.name}</button>}
        {e.description && <span className="hEventDesc">{e.description}</span>}
      </span>
      {onDirections && e.place && <button type="button" className="srDir" onClick={() => onDirections(e.place.id)}>Directions</button>}
    </div>
  );
}

export default function EventsPanel({ model, onRoom, onDirections }) {
  const now = Date.now();
  const live = model.events.filter((e) => isLive(e, now)), soon = model.events.filter((e) => !isLive(e, now));
  return (
    <div className="searchPanel hEvents">
      {!model.events.length && <div className="muted small srEmpty">No events announced right now. Camps, blood donation drives and other events appear here.</div>}
      {live.length > 0 && <div className="srGroup"><div className="srHead">Happening now · {live.length}</div>{live.map((e) => <EventCard key={e.id} e={e} onRoom={onRoom} onDirections={onDirections} />)}</div>}
      {soon.length > 0 && <div className="srGroup"><div className="srHead">Coming up · {soon.length}</div>{soon.map((e) => <EventCard key={e.id} e={e} onRoom={onRoom} onDirections={onDirections} />)}</div>}
    </div>
  );
}
