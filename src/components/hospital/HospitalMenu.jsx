import React from 'react';
import { Building2, Trees } from 'lucide-react';

// The menu holds one choice: the hospital from inside, or the campus from outside. A route is always shown inside,
// so the switch waits while one is on screen.
export default function HospitalMenu({ outdoor, onOutdoor, locked, onClose }) {
  return (
    <>
      <div className="mMenuLabel">View</div>
      <div className="mThemeSwitch" role="radiogroup" aria-label="Indoor or outdoor view">
        {[[false, Building2, 'Indoor'], [true, Trees, 'Outdoor']].map(([id, Glyph, label]) => (
          <button key={label} type="button" role="radio" aria-checked={outdoor === id} className={outdoor === id ? 'on' : ''} disabled={locked} onClick={() => { onOutdoor(id); onClose(); }}>
            <Glyph size={15} aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      {locked && <div className="mMenuNote">Close the route first to look from outside.</div>}
    </>
  );
}
