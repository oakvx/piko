/* Where everything stands on the desk, and where the camera goes to look at it.
   1 unit = 10 cm on the toy, y = 0 is the desk top. `side` is where the text sits. */
export const PROPS = {
  laptop: { at: [2.35, 0, -1.55], ry: -0.2, scale: 5 },
  notepads: { at: [-2.45, 0, 1.55], ry: 0.32, scale: 4 },
  plant: { at: [3.95, 0, -3.5], ry: 0.3, scale: 6.4 },
  sign: { at: [-0.05, 0, -2.5], ry: 0.42, scale: 2.1 },
  mousetrap: { at: [2, 0, 1.05], ry: -0.55, scale: 9 },
  projector: { at: [4.6, 0, -1.2], ry: 0.62, scale: 5.2 },
  books: { at: [5.15, 0, -2.9], ry: 0.04, scale: 4.6 },
  tv: { at: [8.5, 0, -1.75], ry: -0.36, scale: 3.6 },
  gamepad: { at: [8.35, 0, 0.95], ry: 0.5, scale: 5.4 },
  megaphone: { at: [-5.55, 0.67, 0.6], ry: 2.38, scale: 3.6 },
  spoon: { at: [0.75, 0.1, 1.95], ry: 1.95, scale: 7.5 },
  duck: { at: [-8.9, 0, -1.4], ry: 0.9, scale: 2.6 },
};

export const STATIONS = [
  {
    id: 'hero',
    side: 'left',
    focus: 3,
    piko: { at: [-1, 0, 0.2], yaw: -0.05 },
    look: [-0.8, 1.2, 7],
    lamp: { base: [-2.55, 0, -1.75], aim: [-0.92, 0.1, 0.35] },
    cam: { at: [-0.65, 1.55, 7.1], to: [-1.0, 1.12, 0], fov: 28 },
  },
  {
    id: 'how',
    side: 'left',
    focus: 9,
    piko: { at: [0.42, 0, 0.35], yaw: 0.22 },
    look: [1.6, 1.2, 7],
    lamp: { base: [-0.95, 0, -2.3], aim: [0.85, 0.2, 0.2] },
    cam: { at: [1.0, 1.95, 8.2], to: [1.42, 1.18, -0.6], fov: 28 },
  },
  {
    id: 'limits',
    side: 'right',
    focus: 8,
    piko: { at: [0.62, 0, 0.75], yaw: -0.24 },
    look: [-1.5, 1.2, 6],
    lamp: { base: [-0.95, 0, -1.9], aim: [0.95, 0.3, 0.45] },
    cam: { at: [-0.95, 1.75, 7.5], to: [1.35, 1.14, -0.35], fov: 28 },
  },
  {
    id: 'what',
    side: 'left',
    focus: 9,
    piko: { at: [6.1, 0, 0.75], yaw: -0.05 },
    look: [6.6, 1.2, 7],
    lamp: { base: [7.3, 0, -3.2], aim: [6.2, 0.3, 0.15] },
    cam: { at: [6.2, 2.6, 10.2], to: [6.55, 1.05, -0.9], fov: 28 },
  },
  {
    id: 'says',
    side: 'right',
    focus: 4,
    piko: { at: [-6.35, 0, -0.15], yaw: 0.3 },
    look: [-5.2, 1.2, 7],
    lamp: { base: [-7.9, 0, -2.1], aim: [-6.0, 0.25, 0.25] },
    cam: { at: [-5.35, 1.6, 7.9], to: [-5.85, 1.08, 0], fov: 28 },
  },
  {
    id: 'home',
    side: 'left',
    focus: 14,
    piko: { at: [-1.2, 0, 1.2], yaw: 0.1 },
    look: [2, 3, -9],
    lamp: { base: [-3.4, 0, -1.2], aim: [-1.1, 0.1, 1.1] },
    cam: { at: [-0.4, 3.7, 17.2], to: [0.2, 1.55, -1.4], fov: 30 },
  },
  {
    id: 'get',
    side: 'left',
    focus: 3,
    piko: { at: [-0.9, 0, 0.95], yaw: 0 },
    look: [-0.8, 1.1, 7],
    lamp: { base: [-3.1, 0, -0.9], aim: [-0.75, 0.1, 1.1] },
    cam: { at: [-0.35, 1.5, 7.3], to: [-0.6, 1.05, 0.9], fov: 28 },
  },
];

export const INDEX = Object.fromEntries(STATIONS.map((s, i) => [s.id, i]));
