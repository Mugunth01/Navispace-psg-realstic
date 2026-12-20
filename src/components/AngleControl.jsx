import React from 'react';

// + raises the camera (looking down more), − lowers it. Turning is done on the map itself: drag, or twist two fingers.
const STEP = 0.1;
export default function AngleControl({ sceneRef, className = '' }) {
  const tilt = (d) => sceneRef.current?.look(0, d);
  return (
    <div className={'mapCtl angleCtl ' + className} role="group" aria-label="Camera angle">
      <button type="button" onClick={() => tilt(-STEP)} aria-label="Camera up" title="Camera up">+</button>
      <span aria-hidden="true">Angle</span>
      <button type="button" onClick={() => tilt(STEP)} aria-label="Camera down" title="Camera down">−</button>
    </div>
  );
}
