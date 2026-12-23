import { dayOf } from './data.js';
const n = (x) => x.toLocaleString('en-GB');

/** rate: days per second while the moment holds. event: which fragment groups to pick out. */
export const moments = (f) => [
  { day: dayOf(1957, 10, 4), when: '4 October 1957', title: 'Sputnik', rate: 1.2, hold: 7, dist: 5.2, group: 'first',
    text: 'The Soviet Union puts the first satellite into orbit. There are two dots, because the rocket that carried it went round as well.' },
  { day: dayOf(1958, 3, 17), when: '17 March 1958', title: 'Vanguard 1', rate: 5, hold: 6.5, dist: 5, group: 'vanguard',
    text: 'A sphere the size of a grapefruit. Its radio fell silent in 1964, and it is still up there: the oldest human-made object in space.' },
  { day: dayOf(2007, 1, 11), when: '11 January 2007', title: 'China destroys Fengyun-1C', rate: 26, hold: 9, dist: 5.3, event: [1, 1], group: 1,
    text: `A missile hits a retired Chinese weather satellite. It breaks into ${n(f.fengyun.total)} catalogued pieces, and ${n(f.fengyun.up)} are still in orbit.` },
  { day: dayOf(2009, 2, 10), when: '10 February 2009', title: 'Iridium 33 meets Cosmos 2251', rate: 26, hold: 9, dist: 5.3, event: [2, 3], group: 2,
    text: `A working American satellite and a dead Russian one collide over Siberia. ${n(f.collision.total)} pieces are catalogued, in two crossing rings.` },
  { day: dayOf(2019, 5, 24), when: '24 May 2019 onward', title: 'Starlink begins', rate: 95, hold: 9, dist: 5.4,
    text: 'SpaceX launches 60 satellites on one rocket, then keeps going. Within a few years most working satellites belong to one company.' },
  { day: dayOf(2021, 11, 15), when: '15 November 2021', title: 'Russia destroys Cosmos 1408', rate: 22, hold: 8, dist: 5.3, event: [4, 4], group: 4,
    text: `${n(f.cosmos1408.total)} catalogued pieces from another missile test. This orbit was low, so the air has cleared all but ${n(f.cosmos1408.up)}.` },
];
