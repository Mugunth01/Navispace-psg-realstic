import React, { useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { etaMinutes, formatMetres } from '../../utils/format.js';
import { LiftIcon, EscalatorIcon, PlaceIcon } from '../icons.jsx';

const TRAVEL_MODES = [
  { id: 'lift', Icon: LiftIcon, label: 'Lift' },
  { id: 'escalator', Icon: EscalatorIcon, label: 'Escalator' },
];
const WalkDot = () => <span className="stepDot" aria-hidden="true" />;
const STEP_ICON = { walk: WalkDot, lift: LiftIcon, escalator: EscalatorIcon, stairs: EscalatorIcon };
const stepText = (s) => (s.type === 'walk' ? `Walk to ${s.toName}` : s.type === 'lift' ? `Lift ${s.coreId} · ${s.from} → ${s.to}` : s.type === 'stairs' ? `${s.name || 'Stairs'} · ${s.from} → ${s.to}` : `Escalator · ${s.from} → ${s.to}`);

// Compact route summary while the whole route is shown from above, just before the walk starts by itself.
// Collapsed: destination, time, distance, Start (with the seconds left). Expanded: the full step list.
export default function MobileRouteSheet({ destPlace, plan, totalDist, transportPref, onChangeTravelMode, onStart, countdown, onClose }) {
  const [open, setOpen] = useState(false);
  if (!destPlace || !plan) return null;
  const cross = plan.ok && plan.steps.some((s) => s.type !== 'walk');
  const crossFloor = plan.ok ? cross : true;

  return (
    <div className={'mSheet mRouteSheet' + (open ? ' open' : '')} role="region" aria-label={`Route to ${destPlace.name}`}>
      <div className="cardTools">
        {plan.ok && !plan.same && <button type="button" aria-label={open ? 'Hide the steps' : 'Show the steps'} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</button>}
        <button type="button" aria-label="Close the route" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="mSheetTitle">
        <span className="mSheetIcon"><PlaceIcon place={destPlace} size={20} /></span>
        <div className="mSheetTitleText">
          <b>{destPlace.name}</b>
          {plan.ok
            ? <small>{plan.same ? plan.note : `${etaMinutes(totalDist) ?? 1} min · ${formatMetres(totalDist)} walk · ${destPlace.floor}`}</small>
            : <small className="err">{plan.error}</small>}
        </div>
        {plan.ok && !plan.same && <button type="button" className="mStartBtn" onClick={onStart}>Start{countdown ? <i aria-hidden="true">{countdown}</i> : null}</button>}
      </div>
      {plan.note && !plan.same && <div className="mAdviseNote">{plan.note}</div>}
      {false && crossFloor && (
        <div className="mSeg" role="radiogroup" aria-label="Travel between floors by">
          {TRAVEL_MODES.map(({ id, Icon, label }) => (
            <button key={id} type="button" role="radio" aria-checked={transportPref === id}
              className={transportPref === id ? 'on' : ''} onClick={() => onChangeTravelMode(id)}>
              <Icon size={17} />{label}
            </button>
          ))}
        </div>
      )}
      {open && plan.ok && (
        <ol className="mStepList">
          {plan.steps.map((s, i) => <li key={i}>{React.createElement(STEP_ICON[s.type], { size: 16 })}{stepText(s)}{s.type === 'walk' && <small>{s.floor}</small>}</li>)}
        </ol>
      )}
    </div>
  );
}
