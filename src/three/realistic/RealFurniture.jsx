// The rooms' furniture on the High tier: real models placed by furnish.js, one instanced mesh per model.
import React, { useMemo } from 'react';
import { graphEdges } from '../HospitalRooms.jsx';
import { furnishRooms } from './furnish.js';
import AssetInstances from './Instances.jsx';

export default function RealFurniture({ rooms, floor, only = null, people = true }) {
  const items = useMemo(() => furnishRooms(rooms, floor ? graphEdges(floor) : [], { only, people }), [rooms, floor, only, people]);
  return (
    <group>
      {[...items].map(([name, list]) => <AssetInstances key={name} name={name} items={list} ring={name.startsWith('lm_') ? Infinity : 60} />)}
    </group>
  );
}
