import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";
@Entity("trip_changes")
@Index(["actorId", "clientRequestId"], { unique: true })
@Index(["tripId", "createdAt"])
export class TripChange {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "trip_id", type: "uuid" }) tripId: string;
  @Column({ name: "actor_id", type: "uuid" }) actorId: string;
  @Column({ name: "client_request_id", type: "uuid" }) clientRequestId: string;
  @Column({ type: "varchar", length: 64 }) fingerprint: string;
  @Column({ type: "integer" }) revision: number;
  @Column({ name: "reason_code", type: "varchar", length: 40 })
  reasonCode: string;
  @Column({ type: "varchar", length: 200, nullable: true })
  explanation?: string;
  @Column({ name: "before_values", type: "jsonb" }) beforeValues: Record<
    string,
    unknown
  >;
  @Column({ name: "after_values", type: "jsonb" }) afterValues: Record<
    string,
    unknown
  >;
  @Column({ name: "affected_booking_ids", type: "jsonb" })
  affectedBookingIds: string[];
  @Column({ name: "replacement_trip_id", type: "uuid", nullable: true })
  replacementTripId?: string;
  @Column({ name: "tolerance_minutes", type: "integer", nullable: true })
  toleranceMinutes?: number;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
