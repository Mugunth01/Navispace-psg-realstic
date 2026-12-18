// A tall soft light beam over the destination, visible from anywhere on the campus (realistic look).
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export default function DestBeam({ color = '#ff5a5f', height = 14 }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 } },
    vertexShader: 'varying float vH; varying vec3 vN; varying vec3 vV; void main(){ vH = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying float vH; varying vec3 vN; varying vec3 vV;
      void main(){ float rim = pow(1.0 - abs(dot(vN, vV)), 0.6); float fade = (1.0 - vH) * (1.0 - vH) * smoothstep(0.0, 0.04, vH);
        float pulse = 0.8 + 0.2 * sin(uTime * 2.4 - vH * 10.0);
        gl_FragColor = vec4(uColor * 0.9, fade * rim * 0.55 * pulse); }`,
  }), [color]);
  const ref = useRef();
  useFrame((_, dt) => { mat.uniforms.uTime.value += dt; });
  return (
    <mesh ref={ref} position={[0, 0, height / 2]} rotation={[Math.PI / 2, 0, 0]} material={mat} renderOrder={30} raycast={() => null}>
      <cylinderGeometry args={[0.28, 0.42, height, 24, 1, true]} />
    </mesh>
  );
}
