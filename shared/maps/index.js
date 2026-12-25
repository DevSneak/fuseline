import { build as limonera } from './limonera.js';

const BUILD = { limonera };

export const MAP_LIST = [
  { id: 'limonera', name: 'LIMONERA', size: '1v1 up to 5v5', blurb: 'Sunny harbour town. A wide plaza in the middle, a site on either side.' },
];

const cache = {};
/** Build a map once and reuse it. */
export function buildMap(id) { return cache[id] || (cache[id] = BUILD[id]()); }
