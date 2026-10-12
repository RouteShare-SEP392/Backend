import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Trip } from "./trip.entity";
/**
 * Metadata di chuyển giữa hai mốc liên tiếp để tái sử dụng geometry và ETA.
 * durationSeconds chỉ gồm di chuyển; giờ nghỉ nằm trong trip_stops.
 * Không thay thế trip_legs/booking_segments của nghiệp vụ giá và giữ ghế.
 */
@Entity("trip_route_legs")
@Index(["tripId", "sequenceOrder"], { unique: true })
export class TripRouteLeg {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "trip_id", type: "uuid" }) tripId: string;
  @ManyToOne(() => Trip, { onDelete: "CASCADE" })
  @JoinColumn({ name: "trip_id" })
  trip: Trip;
  @Column({ name: "sequence_order", type: "int" }) sequenceOrder: number;
  @Column({ name: "distance_meters", type: "int" }) distanceMeters: number;
  @Column({ name: "duration_seconds", type: "int" }) durationSeconds: number;
  @Column({ type: "geometry", spatialFeatureType: "LineString", srid: 4326 })
  geometry: { type: "LineString"; coordinates: number[][] };
}
