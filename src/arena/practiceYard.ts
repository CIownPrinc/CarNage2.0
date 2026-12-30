import type { ArenaMap } from './arenaMap';

export const PRACTICE_YARD: ArenaMap = {
  id: 'practice-yard',
  name: 'Driving Yard',
  tagline: 'Practice steering, slides and clean rams',
  pits: [],
  trenches: [],
  mounds: [
    { from: { x: 24, z: -12 }, apex: { x: 24, z: 9 }, height: 3, width: 13 },
    { from: { x: 24, z: 27 }, apex: { x: 24, z: 9 }, height: 3, width: 13 },
  ],
  overpasses: [{ from: { x: -25, z: 14 }, to: { x: -43, z: 14 } }],
  coinSpots: [],
  healSpots: [{ position: { x: -34, z: 27 }, groundY: 0 }],
  crateSpots: [],
  theme: { dirt: '#777065', dirtSpeckles: ['#5e584e', '#928775', '#b3a08a'] },
};
