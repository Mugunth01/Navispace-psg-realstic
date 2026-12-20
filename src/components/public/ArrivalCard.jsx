import React from 'react';
import { Check } from 'lucide-react';

// Shown for three seconds once the visitor has arrived, then the app goes back to the map by itself (App.jsx).
export default function ArrivalCard({ place }) {
  return (
    <div className="arrival" role="status" aria-live="polite">
      <span className="arrTick" aria-hidden="true"><Check size={26} strokeWidth={3} /></span>
      <h2>You have arrived</h2>
      <p className="arrPlace">{place.name}</p>
      <p className="arrKind">Glad to guide you</p>
    </div>
  );
}
