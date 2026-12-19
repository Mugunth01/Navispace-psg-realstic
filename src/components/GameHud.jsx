// Cinematic look, game-style overlays on the 3D view:
//   - letterbox bars while the lift sequence plays (stepping in, riding, stepping out), like a cut-scene
//   - the objective line along the bottom of the view while walking: where the guide is taking you
// Purely presentational: no state of its own, nothing here changes the journey.
import React from 'react';

export function CineBars({ on }) {
  return <div className={'cineBars' + (on ? ' on' : '')} aria-hidden="true"><i /><i /></div>;
}

export function Objective({ dest, floorName, show }) {
  if (!show || !dest) return null;
  return (
    <div className="cineObjective" role="status" aria-live="polite">
      <span className="cineObjLabel">Objective</span>
      <span className="cineObjText">Follow the guide to <b>{dest}</b>{floorName ? <small> · {floorName}</small> : null}</span>
    </div>
  );
}
