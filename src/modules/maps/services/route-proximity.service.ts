import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { RouteLineString as LineString } from '../trip-baseline.types';
import { LatLngInput } from '../dto/lat-lng.input';

@Injectable()
export class RouteProximityService {
  constructor(private readonly db: DataSource) {}
  private validate(line: LineString, limit: number) {
    if (
      !Number.isInteger(limit) ||
      (limit !== 0 && limit < 100) ||
      limit > 5000 ||
      line?.type !== 'LineString' ||
      !Array.isArray(line.coordinates) ||
      line.coordinates.length < 2 ||
      line.coordinates.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 2 ||
          !p.every(Number.isFinite) ||
          Math.abs(p[0]) > 180 ||
          Math.abs(p[1]) > 90,
      ) ||
      line.coordinates.every(
        (p) => p[0] === line.coordinates[0][0] && p[1] === line.coordinates[0][1],
      )
    )
      throw new BadRequestException('Tuyến tham chiếu hoặc giới hạn điểm dừng không hợp lệ.');
  }
  async buildAllowedArea(line: LineString, limitMeters: number): Promise<string> {
    this.validate(line, limitMeters);
    if (limitMeters === 0) return '';
    try {
      // geography tính bằng mét; geometry/độ hoặc line-width pixel không biểu diễn vùng 1 km.
      const [row] = await this.db.query(
        `SELECT ST_AsGeoJSON(ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)::geography,$2)::geometry)::json AS geometry`,
        [JSON.stringify(line), limitMeters],
      );
      if (!row?.geometry || !['Polygon', 'MultiPolygon'].includes(row.geometry.type))
        throw new Error('invalid area');
      return JSON.stringify({ type: 'Feature', properties: {}, geometry: row.geometry });
    } catch {
      throw new ServiceUnavailableException('Không thể tải vùng chọn điểm dừng. Vui lòng thử lại.');
    }
  }
  async validateWaypoints(
    line: LineString,
    points: LatLngInput[],
    limitMeters: number,
  ): Promise<void> {
    this.validate(line, limitMeters);
    if (
      !Array.isArray(points) ||
      points.length > 5 ||
      points.some(
        (p) =>
          !p ||
          !Number.isFinite(p.latitude) ||
          !Number.isFinite(p.longitude) ||
          Math.abs(p.latitude) > 90 ||
          Math.abs(p.longitude) > 180,
      )
    )
      throw new BadRequestException('Vị trí điểm dừng không hợp lệ.');
    if (!points.length || limitMeters === 0) return;
    let rows: { index: number; distance: number; valid: boolean }[];
    try {
      // Kiểm tra cả danh sách trong một query, luôn đo tới tuyến GỐC, không tới chặng đã vòng.
      rows = await this.db.query(
        `WITH route AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326)::geography AS g), pts AS (
        SELECT (ordinality-1)::int AS index, ST_SetSRID(ST_MakePoint((value->>'longitude')::float8,(value->>'latitude')::float8),4326)::geography AS g
        FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY)
        SELECT pts.index, ST_Distance(pts.g,route.g) AS distance, ST_DWithin(pts.g,route.g,$2) AS valid FROM pts CROSS JOIN route ORDER BY pts.index`,
        [JSON.stringify(line), limitMeters, JSON.stringify(points)],
      );
    } catch {
      throw new ServiceUnavailableException(
        'Không thể kiểm tra khoảng cách điểm dừng. Vui lòng thử lại.',
      );
    }
    if (
      rows.length !== points.length ||
      rows.some((r) => !Number.isFinite(Number(r.distance)) || typeof r.valid !== 'boolean')
    )
      throw new ServiceUnavailableException(
        'Không thể kiểm tra khoảng cách điểm dừng. Vui lòng thử lại.',
      );
    const invalid = rows.find((r) => !r.valid);
    if (invalid)
      throw new BadRequestException(
        `Điểm dừng ${Number(invalid.index) + 1} cách tuyến khoảng ${Math.ceil(Number(invalid.distance))} m, vượt giới hạn ${limitMeters} m. Vui lòng chọn lại.`,
      );
  }
}
