// A tall soft light beam over the destination, visible from anywhere on the campus (realistic look).
// It fades away when the camera comes close at eye level, so it never fills the view on arrival.
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export default function DestBeam({ color = '#ff5a5f', height = 14 }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: 'varying float vH; varying vec3 vN; varying vec3 vV; void main(){ vH = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime, uFade; varying float vH; varying vec3 vN; varying vec3 vV;
      void main(){ float rim = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 0.6); /* clamped: pow of a hair below 0 is NaN, and bloom spreads a NaN over the whole frame */ float fade = (1.0 - vH) * (1.0 - vH) * smoothstep(0.0, 0.04, vH);
        float pulse = 0.8 + 0.2 * sin(uTime * 2.4 - vH * 10.0);
        gl_FragColor = vec4(uColor * 0.9, fade * rim * 0.55 * pulse * uFade); }`,
  }), [color]);
  const ref = useRef();
  const wp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, dt) => {
    mat.uniforms.uTime.value += dt;
    if (!ref.current) return;
    ref.current.getWorldPosition(wp);
    const d = Math.hypot(camera.position.x - wp.x, camera.position.y - wp.y);
    mat.uniforms.uFade.value = camera.position.z < 3 ? THREE.MathUtils.smoothstep(d, 1.4, 4.5) : 1;
  });
  return (
    <mesh ref={ref} position={[0, 0, height / 2]} rotation={[Math.PI / 2, 0, 0]} material={mat} renderOrder={30} raycast={() => null}>
      <cylinderGeometry args={[0.28, 0.42, height, 24, 1, true]} />
    </mesh>
  );
}
