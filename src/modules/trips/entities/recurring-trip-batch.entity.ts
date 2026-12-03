import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";
export interface RecurringDateOutcome {
  localDate: string;
  departureTime: Date;
  state: string;
  reason?: string;
  reasonCode?: string;
  tripId?: string;
}
@Entity("recurring_trip_batches")
@Index(["ownerId", "clientRequestId"], { unique: true })
export class RecurringTripBatch {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "owner_id", type: "uuid" }) ownerId: string;
  @Column({ name: "template_id", type: "uuid" }) templateId: string;
  @Column({ name: "template_version", type: "integer" })
  templateVersion: number;
  @Column({ name: "client_request_id", type: "uuid" }) clientRequestId: string;
  @Column({ type: "varchar", length: 64 }) fingerprint: string;
  @Column({ name: "window_start", type: "date" }) windowStart: string;
  @Column({ type: "varchar", length: 16 }) state: "PUBLISHED" | "BLOCKED";
  @Column({ type: "jsonb" }) outcomes: RecurringDateOutcome[];
  @Column({ name: "trip_ids", type: "jsonb" }) tripIds: string[];
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
