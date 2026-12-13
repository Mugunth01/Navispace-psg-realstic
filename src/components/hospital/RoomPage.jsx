import React from 'react';
import { X, MapPin, Navigation, Eye } from 'lucide-react';
import { RoomIcon } from './common.jsx';
import { EventCard } from './EventsPanel.jsx';

// A department / room: where it is, any event held there, and the
// navigation actions (Directions, Front view, Start here).
export default function RoomPage({ place, floor, events = [], onDirections, onStartHere, onFrontView, onClose, isMobile }) {
  const cat = place.store?.category;
  return (
    <div className={'pubSheet storePage hRoom' + (isMobile ? ' mobile' : '')} role="dialog" aria-label={place.name}>
      <button type="button" className="sheetClose" aria-label="Close" onClick={onClose}><X size={18} /></button>
      <div className="spHead">
        <span className="spLogo spLogoIcon" style={{ color: cat?.color }}><RoomIcon place={place} size={24} /></span>
        <div className="spTitle">
          <h2>{place.name}</h2>
          <small>{cat?.name || 'Room'}{place.nameTa && place.nameTa !== place.name ? ` · ${place.nameTa}` : ''}</small>
        </div>
      </div>
      {place.photo && <img className="entPhoto" src={place.photo} alt={`Photo of ${place.name}`} loading="lazy" />}
      <div className="spMeta"><span><MapPin size={14} aria-hidden="true" /> {floor?.name || place.floor}</span>
        {place.kind === 'ANCHOR' && place.direction && place.direction !== 'both' && <span>{place.direction === 'in' ? 'Entry only' : 'Exit only'}</span>}
        {place.main && <span>★ Main entrance</span>}</div>
      <div className="spActions">
        <button type="button" className="route" onClick={onDirections}><Navigation size={15} aria-hidden="true" /> Directions</button>
        {onFrontView && place.door && <button type="button" className="ghost frontBtn" onClick={onFrontView}><Eye size={15} aria-hidden="true" /> Front view</button>}
        <button type="button" className="ghost" onClick={onStartHere}>Start here</button>
      </div>
      {events.length > 0 && <>
        <h3 className="spH3">Events here</h3>
        {events.map((e) => <EventCard key={e.id} e={e} />)}
      </>}
    </div>
  );
}
