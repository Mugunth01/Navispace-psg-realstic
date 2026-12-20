import React from 'react';
import { Map, CalendarHeart } from 'lucide-react';

const TABS = [['map', 'Map', Map], ['events', 'Events', CalendarHeart]];

export default function MobileTabs({ tab, setTab }) {
  return (
    <nav className="mTabs" aria-label="Sections">
      {TABS.map(([id, label, Icon]) => (
        <button key={id} type="button" className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
          <Icon size={18} aria-hidden="true" /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
