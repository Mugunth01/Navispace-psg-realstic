// Realistic surfaces without touching geometry: materials sample tileable textures by WORLD position in
// the shader (floors from above, walls from the side), so the map data, UVs and merged meshes stay as
// they are. Textures live in public/textures (tools/textures/make_textures.py), cached by the service worker.
import * as THREE from 'three';
import { CINEMATIC } from './look.js';

const loader = new THREE.TextureLoader();
const cache = new Map();
export function tex(name, repeatWrap = true) {
  if (cache.has(name)) return cache.get(name);
  const t = loader.load(`${import.meta.env.BASE_URL}textures/${name}.webp`);
  if (repeatWrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(name, t);
  return t;
}

const VARY = 'varying vec3 vWPos;\nvarying vec3 vWNrm;\n';
function patchVertex(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VARY)
    .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 nsWp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      nsWp = instanceMatrix * nsWp;
    #endif
    vWPos = (modelMatrix * nsWp).xyz;
    vWNrm = normalize(mat3(modelMatrix) * objectNormal);
  }`);
}

// Rooms, plates, corridors: marble floor from above (tinted by the room's own colour by `floorTint`),
// painted plaster on walls with a soft darkening at the foot and a grey skirting, plain tops.
// Units: 1 map unit = 2.5 m, so a 1.2 m marble repeat (2 x 60 cm tiles) is 0.48 units.
// Cinematic look: polished beige granite instead of marble, with a black granite inlay band framing every
// 6 m square of the corridors and halls (rooms keep their tinted floors and no inlay), and a mirror-like
// polish on floors only.
// Top view of the cinematic look: one switch for every surface. On, floors, walls and ground drop their
// textures, polish and inlay and show their own colour, lightened like the plan of the standard look.
export const PLAIN = { value: 0 };
// plainShade: how light a floor with no room colour is in the plain top view (plates darker than corridors).
export function floorWallSurface(material, { floorTint = 0.4, floorMaxZ = 0.06, skirting = true, floorSize = 0.96, wallSize = 1.2, plainShade = 1 } = {}) {
  const uniforms = {
    uFloorMap: { value: tex(CINEMATIC ? 'granite_floor' : 'marble_floor') }, uWallMap: { value: tex('plaster') },
    uFloorSize: { value: floorSize }, uWallSize: { value: wallSize }, uFloorTint: { value: floorTint },
    uFloorMaxZ: { value: floorMaxZ }, uSkirting: { value: skirting ? 1 : 0 },
    uInlay: { value: CINEMATIC && floorTint < 0.01 ? 1 : 0 }, uFloorRough: { value: CINEMATIC ? 0.34 : -1 },
    uPlain: PLAIN, uPlainShade: { value: plainShade },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${VARY}uniform sampler2D uFloorMap; uniform sampler2D uWallMap;
uniform float uFloorSize, uWallSize, uFloorTint, uFloorMaxZ, uSkirting, uInlay, uFloorRough, uPlain, uPlainShade;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 an = abs(normalize(vWNrm));
    if (uPlain > 0.5) {
      if (an.z > 0.6 && vWPos.z < uFloorMaxZ) diffuseColor.rgb = mix(vec3(uPlainShade), diffuseColor.rgb, uFloorTint * 0.42);
    } else if (an.z > 0.6) {
      if (vWPos.z < uFloorMaxZ) {
        vec3 marble = texture2D(uFloorMap, vWPos.xy / uFloorSize).rgb;
        diffuseColor.rgb = marble * mix(vec3(1.0), diffuseColor.rgb, uFloorTint);
        if (uInlay > 0.5) {
          vec2 q = abs(fract(vWPos.xy / 2.4) - 0.5) * 2.4;
          float ring = max(q.x, q.y), aa = fwidth(ring) + 1e-4;
          float band = smoothstep(0.93 - aa, 0.93 + aa, ring) * (1.0 - smoothstep(0.97 - aa, 0.97 + aa, ring));
          band *= 1.0 - smoothstep(14.0, 30.0, distance(cameraPosition, vWPos));   // a detail for walking, not a grid on the map
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.047, 0.045) + marble.r * 0.05, band * 0.85);
        }
      }
    } else {
      vec2 uvw = (an.x > an.y ? vWPos.yz : vWPos.xz) / uWallSize;
      diffuseColor.rgb *= texture2D(uWallMap, uvw).rgb * 1.04;
      diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 0.2, vWPos.z));
      if (uSkirting > 0.5 && vWPos.z < 0.04) diffuseColor.rgb = vec3(0.32, 0.31, 0.30);
    }
  }`);
  };
  if (CINEMATIC) {
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, r) => {
      prev(shader, r);
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  if (uFloorRough >= 0.0 && abs(normalize(vWNrm)).z > 0.6 && vWPos.z < uFloorMaxZ) roughnessFactor = uFloorRough;
  if (uPlain > 0.5) roughnessFactor = 1.0;`);
    };
  }
  material.customProgramCacheKey = () => 'ns-floorwall';
  material.roughness = Math.min(material.roughness ?? 0.5, 0.45);
  material.needsUpdate = true;
  return material;
}

// Outdoor ground built from vertex colours: each known colour becomes a textured surface
// (grass, asphalt, pavers); colours not in the list (kerbs, road lines, parked cars) stay as they are.
// kinds: 1 grass, 2 asphalt, 3 paver
export function groundSurface(material, palette) {
  const cols = palette.map(([c]) => new THREE.Color(c));
  const kinds = palette.map(([, k]) => k);
  const N = cols.length;
  const uniforms = {
    uGrass: { value: tex('grass') }, uAsphalt: { value: tex('asphalt') }, uPaver: { value: tex('paver') },
    uPal: { value: cols }, uKind: { value: kinds }, uPlain: PLAIN,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${VARY}uniform sampler2D uGrass; uniform sampler2D uAsphalt; uniform sampler2D uPaver;
uniform vec3 uPal[${N}]; uniform int uKind[${N}]; uniform float uPlain;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  #ifdef USE_COLOR
  if (uPlain < 0.5) {
    int kind = 0;
    for (int i = 0; i < ${N}; i++) { if (distance(vColor.rgb, uPal[i]) < 0.004) kind = uKind[i]; }
    vec2 w = vWPos.xy;
    if (kind == 1) {
      vec2 r = vec2(w.x * 0.8 - w.y * 0.6, w.x * 0.6 + w.y * 0.8);              // second sample turned 37 deg
      vec3 g = texture2D(uGrass, w / 4.0).rgb * texture2D(uGrass, r / 23.0 + 0.37).rgb * 2.05;
      g *= mix(0.82, 1.12, texture2D(uGrass, w / 137.0 + 0.71).g * 2.2);         // very large patches break the repeat
      diffuseColor.rgb = mix(g, vec3(dot(g, vec3(0.3, 0.59, 0.11))), 0.12);
    } else if (kind == 2) {
      diffuseColor.rgb = texture2D(uAsphalt, w / 1.6).rgb * 1.1;
    } else if (kind == 3) {
      diffuseColor.rgb = texture2D(uPaver, w / 1.2).rgb * 1.05;
    }
  }
  #endif`);
  };
  material.customProgramCacheKey = () => 'ns-ground-' + N;
  material.needsUpdate = true;
  return material;
}
