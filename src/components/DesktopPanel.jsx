import React from 'react';
import { Navigation, Route, CalendarHeart } from 'lucide-react';
import { etaMinutes } from '../utils/format.js';
import { LiftIcon, EscalatorIcon } from './icons.jsx';
import PlacePicker from './PlacePicker.jsx';
import RouteRows from './RouteRows.jsx';
import PsgLogo from './PsgLogo.jsx';
import EventsPanel from './hospital/EventsPanel.jsx';
import HomeTiles from './hospital/HomeTiles.jsx';

const WalkDot = () => <span className="stepDot" aria-hidden="true" />;
const STEP_ICON = { walk: WalkDot, lift: LiftIcon, escalator: EscalatorIcon, stairs: EscalatorIcon };
const stepText = (s) => (s.type === 'walk' ? `Walk to ${s.toName} (${s.floor})`
  : s.type === 'lift' ? `Lift ${s.coreId}: ${s.from} → ${s.to}` : s.type === 'stairs' ? `${s.name || 'Stairs'}: ${s.from} → ${s.to}` : `Escalator: ${s.from} → ${s.to}`);
const TABS = [['map', 'Map', Route], ['events', 'Events', CalendarHeart]];

// Desktop left panel: the start / destination box with its search, and events.
export default function DesktopPanel(props) {
  const { model, tab, setTab, onTab = setTab } = props;
  return (
    <aside>
      <div className="logo hLogo"><PsgLogo /><span className="hLogoText"><b>{model.settings?.hospital_name || 'Hospital'}</b><small>NaviSpace indoor navigation</small></span></div>
      <nav className="deskTabs" aria-label="Sections">
        {TABS.map(([id, text, Icon]) => (
          <button key={id} type="button" className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
            <Icon size={16} aria-hidden="true" />{text}
          </button>
        ))}
      </nav>
      {tab === 'map' && <Directions {...props} />}
      {tab === 'events' && <section><EventsPanel model={model} onRoom={(u) => props.openStore(u)} onDirections={props.directionsTo} /></section>}
    </aside>
  );
}

function Directions({
  places, startPlace, destPlace, onSelectStart, directionsTo, onSwap, plan, stepIdx, goToStep, picker, setPicker, countdown,
  dist, totalDist = 0, steps = [], floor, clearRoute, onStartNavigation, navigating, model, onNearest, onShowLifts,
}) {
  if (picker) {
    return (
      <PlacePicker key={picker.mode} mode={picker.mode} initialQuery={picker.q} model={model} places={places} onClose={() => setPicker(null)}
        onNearest={(kind) => { setPicker(null); onNearest(kind); }} onShowLifts={() => { setPicker(null); onShowLifts(); }}
        onSelect={(id) => { setPicker(null); (picker.mode === 'start' ? onSelectStart : directionsTo)(id); }} />
    );
  }
  const cross = plan?.ok && plan.steps.some((s) => s.type !== 'walk');
  return (
    <>
      <section className="deskPick">
        <RouteRows startPlace={startPlace} destPlace={destPlace} onSwap={onSwap} onClearDest={clearRoute} onEditStart={() => setPicker('start')} onEditDest={() => setPicker('dest')} />
        {!destPlace && <HomeTiles model={model} className="deskTiles" onDirections={directionsTo} onNearest={onNearest} onSearch={(q) => setPicker('dest', q)} />}
      </section>

      <section>
        <label>Route</label>
        {!plan && <div className="note">Pick a destination. The route shows from above, then the walk starts by itself.</div>}
        {plan && !plan.ok && <div className="warnNote">{plan.error}</div>}
        {plan?.ok && (
          <>
            <div className="stats">
              <div><small>Walking distance</small><b>{totalDist || '—'} m</b></div>
              <div><small>Estimated time</small><b>{totalDist ? `${etaMinutes(totalDist)} min` : '—'}</b></div>
            </div>
            {plan.note && <div className="adviseNote">{plan.note}</div>}
            {!plan.same && !navigating && <button type="button" className="route startNav" onClick={onStartNavigation}><Navigation size={15} aria-hidden="true" /> Start{countdown ? ` · ${countdown}` : ''}</button>}
            {cross && (
              <ol className="journeySteps">
                {plan.steps.map((s, i) => (
                  <li key={i} className={i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''}>
                    <button type="button" onClick={() => goToStep(i)}>{React.createElement(STEP_ICON[s.type], { size: 15 })}<span>{stepText(s)}</span></button>
                  </li>
                ))}
              </ol>
            )}
            {steps.length > 0 && (
              <>
                <small className="stepsHead">On {floor} · {dist} m</small>
                <ol className="steps">{steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
