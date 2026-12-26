/**
 * Local tangent-plane projection on the WGS84 ellipsoid.
 * World axes follow three.js: +x = east, +z = south, y = up (metres).
 * Error stays at centimetre level within a few km of the origin.
 */
export interface Projection {
  toLocal(lat: number, lon: number): { x: number; z: number };
  toLatLon(x: number, z: number): { lat: number; lon: number };
}

export function makeProjection(lat0: number, lon0: number): Projection {
  const a = 6378137, e2 = 0.00669437999014, rad = Math.PI / 180;
  const s = Math.sin(lat0 * rad), w = 1 - e2 * s * s;
  const mPerLat = ((a * (1 - e2)) / Math.pow(w, 1.5)) * rad;
  const mPerLon = (a / Math.sqrt(w)) * Math.cos(lat0 * rad) * rad;
  return {
    toLocal: (lat, lon) => ({ x: (lon - lon0) * mPerLon, z: -(lat - lat0) * mPerLat }),
    toLatLon: (x, z) => ({ lat: lat0 - z / mPerLat, lon: lon0 + x / mPerLon }),
  };
}
