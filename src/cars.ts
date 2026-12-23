// The three car slots. Public labels stay unbranded.
export type ClipName = 'start' | 'idle' | 'rev' | 'shutoff' | 'door' | 'trunk';
export const CLIPS: ClipName[] = ['start', 'idle', 'rev', 'shutoff', 'door', 'trunk'];

export interface Detail { label: string; value: string; at: [number, number, number]; }

export interface CarDef {
  id: string;
  label: string;
  file: string;
  length: number;          // real-world length in metres, used to scale the model
  rotateY?: number;        // radians, if the model's nose is not +Z
  sound: { cyl: number; baseHz: number; bright: number };
  details: Detail[];
  slotNote?: string;
}

// Detail tap points are in car space: +Z is the nose, x right, y up, metres.
export const CARS: CarDef[] = [
  {
    id: 'classic',
    label: 'classic sports car',
    file: 'models/classic-sports.glb',
    length: 4.5,
    sound: { cyl: 6, baseHz: 38, bright: 1.0 },
    details: [
      { label: 'price', value: 'ask the dealer', at: [0, 1.05, 1.6] },
      { label: 'year', value: 'example: 1970s', at: [0, 1.25, -1.9] },
      { label: 'mileage', value: 'example: 62,000 mi', at: [1.0, 0.9, 0.2] },
    ],
  },
  {
    id: 'luxury',
    label: 'luxury sedan',
    file: 'models/luxury-sedan.glb',
    length: 5.3,
    rotateY: Math.PI,        // this model's nose points -Z
    sound: { cyl: 8, baseHz: 30, bright: 0.7 },
    details: [
      { label: 'price', value: 'ask the dealer', at: [0, 1.15, 2.0] },
      { label: 'year', value: 'example: 2022', at: [0, 1.25, -2.3] },
      { label: 'mileage', value: 'example: 18,400 mi', at: [1.05, 1.0, 0.3] },
    ],
  },
  {
    id: 'sedan',
    label: 'sedan',
    file: 'models/sedan.glb',
    length: 4.8,
    sound: { cyl: 4, baseHz: 34, bright: 0.85 },
    details: [
      { label: 'price', value: 'ask the dealer', at: [0, 1.1, 1.9] },
      { label: 'year', value: 'example: 2021', at: [0, 1.2, -2.1] },
      { label: 'mileage', value: 'example: 31,200 mi', at: [1.0, 0.95, 0.3] },
    ],
  },
];

// Where each car stands in the room (on top of the Bob plinths, 8 cm high).
export const SLOTS: [number, number, number][] = [[-6, 0.08, 0], [0, 0.08, 0], [6, 0.08, 0]];
