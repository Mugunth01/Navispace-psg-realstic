// One landmark model (lm_*) at the origin of its parent group: front (model -Y) turned by `rot`.
import React, { useMemo } from 'react';
import AssetInstances from './Instances.jsx';

export default function Landmark({ name, rot = 0, scale = 1, z = 0 }) {
  const items = useMemo(() => [[0, 0, z, rot, scale]], [rot, scale, z]);
  return <AssetInstances name={name} items={items} ring={Infinity} />;
}
