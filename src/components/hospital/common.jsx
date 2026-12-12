import React from 'react';
import './hospital.css';
import {
  Stethoscope, Microscope, Ambulance, Pill, BedDouble, Coffee, Info, Toilet, DoorOpen, MapPin, Footprints,
} from 'lucide-react';
import { LiftIcon } from '../icons.jsx';

const BY_CAT = { opd: Stethoscope, diagnostics: Microscope, emergency: Ambulance, pharmacy: Pill, inpatient: BedDouble, amenities: Coffee, services: Info };
export const catOf = (p) => p?.store?.category?.id || p?.categoryId || null;

export function RoomIcon({ place, size = 18 }) {
  if (place?.kind === 'LIFT') return <LiftIcon size={size} />;
  if (place?.kind === 'FACILITY') { const I = place.facility === 'restroom' ? Toilet : Footprints; return <I size={size} strokeWidth={1.8} aria-hidden="true" />; }
  if (place?.kind === 'ANCHOR') { const I = place.category === 'services' && place.id?.startsWith('kiosk') ? MapPin : DoorOpen; return <I size={size} strokeWidth={1.8} aria-hidden="true" />; }
  const I = BY_CAT[catOf(place)] || Stethoscope;
  return <I size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export const floorName = (model, code) => model?.floorByCode?.[code]?.name || code;

// "Ground Floor · Diagnostics"
export function roomSub(model, p) {
  return [floorName(model, p.floor), p.store?.category?.name].filter(Boolean).join(' · ');
}

export const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{Mn}/gu, '');
export function searchRooms(model, q) {
  const t = norm(q).trim();
  const units = Object.values(model.unitsByFloor).flat().filter((u) => u.mapped && !u.hidden);
  if (!t) return units;
  const score = (u) => (norm(u.name).startsWith(t) ? 0 : norm(u.name).split(/\s+/).some((w) => w.startsWith(t)) ? 1 : 2);
  return units.filter((u) => [u.name, u.store?.category?.name, u.store?.keywords, u.nameTa].some((x) => norm(x).includes(t)))
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
