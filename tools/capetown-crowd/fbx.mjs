// Reads Rocketbox FBX files in Node with three's own loader. Textures are not loaded here (paint.mjs reads the .tga files).
import fs from 'node:fs'; import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {}, style: {} });
globalThis.document ||= { createElementNS: el, createElement: el }; globalThis.window ||= globalThis; globalThis.self ||= globalThis;
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
export const ROOT = new URL('../../assets-src/rocketbox/', import.meta.url).pathname;
export const PEOPLE = ['Female_Adult_01', 'Female_Adult_06', 'Female_Adult_11', 'Female_Adult_12', 'Female_Adult_17', 'Female_Party_02', 'Male_Adult_01', 'Male_Adult_04', 'Male_Adult_12', 'Male_Adult_15', 'Male_Adult_17', 'Male_Adult_18'];
export const CODE = { Female_Adult_01: 'f001', Female_Adult_06: 'f202', Female_Adult_11: 'f011', Female_Adult_12: 'f012', Female_Adult_17: 'f006', Female_Party_02: 'f022', Male_Adult_01: 'm002', Male_Adult_04: 'm006', Male_Adult_12: 'm007', Male_Adult_15: 'm204', Male_Adult_17: 'm022', Male_Adult_18: 'm023' };
export function load(file) { const b = fs.readFileSync(file), w = console.warn; console.warn = () => {}; try { return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); } finally { console.warn = w; } }
export const avatar = (name) => load(`${ROOT}Avatars/Adults/${name}/Export/${name}.fbx`);
export const motion = (name) => load(`${ROOT}Animations/all_animations_max_motextr_static/${name}.max.fbx`);
export { THREE };
