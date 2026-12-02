const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres. */
export function haversineMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** km/h between two timestamped points (null if the time delta is ≤ 0). */
export function speedKmh(
  a: { latitude: number; longitude: number; recordedAt: Date },
  b: { latitude: number; longitude: number; recordedAt: Date },
): number | null {
  const seconds = (b.recordedAt.getTime() - a.recordedAt.getTime()) / 1000;
  if (seconds <= 0) return null;
  return (haversineMeters(a, b) / seconds) * 3.6;
}
