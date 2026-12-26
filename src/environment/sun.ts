/** Solar position (declination + equation of time); good to about half a degree. */
export function sunPosition(lat: number, lon: number, utcOffset: number, dayOfYear: number, hour: number) {
  const rad = Math.PI / 180, B = (2 * Math.PI * (dayOfYear - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = hour + (lon - utcOffset * 15) / 15 + eot / 60;
  const dec = 23.45 * rad * Math.sin(B), ha = (solar - 12) * 15 * rad, la = lat * rad;
  const x = -Math.cos(dec) * Math.sin(ha), y = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
  const north = Math.cos(la) * Math.sin(dec) - Math.sin(la) * Math.cos(dec) * Math.cos(ha);
  // World axes: +x east, +y up, -z north.
  return { x, y, z: -north, elevation: Math.asin(Math.max(-1, Math.min(1, y))) / rad };
}
