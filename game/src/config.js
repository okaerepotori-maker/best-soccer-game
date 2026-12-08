// Pitchcraft: Floodlight Cup — shared constants, dimensions, teams, and tuning.

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

export const PITCH = {
  x: 110,
  y: 92,
  width: 1060,
  height: 556,
  cx: 640,
  cy: 370,
  left: 110,
  right: 1170,
  top: 92,
  bottom: 648,
};

export const GOAL = {
  width: 42,
  height: 156,
  top: 292,
  bottom: 448,
  crossZ: 34,
};

export const TEAMS = [
  {
    id: 0,
    name: 'SOLARIS FC',
    abbr: 'SOL',
    jersey: '#f59e0b',
    accent: '#dc2626',
    jerseyAlt: '#fef3c7',
    shorts: '#1e293b',
    gkJersey: '#10b981',
    attackDir: 1,
  },
  {
    id: 1,
    name: 'VESPERA UTD',
    abbr: 'VES',
    jersey: '#38bdf8',
    accent: '#1d4ed8',
    jerseyAlt: '#e0f2fe',
    shorts: '#0f172a',
    gkJersey: '#f43f5e',
    attackDir: -1,
  },
];

export const TACTICAL_STANCES = {
  balanced: {
    id: 'balanced',
    label: 'BALANCED',
    key: '1',
    pressMult: 1.0,
    lineShift: 0,
    runAggression: 1.0,
  },
  press: {
    id: 'press',
    label: 'HIGH PRESS',
    key: '2',
    pressMult: 1.32,
    lineShift: 62,
    runAggression: 1.18,
  },
  counter: {
    id: 'counter',
    label: 'COUNTER',
    key: '3',
    pressMult: 0.78,
    lineShift: -58,
    runAggression: 1.35,
  },
};

export const MATCH_DURATION = 120;
export const DEFAULT_SEED = 20261208;

export const ROLES = ['GK', 'DEF', 'MID', 'WING', 'FWD'];

// Home IDs 0..4, Away IDs 5..9. Home coordinates are open-play tactical anchors.
export const TEAM_ROSTERS = [
  [
    { role: 'GK', num: 1, name: 'VALE', homeX: 146, homeY: 370 },
    { role: 'DEF', num: 4, name: 'BRIGGS', homeX: 332, homeY: 370 },
    { role: 'MID', num: 8, name: 'NAVARRO', homeX: 555, homeY: 448 },
    { role: 'WING', num: 11, name: 'SOLANO', homeX: 645, homeY: 205 },
    { role: 'FWD', num: 9, name: 'DANTE', homeX: 785, homeY: 370 },
  ],
  [
    { role: 'GK', num: 1, name: 'KNOX', homeX: 1134, homeY: 370 },
    { role: 'DEF', num: 5, name: 'VOGEL', homeX: 948, homeY: 370 },
    { role: 'MID', num: 6, name: 'SATO', homeX: 725, homeY: 292 },
    { role: 'WING', num: 7, name: 'MORETTI', homeX: 635, homeY: 535 },
    { role: 'FWD', num: 10, name: 'ORLOV', homeX: 495, homeY: 370 },
  ],
];

export const ROLE_STATS = {
  GK: { baseSpeed: 204, sprintSpeed: 256, accel: 1160 },
  DEF: { baseSpeed: 214, sprintSpeed: 288, accel: 1120 },
  MID: { baseSpeed: 222, sprintSpeed: 298, accel: 1200 },
  WING: { baseSpeed: 234, sprintSpeed: 318, accel: 1260 },
  FWD: { baseSpeed: 228, sprintSpeed: 310, accel: 1240 },
};

export const PHYSICS = {
  playerRadius: 14.5,
  ballRadius: 7.5,
  postRadius: 6,
  crossbarRadius: 5.5,
  dribbleDist: 15.5,
  dribbleSpeedScale: 0.93,
  pickupRadius: 18.5,
  gkPickupRadius: 21.5,
  tackleRadius: 24.5,
  lungeRadius: 31.5,
  gravity: 880,
  groundFriction: 1.55,
  airDrag: 0.36,
  bounceRestitution: 0.56,
  wallRestitution: 0.74,
  postRestitution: 0.78,
  spinDecay: 0.75,
  magnusFactor: 0.28,
  staminaDrain: 0.25,
  staminaRecoverMove: 0.21,
  staminaRecoverIdle: 0.34,
  staminaExhaustThreshold: 0.18,
  shotChargeDuration: 0.65,
  maxTrailLength: 14,
  trailSpeedThreshold: 340,
  apronMargin: 16,
  goalLineTriggerDepth: 8,
};

export const TIMERS = {
  kickoffCountdown: 0.8,
  goalCelebration: 2.4,
  passCooldown: 0.28,
  shotCooldown: 0.35,
  disarmCooldown: 0.58,
  saveCooldown: 0.42,
  lungeDuration: 0.22,
  tackleCooldown: 0.46,
};
