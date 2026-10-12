import { BadRequestException } from "@nestjs/common";
export interface PolylinePoint {
  latitude: number;
  longitude: number;
}
export function decodePolyline(encoded: string): PolylinePoint[] {
  let i = 0,
    lat = 0,
    lng = 0;
  const points: PolylinePoint[] = [];
  const read = () => {
    let value = 0,
      shift = 0,
      byte = 0;
    do {
      if (i >= encoded.length || shift > 30)
        throw new BadRequestException("Dữ liệu tuyến đường không hợp lệ.");
      byte = encoded.charCodeAt(i++) - 63;
      if (byte < 0 || byte > 63)
        throw new BadRequestException("Dữ liệu tuyến đường không hợp lệ.");
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < encoded.length) {
    lat += read();
    lng += read();
    const p = { latitude: lat / 1e5, longitude: lng / 1e5 };
    if (Math.abs(p.latitude) > 90 || Math.abs(p.longitude) > 180)
      throw new BadRequestException("Dữ liệu tuyến đường không hợp lệ.");
    points.push(p);
  }
  return points;
}
export function encodePolyline(points: readonly PolylinePoint[]): string {
  let lat = 0,
    lng = 0,
    result = "";
  const emit = (delta: number) => {
    let v = delta < 0 ? ~(delta << 1) : delta << 1;
    while (v >= 32) {
      result += String.fromCharCode((32 | (v & 31)) + 63);
      v >>= 5;
    }
    result += String.fromCharCode(v + 63);
  };
  for (const p of points) {
    const nextLat = Math.round(p.latitude * 1e5),
      nextLng = Math.round(p.longitude * 1e5);
    emit(nextLat - lat);
    emit(nextLng - lng);
    lat = nextLat;
    lng = nextLng;
  }
  return result;
}
