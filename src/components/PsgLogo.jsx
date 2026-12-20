import React from 'react';

// The hospital's own logo (public/brand/psg-logo.webp, from the file the hospital team supplied), on a white plate.
export default function PsgLogo() {
  return <span className="psgLogo"><img src={`${import.meta.env.BASE_URL}brand/psg-logo.webp`} alt="PSG Hospitals" width="360" height="293" /></span>;
}
