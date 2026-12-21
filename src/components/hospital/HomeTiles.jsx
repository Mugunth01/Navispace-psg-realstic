import React, { useState } from 'react';
import { Loader2, Stethoscope, Microscope, Ambulance, Pill, ScanLine, Toilet, Info, Banknote } from 'lucide-react';

// Quick destinations, like the hospital app home screen: one tap = route there.
// Each tile names the room codes it prefers; the first that exists wins.
const TILES = [
  { label: 'Emergency', Icon: Ambulance, color: '#e5484d', codes: ['emergency-reception', 'emergency-triage'], cat: 'emergency' },
  { label: 'Reception', Icon: Info, color: '#e09b2d', codes: ['main-reception', 'reception-registration'], cat: 'services' },
  { label: 'Pharmacy', Icon: Pill, color: '#2fa35a', codes: ['pharmacy-counter', 'pharmacy', 'pharmacy-op'], cat: 'pharmacy' },
  { label: 'Laboratory', Icon: Microscope, color: '#4f7fe0', codes: ['central-sample-collection', 'sample-collection', 'clinical-laboratory'], cat: 'diagnostics' },
  { label: 'OPD clinics', Icon: Stethoscope, color: '#21a39a', search: 'opd' },
  { label: 'Billing', Icon: Banknote, color: '#8e6ad6', codes: ['billing-counters', 'billing-insurance'], cat: 'services' },
  { label: 'Scans & X-ray', Icon: ScanLine, color: '#d97706', codes: ['radiology-reception', 'x-ray-1'], cat: 'diagnostics' },
  { label: 'Restrooms', Icon: Toilet, color: '#3b82c4', nearest: 'restroom' },
];

export default function HomeTiles({ model, onDirections, onNearest, onSearch, className = '' }) {
  // A route takes a moment to make: the tapped tile shows a spinner first (painted before the work starts).
  const [busy, setBusy] = useState(null);
  const tap = (t) => {
    if (busy) return;
    if (t.search) return go(t);
    setBusy(t.label);
    requestAnimationFrame(() => requestAnimationFrame(() => { go(t); setTimeout(() => setBusy(null), 1500); }));
  };
  const go = (t) => {
    if (t.nearest) return onNearest(t.nearest);
    if (t.search) return onSearch(t.search);
    const p = t.codes.map((c) => model.unitByCode.get(c)).find(Boolean)
      || Object.values(model.unitsByFloor).flat().find((u) => u.mapped && u.store?.category?.id === t.cat);
    if (p) onDirections(p.id);
  };
  return (
    <div className={'hTiles ' + className} role="group" aria-label="Quick destinations">
      {TILES.map((t) => (
        <button key={t.label} type="button" className="hTile" aria-busy={busy === t.label || undefined} onClick={() => tap(t)} style={{ '--tc': t.color }}>
          <span className="hTileIcon">{busy === t.label ? <Loader2 size={20} className="srSpin" aria-label="Loading" /> : <t.Icon size={20} strokeWidth={1.9} aria-hidden="true" />}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
}
