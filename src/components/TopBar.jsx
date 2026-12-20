import React, { useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import HospitalMenu from './hospital/HospitalMenu.jsx';

// Desktop header: how you look at the map (the same choices as the phone's view drop-down) and the menu.
export default function TopBar({ viewValue, viewOptions, onView, menu, demo }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <header>
      <div className="seg" role="group" aria-label="View">
        {viewOptions.map(([id, text]) => <button key={id} type="button" className={viewValue === id ? 'active' : ''} aria-pressed={viewValue === id} onClick={() => onView(id)}>{text}</button>)}
      </div>
      <div className="topSpacer" />
      {demo && <span className="demoPill" title="Could not reach the hospital database — showing the bundled sample layout">Sample data</span>}
      <div className="mMenuWrap" ref={wrap}>
        <button type="button" className="deskMenuBtn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((x) => !x)}><Menu size={18} aria-hidden="true" /></button>
        {open && <div className="mMenuSheet acMenu" role="menu"><HospitalMenu {...menu} onClose={() => setOpen(false)} /></div>}
      </div>
    </header>
  );
}
