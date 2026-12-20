import React, { useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import HospitalMenu from '../hospital/HospitalMenu.jsx';
import PsgLogo from '../PsgLogo.jsx';
import RouteRows from '../RouteRows.jsx';

// Top bar: the hospital's logo, its name and the menu, then the start / destination box, so the map below stays
// clear. While navigating it becomes "Navigating to X" (the route is closed from the route box, not from here).
export default function MobileHeader({ title, navigating, destName, menu, demo, navControls, route }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {   // tap outside closes the menu
    if (!menuOpen) return undefined;
    const close = (e) => { if (!wrap.current?.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);
  if (navigating) {
    return (
      <header className="mHeader mHeaderNav">
        <PsgLogo />
        <div className="mHeaderTitles"><small>Navigating to</small><b>{destName}</b></div>
        {navControls}
      </header>
    );
  }
  return (
    <div className="mHeaderBox" role="banner">
      <div className="mHeader">
        <PsgLogo />
        <div className="mHeaderTitles">
          <b>{title || 'NaviSpace'}</b>
          <small>NaviSpace · Indoor navigation{demo && <span className="demoPill small">Sample data</span>}</small>
        </div>
        <div className="mMenuWrap" ref={wrap}>
          <button type="button" className="mIconBtn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}><Menu size={21} /></button>
          {menuOpen && <div className="mMenuSheet acMenu" role="menu"><HospitalMenu {...menu} onClose={() => setMenuOpen(false)} /></div>}
        </div>
      </div>
      {route && <RouteRows {...route} />}
    </div>
  );
}
