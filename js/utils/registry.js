// Lookup tables: ICAO 24-bit address blocks → country, AIS MMSI MID → flag, AIS codes → text.

// [start, end, country] — the most common allocation blocks (ICAO Annex 10, Vol III).
const ICAO_BLOCKS = [
  [0x008000, 0x00ffff, 'South Africa'], [0x010000, 0x017fff, 'Egypt'], [0x06a000, 0x06a3ff, 'Qatar'],
  [0x0d0000, 0x0d7fff, 'Mexico'], [0x100000, 0x1fffff, 'Russia'], [0x300000, 0x33ffff, 'Italy'],
  [0x340000, 0x37ffff, 'Spain'], [0x380000, 0x3bffff, 'France'], [0x3c0000, 0x3fffff, 'Germany'],
  [0x400000, 0x43ffff, 'United Kingdom'], [0x440000, 0x447fff, 'Austria'], [0x448000, 0x44ffff, 'Belgium'],
  [0x458000, 0x45ffff, 'Denmark'], [0x460000, 0x467fff, 'Finland'], [0x468000, 0x46ffff, 'Greece'],
  [0x470000, 0x477fff, 'Hungary'], [0x478000, 0x47ffff, 'Norway'], [0x480000, 0x487fff, 'Netherlands'],
  [0x488000, 0x48ffff, 'Poland'], [0x490000, 0x497fff, 'Portugal'], [0x498000, 0x49ffff, 'Czechia'],
  [0x4a8000, 0x4affff, 'Sweden'], [0x4b0000, 0x4b7fff, 'Switzerland'], [0x4b8000, 0x4bffff, 'Türkiye'],
  [0x4ca000, 0x4cafff, 'Ireland'], [0x511000, 0x5113ff, 'Estonia'], [0x710000, 0x717fff, 'Saudi Arabia'],
  [0x718000, 0x71ffff, 'South Korea'], [0x738000, 0x73ffff, 'Israel'], [0x750000, 0x757fff, 'Malaysia'],
  [0x768000, 0x76ffff, 'Singapore'], [0x770000, 0x777fff, 'Sri Lanka'], [0x780000, 0x7bffff, 'China'],
  [0x7c0000, 0x7fffff, 'Australia'], [0x800000, 0x83ffff, 'India'], [0x840000, 0x87ffff, 'Japan'],
  [0x880000, 0x887fff, 'Thailand'], [0x896000, 0x896fff, 'United Arab Emirates'], [0x899000, 0x8993ff, 'Taiwan'],
  [0x8a0000, 0x8a7fff, 'Indonesia'], [0xa00000, 0xafffff, 'United States'], [0xc00000, 0xc3ffff, 'Canada'],
  [0xc80000, 0xc87fff, 'New Zealand'], [0xe00000, 0xe3ffff, 'Argentina'], [0xe40000, 0xe7ffff, 'Brazil'],
];

export function countryFromHex(hex) {
  const v = parseInt(String(hex).replace(/^~/, ''), 16);
  if (!Number.isFinite(v)) return null;
  for (const [a, b, name] of ICAO_BLOCKS) if (v >= a && v <= b) return name;
  return null;
}

const MID = {
  209: 'Cyprus', 210: 'Cyprus', 211: 'Germany', 212: 'Cyprus', 215: 'Malta', 218: 'Germany', 219: 'Denmark', 220: 'Denmark',
  224: 'Spain', 225: 'Spain', 226: 'France', 227: 'France', 228: 'France', 229: 'Malta', 230: 'Finland', 231: 'Faroe Is.',
  232: 'United Kingdom', 233: 'United Kingdom', 234: 'United Kingdom', 235: 'United Kingdom', 236: 'Gibraltar', 237: 'Greece',
  238: 'Croatia', 239: 'Greece', 240: 'Greece', 241: 'Greece', 244: 'Netherlands', 245: 'Netherlands', 246: 'Netherlands',
  247: 'Italy', 248: 'Malta', 249: 'Malta', 255: 'Madeira', 256: 'Malta', 257: 'Norway', 258: 'Norway', 259: 'Norway',
  261: 'Poland', 265: 'Sweden', 266: 'Sweden', 271: 'Türkiye', 273: 'Russia', 275: 'Latvia', 276: 'Estonia', 277: 'Lithuania',
  304: 'Antigua & Barbuda', 305: 'Antigua & Barbuda', 308: 'Bahamas', 309: 'Bahamas', 311: 'Bahamas', 316: 'Canada',
  338: 'United States', 351: 'Panama', 352: 'Panama', 353: 'Panama', 354: 'Panama', 355: 'Panama', 356: 'Panama',
  357: 'Panama', 366: 'United States', 367: 'United States', 368: 'United States', 369: 'United States', 370: 'Panama',
  371: 'Panama', 372: 'Panama', 373: 'Panama', 374: 'Panama', 412: 'China', 413: 'China', 414: 'China', 417: 'Sri Lanka',
  419: 'India', 431: 'Japan', 432: 'Japan', 440: 'South Korea', 441: 'South Korea', 470: 'United Arab Emirates', 477: 'Hong Kong',
  503: 'Australia', 525: 'Indonesia', 533: 'Malaysia', 538: 'Marshall Is.', 563: 'Singapore', 564: 'Singapore',
  565: 'Singapore', 566: 'Singapore', 636: 'Liberia', 637: 'Liberia',
};

export const flagFromMmsi = (mmsi) => MID[Math.floor(Number(mmsi) / 1e6)] || null;
export const SIM_MIDS = [219, 230, 244, 257, 311, 351, 353, 355, 371, 372, 413, 414, 417, 419, 431, 440, 477, 503, 525, 533, 538, 563, 565, 636, 229, 248, 256, 215, 232, 211];

export const NAV_STATUS = {
  0: 'Under way using engine', 1: 'At anchor', 2: 'Not under command', 3: 'Restricted manoeuvrability',
  4: 'Constrained by draught', 5: 'Moored', 6: 'Aground', 7: 'Engaged in fishing', 8: 'Under way sailing',
  11: 'Towing astern', 12: 'Pushing ahead', 14: 'AIS-SART active', 15: 'Not defined',
};

// AIS ship type code → [category used for the marker, human label]
export function shipCategory(code) {
  const c = Number(code);
  if (c === 30) return ['fishing', 'Fishing'];
  if (c === 31 || c === 32 || c === 52) return ['tug', 'Tug / Towing'];
  if (c === 36) return ['sailing', 'Sailing'];
  if (c === 37) return ['pleasure', 'Pleasure Craft'];
  if (c >= 40 && c < 50) return ['passenger', 'High-speed Craft'];
  if (c >= 50 && c < 60) return ['tug', ['Pilot', 'SAR', 'Tug', 'Port Tender', 'Anti-pollution', 'Law Enforcement', 'Local', 'Local', 'Medical', 'Special'][c - 50] || 'Special Craft'];
  if (c >= 60 && c < 70) return ['passenger', 'Passenger'];
  if (c >= 70 && c < 80) return ['cargo', 'Cargo'];
  if (c >= 80 && c < 90) return ['tanker', 'Tanker'];
  return ['other', c ? `Type ${c}` : 'Unknown'];
}
