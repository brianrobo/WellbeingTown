/** On-disk world format, shared by the build scripts and the runtime. */

/** Where a building's height comes from. The first two rest on surveyed/mapped data; published: storeys stated in press reports; register: the public building register; counted: storeys counted on site or on the owner's photos. */
export type HeightSource = 'osm-height' | 'osm-levels' | 'overture' | 'published' | 'register' | 'counted' | 'est-neighbour' | 'est-default';
export type BuildingKind = 'apartment' | 'house' | 'commercial' | 'civic' | 'roof' | 'other';
/** Finer use where the map tells it: school and university by tag or site, plant for depots and factories, annex for small buildings on a housing estate. */
export type BuildingUse = 'school' | 'university' | 'plant' | 'annex';
/** How well a building is checked. guess: nothing about its look is known; partial: real storeys on a surveyed outline, or seen on site photos in part; site: main sides checked on site and approved by the owner. */
export type Check = 'guess' | 'partial' | 'site';

/** How the blocks of one complex are drawn (region file, `complexes`). */
export interface Look {
  /** villa: pitched roofs; terrace: a terrace per home; tower: apartment blocks; plain: colour only, for distant stand-ins. */
  type: 'villa' | 'terrace' | 'tower' | 'plain';
  wall: number; stone: number; accent?: number; dark?: number; side?: number; stoneFloors?: number;
  /** End walls of towers. */
  ends?: 'glazed' | 'stripes' | 'plain'; grid?: boolean; slots?: boolean; pier?: boolean;
  terraces?: boolean; attics?: boolean;
  /** Block number written top to bottom, and how far below the roof edge numbers start. */
  down?: boolean; drop?: number;
}
export interface Building {
  id: string;
  src: 'osm' | 'overture';
  kind: BuildingKind;
  /** Where the kind comes from: a map tag of its own, the mapped site or shop it belongs to, or the ledger. Missing: unknown. */
  ks?: 'tag' | 'site' | 'ledger';
  use?: BuildingUse;
  name?: string;
  /** Name of the housing estate, school or campus it stands on. */
  site?: string;
  check?: Check;
  /** From the ledger regions/<id>.buildings.json: last change, what it rests on, what is still missing. */
  note?: { updated: string; evidence?: string[]; needs?: string[] };
  /** Flat [x,z,...] rings in world metres, not closed; ring 0 is the outline, the rest are holes. */
  rings: number[][];
  h: number; minH: number; levels: number; hs: HeightSource;
  /** Lowest and mean ground height under the outline. */
  gMin: number; gMean: number;
  /** Outline replaced by building:part volumes: collides, but is not drawn. */
  hidden?: boolean;
  /** What that design rests on: photo = seen on site photos (arrangement still estimated), guess = nothing. */
  basis?: 'photo' | 'guess';
  /** Design of the complex this block belongs to. */
  look?: Look;
  /** Shops at street level: outward direction, a point on the street, its height and slope, and mapped shops. */
  street?: { nx: number; nz: number; x: number; z: number; y: number; slope: number; shops: [string, number, number][] };
  /** Walls come from photos taken on site: name of the ready-made model, drawn instead of the outline. */
  photo?: string;
  /** building:part volume: drawn, does not collide. */
  part?: boolean;
}
export interface Road {
  cls: string; name?: string; w: number; wEst: boolean; lanes: number; oneway: boolean;
  pts: number[]; bridge?: boolean;
  /** Stretches inside junctions without lane lines: [from, to, ...] metres along pts. */
  gaps?: number[];
}
/** Whole-region vector map, loaded when the full map is opened. */
export interface MapData { roads: { cls: string; name?: string; w: number; pts: number[] }[]; areas: Area[]; buildings: number[][]; labels: [string, number, number, boolean][]; numbers: [string, number, number][] }
export interface Area { cls: string; rings: number[][] }
/** Bridge deck piece: [x,y,z,...] centre line. */
export interface Deck { w: number; cls: string; pts: number[]; lanes?: number; oneway?: boolean }
export interface ChunkData {
  cx: number; cz: number;
  /** (n+1)^2 heights in centimetres, row-major, north row first. */
  heights: number[];
  buildings: Building[]; roads: Road[]; areas: Area[]; decks: Deck[];
  /** Flat [x,z] pairs in decimetres relative to the chunk's north-west corner. */
  treesForest: number[]; treesPlanted: number[]; lamps: number[]; crossings: number[];
  /** Direction of each lamp arm in degrees, and lamps (own and neighbouring) that light this chunk. */
  lampDirs: number[]; glow: number[];
  /** 1 for lamps beside a path away from traffic: drawn shorter (heights are not mapped). */
  lampLow?: number[];
  /** Ready-made ground models from site photos, and the level surfaces they add: [x0, z0, x1, z1, height at x0, height at x1]. */
  models?: string[]; floors?: number[][];
  walks?: Walk[]; yards?: Yard[]; props?: Prop[];
  /** Low bushes and leafless trees, same coordinates as the other trees. */
  shrubs?: number[]; treesBare?: number[]; treesPine?: number[];
  /** Parked cars, all invented: x, z in decimetres as above, heading in degrees, colour number. */
  cars?: number[];
  /** Mapped bus stops, signals, utility poles and benches, moved to the edge of the street: kind (THINGS in street-things.ts), x, z in decimetres, direction of the street in degrees. */
  things?: number[];
}
/** Raised pavement beside a street: centre line, width, side of the street it lies on (1 right, -1 left of the line), hedge towards the road. */
export interface Walk { pts: number[]; w: number; side: 1 | -1; hedge?: boolean }
/** Paved ground in a named pattern, one repeat every `size` metres from (x, z). */
export interface Yard { tile: string; ring: number[]; x: number; z: number; size: number }
/** Hand-placed object seen in site photos. a: heading in degrees; y: height above ground (or the absolute level `at`). */
export interface Prop { t: 'box' | 'planter' | 'pot' | 'arch' | 'stairs'; x: number; z: number; a?: number; w: number; d: number; h: number; y?: number; at?: number; c?: string; text?: string }
export interface Place { name: string; type: string; x: number; z: number }
export interface Manifest {
  id: string; name: string; center: { lat: number; lon: number };
  utcOffset: number;
  halfExtent: number; playRadius: number; chunkSize: number; terrainCell: number;
  far: { half: number; cell: number; heights: number[] };
  base: { cell: number; heights: number[] };
  spawn: { x: number; z: number; yaw: number };
  /** Land cover per 25 m cell: 0 open, 1 built-up, 2 park, 3 wood. */
  cover: string;
  /** Numbered buildings for search: [label, x, z]. */
  numbered: [string, number, number][];
  chunks: string[]; places: Place[];
  /** Always-loaded low detail volumes, per chunk key: [groundY, height, kindIndex, x,z,x,z,...]. */
  skyline: Record<string, number[][]>;
  /** Wall colours of the complexes; kindIndex in skyline is kind + 10 * (index here + 1). */
  tones?: number[];
  /** What the colours and shapes of each complex rest on. */
  looks?: { name: string; basis: 'photo' | 'guess' }[];
  /** Names of ground textures, photo/pave-<name>.webp. */
  paving?: string[];
  sources: { osm: string; dem: string; overture: string | null };
  stats: Record<string, number>;
}
