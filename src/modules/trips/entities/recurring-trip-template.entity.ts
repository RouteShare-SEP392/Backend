import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import type { PreparedTrip } from "../services/publication/trip-publication.service";
@Entity("recurring_trip_templates")
@Index(["ownerId", "updatedAt"])
export class RecurringTripTemplate {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "owner_id", type: "uuid" }) ownerId: string;
  @Column({ type: "integer", default: 1 }) version: number;
  @Column({ type: "smallint", array: true }) weekdays: number[];
  @Column({ name: "local_time", type: "varchar", length: 5 }) localTime: string;
  @Column({ type: "jsonb" }) prepared: PreparedTrip;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt: Date;
}
