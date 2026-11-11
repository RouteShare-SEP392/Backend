import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";
import type { PreparedTrip } from "../services/publication/trip-publication.service";
import type { RecurringTemplateView } from "../dto/recurring-trips.dto";

export interface RecurringTemplateSnapshot extends RecurringTemplateView {
  prepared: PreparedTrip;
}

/** Append-only mutation evidence also supplies the exact result for safe retries. */
@Entity("recurring_trip_template_changes")
@Index(["ownerId", "clientRequestId"], { unique: true })
export class RecurringTripTemplateChange {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "owner_id", type: "uuid" }) ownerId: string;
  @Column({ name: "template_id", type: "uuid" }) templateId: string;
  @Column({ name: "client_request_id", type: "uuid" }) clientRequestId: string;
  @Column({ type: "varchar", length: 64 }) fingerprint: string;
  @Column({ type: "varchar", length: 16 }) operation: "SAVE" | "SCHEDULE" | "AUTOMATION" | "ARCHIVE";
  @Column({ name: "before_values", type: "jsonb", nullable: true })
  beforeValues: RecurringTemplateSnapshot | null;
  @Column({ name: "after_values", type: "jsonb" })
  afterValues: RecurringTemplateSnapshot;
  @Column({ type: "jsonb" }) result: RecurringTemplateView;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
