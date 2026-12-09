// World layout shared by the terrain worker and the main thread.
// The terrain is a 32 km tile that repeats seamlessly; all sites are placed inside one tile around the origin.
export const HN = 1024;               // heightmap texels per side
export const WORLD = 32768;           // metres per tile
export const TEX = WORLD / HN;        // 32 m per texel
export const DN = 256, DTEX = 4;      // detail map: 256 texels × 4 m
export const SEA = 0;

export const BASE = { name: 'STRATOS AB', x: 0, z: 0, h: 62, len: 3200, width: 45, rect: [700, 2300] };
export const RWY_LEN = BASE.len, RWY_W = BASE.width, H0 = BASE.h;

// Highway (north–south) with a 2.5 km military highway strip, plus a connector road to the airbase.
export const HIGHWAY_X = 5200;
export const ROADS = [
  { name: 'E7 Highway', width: 24, pts: [[HIGHWAY_X, -11000], [HIGHWAY_X, 9000]], strip: [-700, 1900] },
  { name: 'Base road', width: 12, pts: [[800, 1300], [2400, 2700], [HIGHWAY_X - 14, 2700]], baseEnd: true }
];
export const STRIP = { name: 'HIGHWAY STRIP', x: HIGHWAY_X, z0: -700, z1: 1900, width: 24 };
export const wrapD = (a) => a - WORLD * Math.round(a / WORLD);
