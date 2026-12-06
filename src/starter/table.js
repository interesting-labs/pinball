// The starter table: the smallest complete table, as plain data.
// Copy this folder to start your own; docs/MAKE_YOUR_OWN_TABLE.md explains every field.
//
// Units: 1 unit = 1 decimetre (10 cm). x to the right, y up the table, 0 is the bottom edge.
// The flippers sit where TUNE in src/sim.js puts them (pivots at x = -1.0 / 1.0, y = 1.4).

const m = (p) => [-p[0], p[1]]; // mirror a point to the other side
const mirror = (path) => path.map(m);

function arcPoints(cx, cy, r, a0, a1, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

// The outline. The plunger lane is the strip between `right` and `laneRight`.
const O = {
  left: -2.6,
  right: 2.6, // the wall between the playfield and the plunger lane
  laneRight: 3.1, // the outer wall of the plunger lane
  laneFloorY: 0.5, // the ball waits on the plunger here
  sepTopY: 9.9, // where the lane wall ends and the ball runs out into the top arch
  arcCx: 0.25,
  arcCy: 9.6,
  arcR: 2.85, // the top arch
  top: 12.45,
};
// the one-way gate at the top of the lane: closed while no ball is in the lane, so nothing falls back in
const gateTopY = O.arcCy + Math.sqrt(O.arcR ** 2 - (O.right - O.arcCx) ** 2);

// Left-side shapes; the right side is the mirror image.
const DIVIDER_L = [[-2.12, 3.3], [-2.12, 2.15], [-1.0, 1.4]]; // between the outlane and the inlane, down to the flipper
const SLING_L = { a: [-1.68, 3.75], b: [-1.68, 2.45], c: [-1.05, 2.02] }; // a-c is the kicking face
const BULGE_L = [[-2.6, 5.1], [-2.24, 4.3], [-2.22, 3.9]]; // narrows the outlane

// three drop targets on a slanted bank, with a wall behind them
const BANK = { from: [-1.55, 6.25], to: [-0.45, 6.0], letters: 'ABC' };
// three top lanes, separated by short posts
const LANE_X = [-0.95, -0.25, 0.45, 1.15];

export const STARTER_TABLE = {
  name: 'STARTER TABLE',
  ...O,
  // tune: { bumperKick: 12 }, // any value of TUNE (src/sim.js) can be changed for this table only

  // Every wall is a polyline: [[x, y], [x, y], ...]. The ball bounces off each segment.
  walls: [
    [[O.left, O.arcCy], [O.left, 0.4]],
    BULGE_L,
    mirror(BULGE_L),
    [[O.right, O.sepTopY], [O.right, O.laneFloorY]],
    [[O.right, O.laneFloorY], [O.laneRight, O.laneFloorY], [O.laneRight, O.arcCy]],
    arcPoints(O.arcCx, O.arcCy, O.arcR, 0, Math.PI, 32),
    DIVIDER_L,
    mirror(DIVIDER_L),
    [SLING_L.a, SLING_L.b, SLING_L.c],
    mirror([SLING_L.a, SLING_L.b, SLING_L.c]),
    [BANK.from, BANK.to], // backboard of the drop bank
    ...LANE_X.map((x) => [[x, 10.3], [x, 10.95]]),
  ],
  gate: [[O.right, O.sepTopY], [O.right, gateTopY]],

  // Slingshots: the face from a to c kicks the ball along n (a unit vector pointing out of the face).
  slings: [
    { side: 'left', a: SLING_L.a, c: SLING_L.c, n: [0.94, 0.342] },
    { side: 'right', a: m(SLING_L.a), c: m(SLING_L.c), n: [-0.94, 0.342] },
  ],
  // Pop bumpers: radius and kick come from TUNE (bumperRadius, bumperKick).
  bumpers: [
    { id: 0, x: -0.75, y: 8.9 },
    { id: 1, x: 0.95, y: 8.9 },
    { id: 2, x: 0.12, y: 7.95 },
  ],
  // Drop targets fall when hit (event 'drop') until the rules call sim.resetDrops().
  drops: [...BANK.letters].map((letter, i) => {
    const t = (i + 0.5) / BANK.letters.length;
    return {
      id: i,
      letter,
      x: BANK.from[0] + (BANK.to[0] - BANK.from[0]) * t,
      y: BANK.from[1] + (BANK.to[1] - BANK.from[1]) * t,
      angle: Math.atan2(BANK.to[1] - BANK.from[1], BANK.to[0] - BANK.from[0]),
      hw: 0.12, // half width
      hh: 0.05, // half depth
    };
  }),
  // Stand-up targets stay up. nx is the way the face looks (1 = right, -1 = left).
  standups: [
    { id: 0, bank: 'right', letter: 'L', x: 2.5, y: 6.0, nx: -1, hw: 0.04, hh: 0.1 },
    { id: 1, bank: 'right', letter: 'R', x: 2.5, y: 5.7, nx: -1, hw: 0.04, hh: 0.1 },
  ],
  // Rollover sensors: the ball passes over them (events 'lane', 'inlane', 'outlane').
  topLanes: [0, 1, 2].map((i) => ({ id: i, x: (LANE_X[i] + LANE_X[i + 1]) / 2, y: 10.6 })),
  inlanes: [{ side: 'left', x: -1.9, y: 2.75 }, { side: 'right', x: 1.9, y: 2.75 }],
  outlanes: [{ side: 'left', x: -2.36, y: 2.6 }, { side: 'right', x: 2.36, y: 2.6 }],

  // Parts this table leaves out (see SHIP IT!'s TABLE in src/sim.js for each of them):
  // posts, spinners, orbits, ramps, scoop, hammock, magnet, userTarget, centerPost, upperFlipper.
};
