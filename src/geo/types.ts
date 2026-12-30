/** On-disk world format, shared by the build scripts and the runtime. */

/** Where a building's height comes from. Only the first two rest on surveyed/mapped data. */
export type HeightSource = 'osm-height' | 'osm-levels' | 'overture' | 'est-neighbour' | 'est-default';
export type BuildingKind = 'apartment' | 'house' | 'commercial' | 'civic' | 'roof' | 'other';

export interface Look { wall: number; stone: number; terraces?: boolean; attics?: boolean }
export interface Building {
  id: string;
  src: 'osm' | 'overture';
  kind: BuildingKind;
  name?: string;
  /** Flat [x,z,...] rings in world metres, not closed; ring 0 is the outline, the rest are holes. */
  rings: number[][];
  h: number; minH: number; levels: number; hs: HeightSource;
  /** Lowest and mean ground height under the outline. */
  gMin: number; gMean: number;
  /** Outline replaced by building:part volumes: collides, but is not drawn. */
  hidden?: boolean;
  /** Low-rise terraced housing with estimated colours (region file, `complexes`). */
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
export interface Deck { w: number; cls: string; pts: number[] }
export interface ChunkData {
  cx: number; cz: number;
  /** (n+1)^2 heights in centimetres, row-major, north row first. */
  heights: number[];
  buildings: Building[]; roads: Road[]; areas: Area[]; decks: Deck[];
  /** Flat [x,z] pairs in decimetres relative to the chunk's north-west corner. */
  treesForest: number[]; treesPlanted: number[]; lamps: number[]; crossings: number[];
  /** Direction of each lamp arm in degrees, and lamps (own and neighbouring) that light this chunk. */
  lampDirs: number[]; glow: number[];
  /** Ready-made ground models from site photos, and the level surfaces they add: [x0, z0, x1, z1, height at x0, height at x1]. */
  models?: string[]; floors?: number[][];
}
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
  sources: { osm: string; dem: string; overture: string | null };
  stats: Record<string, number>;
}
