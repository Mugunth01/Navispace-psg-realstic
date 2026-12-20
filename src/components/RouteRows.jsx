import React from 'react';
import { ArrowUpDown, X } from 'lucide-react';

// Start over destination, swap on the right: the From / To box of the phone header and the desktop panel.
// Tapping a row opens the place search (PlacePicker).
export default function RouteRows({ startPlace, destPlace, onEditStart, onEditDest, onSwap, onClearDest }) {
  return (
    <div className="mRouteCard inHeader" aria-label="Route">
      <div className="mRouteRows">
        <button type="button" className="mRouteField" onClick={onEditStart} aria-label={`From: ${startPlace?.name ?? 'choose starting point'}`}>
          <span className="mDot mDotFrom" aria-hidden="true" />
          <span className="mRouteText"><b>{startPlace?.name ?? 'Choose starting point'}</b></span>
          {startPlace && <span className="mRouteFloor">{startPlace.floor}</span>}
        </button>
        <div className="mRouteDivider" />
        <div className="mRouteFieldWrap">
          <button type="button" className="mRouteField" onClick={onEditDest} aria-label={`To: ${destPlace?.name ?? 'search destination'}`}>
            <span className="mDot mDotTo" aria-hidden="true" />
            <span className="mRouteText"><b className={destPlace ? '' : 'placeholder'}>{destPlace?.name ?? 'Search destination'}</b></span>
            {destPlace && <span className="mRouteFloor">{destPlace.floor}</span>}
          </button>
          {destPlace && <button type="button" className="mClearBtn" aria-label="Clear destination" onClick={onClearDest}><X size={18} /></button>}
        </div>
      </div>
      <button type="button" className="mSwapBtn" aria-label="Swap start and destination" disabled={!destPlace} onClick={onSwap}><ArrowUpDown size={18} /></button>
    </div>
  );
}
