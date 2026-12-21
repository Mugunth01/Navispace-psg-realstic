import React from 'react';
import MobileHeader from './MobileHeader.jsx';
import PlacePicker from '../PlacePicker.jsx';
import AngleControl from '../AngleControl.jsx';
import MobileRouteSheet from './MobileRouteSheet.jsx';
import MobileTabs from './MobileTabs.jsx';
import EventsPanel from '../hospital/EventsPanel.jsx';
const ParkingPanel = () => null;
const PromoSlider = () => null;
const isParking = () => false;
import './mobile.css';

// Phone layout. All state lives in App.jsx (shared with desktop). Bottom tabs: Map / Events; the place search
// opens from the start / destination box in the header.
export default function MobileShell(props) {
  const {
    model, scene, sceneRef, floorTitle, viewMode, menu,
    places, onSelectDestination, onSelectStart, startPlace, destPlace, onSwap, clearRoute,
    transportPref, setTransportPref, plan, totalDist, onStartNavigation, navigating, countdown, picker, setPicker,
    tab, setTab, sheet, navCard, arrival, demo, onShowLifts, onNearest,
    roaming, roamBar,
  } = props;
  const onMap = tab === 'map' || tab === 'parking';
  const onDeck = isParking(props.floor);
  const showParking = tab === 'parking' || (tab === 'map' && onDeck && !sheet && !navigating && !destPlace && !props.arrival && !!props.parking?.selectedSlot);
  const showAds = tab === 'map' && ((navigating && !sheet && !arrival) || (onDeck && !showParking && !sheet && !destPlace && !arrival)) && model.promotions.length > 0;

  return (
    <div className={'mShell' + (navigating ? ' navigating' : '')}>
      <MobileHeader title={model.settings?.hospital_name} navigating={navigating} destName={destPlace?.name} menu={menu} demo={demo} navControls={props.navHeaderCtl}
        route={onMap && !navigating && tab === 'map' && !props.hunting ? { startPlace, destPlace, onSwap, onClearDest: clearRoute,
          onEditStart: () => setPicker('start'), onEditDest: () => setPicker('dest') } : null} />

      <div className="mMapArea">
        {scene}
        {onMap && <div className={'mFloorTitle' + (tab === 'map' && !navigating ? '' : ' high')}>{floorTitle}</div>}
        {tab === 'map' && !sheet && !roaming && !arrival && !navigating && !props.inLift && viewMode !== '2d' && <AngleControl sceneRef={sceneRef} className="mMapCtl" />}
        {props.qrNote}
        {tab === 'map' && roamBar}

        {tab === 'events' && (
          <div className="mPanel" role="region" aria-label="Events">
            <EventsPanel model={model} onRoom={(u) => props.openStore(u)} onDirections={onSelectDestination} />
          </div>
        )}
        {tab === 'map' && arrival}
      </div>

      {showParking && (
        <div className="mSheet mParkingSheet" role="region" aria-label="Parking">
          <ParkingPanel model={model} floor={props.floor} {...props.parking} />
        </div>
      )}

      {tab === 'map' && !sheet && !navigating && destPlace && (
        <MobileRouteSheet destPlace={destPlace} plan={plan} totalDist={totalDist}
          transportPref={transportPref} onChangeTravelMode={setTransportPref} onStart={onStartNavigation} countdown={countdown} onClose={clearRoute} />
      )}
      {tab === 'map' && !sheet && navCard}
      {showAds && (
        <div className="mNavAd" aria-label="Sponsored">
          <PromoSlider promotions={model.promotions} onPromotion={props.openPromotion} onPromoView={props.onPromoView} />
        </div>
      )}
      {sheet}

      {picker && (
        <PlacePicker full mode={picker.mode} places={places} model={model} onClose={() => setPicker(null)}
          onNearest={(kind) => { setPicker(null); onNearest(kind); }} onShowLifts={() => { setPicker(null); onShowLifts(); }}
          onSelect={(id) => { setPicker(null); (picker.mode === 'start' ? onSelectStart : onSelectDestination)(id); }} />
      )}

      {!navigating && <MobileTabs tab={tab} setTab={props.onTab || setTab} />}
    </div>
  );
}
