// The ostriches a player can pick. Stats 0..1. Colours are linear-ish sRGB hex used by the ostrich shader.
export const ROSTER = [
  { id: 'swartberg', name: 'Swartberg', title: 'South African Black', sex: 'cock', stats: { speed: .78, accel: .70, stamina: .72, strength: .74, agility: .70 },
    colors: { body: '#15120f', plume: '#efe9dc', skin: '#a3968a', leg: '#b08d7c', flush: '#c9563f' }, cloth: '#b3261e', blurb: 'Bred in Oudtshoorn. Good at everything.' },
  { id: 'rooinek', name: 'Rooinek', title: 'Red-neck cock', sex: 'cock', stats: { speed: .92, accel: .60, stamina: .58, strength: .66, agility: .60 },
    colors: { body: '#1b1512', plume: '#f4eee2', skin: '#c9705c', leg: '#cf7d68', flush: '#d8452f' }, cloth: '#e0a11b', blurb: 'The fastest neck in the Karoo. Tires quickly.' },
  { id: 'bloubul', name: 'Bloubul', title: 'Zimbabwe Blue', sex: 'cock', stats: { speed: .66, accel: .55, stamina: .80, strength: .98, agility: .46 },
    colors: { body: '#1a1b1e', plume: '#dcdad6', skin: '#7f8a96', leg: '#7d858f', flush: '#8f98a6' }, cloth: '#1f4e8c', blurb: 'A 150 kg wall of bird. Kicks like a mule.' },
  { id: 'vaalhen', name: 'Vaalhen', title: 'Karoo hen', sex: 'hen', stats: { speed: .70, accel: .88, stamina: .74, strength: .52, agility: .92 },
    colors: { body: '#6d5c4b', plume: '#b9aa95', skin: '#a89a8a', leg: '#a08c7a', flush: '#b08a78' }, cloth: '#2f7d4f', blurb: 'Small, brown and very hard to hit.' },
  { id: 'stoffel', name: 'Stoffel', title: 'Dust-bath champion', sex: 'hen', stats: { speed: .68, accel: .72, stamina: .98, strength: .60, agility: .70 },
    colors: { body: '#7c6852', plume: '#cbb99c', skin: '#b39c86', leg: '#a98d74', flush: '#bb8a70' }, cloth: '#e8e2d4', blurb: 'Never stops. Never washes.' },
  { id: 'witveer', name: 'Witveer', title: 'White-feather rarity', sex: 'cock', stats: { speed: .84, accel: .80, stamina: .60, strength: .50, agility: .80 },
    colors: { body: '#d9d2c4', plume: '#fbf8f0', skin: '#c7a898', leg: '#c39a88', flush: '#d98d7a' }, cloth: '#5b2a86', blurb: 'One in ten thousand. Quick but light.' },
];
export const breedById = (id) => ROSTER.find((r) => r.id === id) || ROSTER[0];
