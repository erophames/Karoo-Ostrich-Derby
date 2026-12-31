// Every race track. id goes over the wire and into the address (?track=capetown). The first one is the default.
import { CAPETOWN_LINE, CAPETOWN_WALL } from './capetown.js';
export const TRACKS = [
  { id: 'karoo', name: 'Karoo', title: 'Dust road, koppies, late sun', start: 'Karoo', laps: 2,
    ctrl: [ // x, z, width
      [0, -260, 16], [0, -80, 16], [14, 110, 15], [85, 255, 13], [225, 300, 12], [330, 215, 12], [345, 70, 13],
      [270, -20, 11], [235, -125, 11], [305, -235, 12], [275, -370, 13], [135, -430, 13], [20, -395, 15],
    ] },
  { id: 'capetown', name: 'Cape Town', title: 'Beach, city streets, Table Mountain', start: 'Cape Town', laps: 1, line: CAPETOWN_LINE, wall: CAPETOWN_WALL },
];
export const OPEN_TRACKS = TRACKS.filter((t) => !t.wip); // shown in the menu
export const trackDef = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
export const isTrack = (id) => typeof id === 'string' && TRACKS.some((t) => t.id === id);
