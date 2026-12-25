// Agent roster. Eight original characters, four abilities each (slots 0-2 regular, 3 ultimate).
//
// kind: throw  - equip, left click throws far, right click lobs short
//       place  - equip, shows a ghost at your aim point, click to place
//       target - equip, long range ghost (smokes, curtains), click to deploy
//       aim    - equip, click to fire along your facing
//       instant- happens on key press
// free: charges given every round. cost/max: buyable charges. cd: seconds to recharge one.

const A = (id, name, kind, o) => ({ id, name, kind, cost: 0, max: 1, free: 0, cd: 0, pts: 0, uses: 1, p: {}, ...o });

export const ROLES = {
  vanguard: { name: 'VANGUARD', desc: 'First in. Creates space and takes duels.' },
  veil: { name: 'VEIL', desc: 'Cuts off sight lines so the team can move.' },
  seeker: { name: 'SEEKER', desc: 'Finds enemies and shakes them loose.' },
  anchor: { name: 'ANCHOR', desc: 'Locks down ground and keeps people alive.' },
};

export const AGENTS = [
  {
    id: 'skip', name: 'SKIP', role: 'vanguard', color: 0xffb21a, color2: 0x23405e, skin: 0x8a5a3c, hair: 0x1d1a22,
    tag: 'Rooftop courier', bio: 'Delivered parcels across nine cities without ever using a street.',
    ab: [
      A('springboard', 'Springboard', 'place', { cost: 200, max: 2, desc: 'Drop a bounce pad that launches anyone who steps on it.', p: { range: 6, life: 40, v: 9.6, r: 0.95, hp: 40 } }),
      A('racket', 'Racket', 'throw', { cost: 150, max: 2, desc: 'Toss a noisemaker that fakes gunfire and pings the enemy minimap.', p: { speed: 19, dur: 4.5 } }),
      A('skipdash', 'Skip', 'instant', { free: 1, max: 1, cd: 38, desc: 'Burst in the direction you are moving. Recharges over time.', p: { speed: 27, t: 0.24 } }),
      A('stoneskipper', 'Stone Skipper', 'throw', { pts: 7, uses: 3, desc: 'ULTIMATE. Launch three bouncing discs that explode near enemies.', p: { speed: 30, r: 4.6, dmg: 125 } }),
    ],
  },
  {
    id: 'saffron', name: 'SAFFRON', role: 'vanguard', color: 0xff5a36, color2: 0xf4e6c8, skin: 0xc98a5e, hair: 0x5b1f1a,
    tag: 'Street-food pyro', bio: 'Her stall burned down once. She liked the queue it drew.',
    ab: [
      A('flashpan', 'Flashpan', 'throw', { cost: 250, max: 2, desc: 'Lob a pan that pops and blinds everyone looking at it.', p: { speed: 17, fuse: 0.75, dur: 1.9, r: 32 } }),
      A('greasefire', 'Grease Fire', 'throw', { cost: 250, max: 1, desc: 'Throw a bottle that sets the ground alight.', p: { speed: 19, r: 4.2, dur: 6.5, dps: 46 } }),
      A('sugarrush', 'Sugar Rush', 'instant', { free: 1, max: 1, cd: 40, desc: 'Run faster, reload faster and heal a little for a few seconds.', p: { dur: 6, spd: 1.2, heal: 30 } }),
      A('fullboil', 'Full Boil', 'instant', { pts: 7, desc: 'ULTIMATE. Fire faster, move faster and heal on every kill.', p: { dur: 16, rps: 1.18, heal: 60 } }),
    ],
  },
  {
    id: 'moth', name: 'MOTH', role: 'veil', color: 0xb79cff, color2: 0x3a3350, skin: 0xe3c1a8, hair: 0xd9d4e8,
    tag: 'Lamplighter', bio: 'Keeps the old street lamps lit, and knows how to put them out.',
    ab: [
      A('chrysalis', 'Chrysalis', 'instant', { cost: 300, max: 1, desc: 'Turn almost invisible for a short time. Shooting breaks it.', p: { dur: 6 } }),
      A('silksnare', 'Silk Snare', 'throw', { cost: 200, max: 2, desc: 'Throw silk that slows enemies walking through it.', p: { speed: 19, r: 4.4, dur: 8, slow: 0.5 } }),
      A('dustveil', 'Dust Veil', 'target', { cost: 100, free: 1, max: 3, cd: 0, desc: 'Place a round smoke at long range.', p: { range: 46, r: 3.9, dur: 16 } }),
      A('lightsout', 'Lights Out', 'instant', { pts: 8, desc: 'ULTIMATE. Every enemy can only see a few metres and loses the minimap.', p: { dur: 7.5, see: 9 } }),
    ],
  },
  {
    id: 'rerun', name: 'RERUN', role: 'veil', color: 0x35d6c3, color2: 0xe8e2d0, skin: 0x2b2f3a, hair: 0x2b2f3a,
    tag: 'Pirate broadcaster', bio: 'Nobody has seen the face behind the screen. The ratings are great.',
    ab: [
      A('rewind', 'Rewind', 'instant', { cost: 200, max: 1, desc: 'Press once to drop a bookmark, press again to snap back to it.', p: { life: 45 } }),
      A('snowstorm', 'Snowstorm', 'throw', { cost: 200, max: 2, desc: 'Throw a canister that bursts into smoke on impact.', p: { speed: 21, r: 3.6, dur: 10 } }),
      A('deadchannel', 'Dead Channel', 'target', { free: 1, max: 1, cd: 40, desc: 'Raise a long curtain of TV static that blocks vision.', p: { range: 40, len: 24, h: 4.6, dur: 13 } }),
      A('offair', 'Off the Air', 'instant', { pts: 7, desc: 'ULTIMATE. Pulse that shuts off enemy abilities and scrambles their screens.', p: { r: 22, dur: 7 } }),
    ],
  },
  {
    id: 'coda', name: 'CODA', role: 'seeker', color: 0x3f8cff, color2: 0xf3f1e7, skin: 0x5d3b2a, hair: 0x101522,
    tag: 'Sound engineer', bio: 'Can hear a safety catch click from two blocks away.',
    ab: [
      A('metronome', 'Metronome', 'place', { cost: 200, max: 1, desc: 'Place a ticking sensor that reveals enemies who come near.', p: { range: 6, r: 7.5, hp: 20 } }),
      A('bassdrop', 'Bass Drop', 'throw', { cost: 250, max: 1, desc: 'Throw a speaker that concusses everyone around it.', p: { speed: 18, fuse: 0.7, r: 5.5, dur: 3.2 } }),
      A('sonardart', 'Sonar Dart', 'throw', { free: 1, max: 1, cd: 40, desc: 'Stick a dart that sends two pulses, revealing enemies in sight of it.', p: { speed: 40, r: 26, pulses: 2, gap: 1.5, hp: 1, stick: true, grav: 0.35 } }),
      A('encore', 'Encore', 'instant', { pts: 7, desc: 'ULTIMATE. Three waves sweep the whole map and reveal every enemy.', p: { waves: 3, gap: 2.2, rev: 1.3 } }),
    ],
  },
  {
    id: 'flint', name: 'FLINT', role: 'seeker', color: 0xd9572b, color2: 0x4a4f57, skin: 0xd6a184, hair: 0xb8b2a6,
    tag: 'Retired quarry boss', bio: 'Forty years of controlled blasts. Mostly controlled.',
    ab: [
      A('cinder', 'Cinder Charge', 'throw', { cost: 200, max: 1, desc: 'Toss a charge that erupts three times where it lands.', p: { speed: 18, fuse: 0.7, r: 3.4, dmg: 55, hits: 3, gap: 0.65 } }),
      A('spark', 'Spark', 'throw', { cost: 250, max: 2, desc: 'A quick flash that pops almost at once. Great around corners.', p: { speed: 24, fuse: 0.42, dur: 1.5, r: 28 } }),
      A('ripple', 'Ripple', 'aim', { free: 1, max: 1, cd: 42, desc: 'Send a tremor along the ground, through walls, that concusses enemies.', p: { len: 24, w: 3.2, speed: 34, dur: 2.8 } }),
      A('landslide', 'Landslide', 'aim', { pts: 8, desc: 'ULTIMATE. A huge tremor that knocks up and concusses a whole site.', p: { len: 38, w: 15, speed: 26, dur: 4.2, knock: 6.5 } }),
    ],
  },
  {
    id: 'mason', name: 'MASON', role: 'anchor', color: 0xffd23f, color2: 0x2f4f46, skin: 0xb27a55, hair: 0x3a2418,
    tag: 'Site foreman', bio: 'If it is standing after the round, he probably built it.',
    ab: [
      A('quickset', 'Quickset Trap', 'place', { cost: 200, max: 2, desc: 'Hidden cement mine. Slows and reveals enemies who trigger it.', p: { range: 6, r: 4.2, dur: 6, slow: 0.42, hp: 20, trig: 2.4 } }),
      A('nailsentry', 'Nail Sentry', 'place', { cost: 300, max: 1, desc: 'Auto-turret that watches the way you placed it.', p: { range: 6, hp: 110, see: 24, fov: 100, dmg: 6, rps: 7 } }),
      A('bulwark', 'Bulwark', 'place', { free: 1, max: 1, cd: 0, desc: 'Raise a brick wall. Enemies can break it section by section.', p: { range: 10, life: 45, hp: 420, seg: 3, segW: 1.9, h: 2.7 } }),
      A('keystone', 'Keystone', 'place', { pts: 7, desc: 'ULTIMATE. A beacon that keeps topping up shields for allies nearby.', p: { range: 7, r: 9.5, dur: 16, hp: 260, sh: 75 } }),
    ],
  },
  {
    id: 'thistle', name: 'THISTLE', role: 'anchor', color: 0x6fcf4f, color2: 0x6a3f73, skin: 0xefc9b0, hair: 0xc75b9b,
    tag: 'Field botanist', bio: 'Talks to plants. The plants are on her side.',
    ab: [
      A('seedmine', 'Seed Mine', 'place', { cost: 200, max: 2, desc: 'Hidden mine that bursts when an enemy steps close.', p: { range: 6, r: 3.6, dmg: 80, hp: 20, trig: 2.1 } }),
      A('briar', 'Briar Patch', 'throw', { cost: 250, max: 1, desc: 'Grow thorns that slow and hurt enemies inside.', p: { speed: 19, r: 4.2, dur: 7.5, slow: 0.6, dps: 16 } }),
      A('salve', 'Salve', 'instant', { free: 1, max: 1, cd: 42, desc: 'Heal the ally you are looking at, or yourself if nobody is there.', p: { range: 16, heal: 100, self: 65, dur: 4 } }),
      A('secondbloom', 'Second Bloom', 'instant', { pts: 8, desc: 'ULTIMATE. Bring back a fallen teammate near you.', p: { range: 12, hp: 100 } }),
    ],
  },
];

export const AID = {};
AGENTS.forEach((a, i) => {
  a.idx = i; AID[a.id] = i;
  a.ab.forEach((b, k) => { b.k = k; b.agent = a.id; });
});

export const ABILITY = {};
for (const a of AGENTS) for (const b of a.ab) ABILITY[b.id] = b;
