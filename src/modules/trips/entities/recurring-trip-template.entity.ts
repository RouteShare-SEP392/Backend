import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import type { PreparedTrip } from "../services/publication/trip-publication.service";
import { PublicationMode } from "../recurring-work.types";
@Entity("recurring_trip_templates")
@Index(["ownerId", "updatedAt"])
export class RecurringTripTemplate {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "owner_id", type: "uuid" }) ownerId: string;
  @Column({ type: "integer", default: 1 }) version: number;
  @Column({ type: "smallint", array: true }) weekdays: number[];
  @Column({ name: "local_time", type: "varchar", length: 5 }) localTime: string;
  @Column({ type: "jsonb" }) prepared: PreparedTrip;
  @Column({name:'publication_mode',type:'varchar',length:20,default:PublicationMode.REMINDER_ONLY}) publicationMode: PublicationMode;
  @Column({name:'automation_authorization_version',type:'integer',default:0}) automationAuthorizationVersion: number;
  @Column({name:'automation_authorized_at',type:'timestamptz',nullable:true}) automationAuthorizedAt: Date | null;
  @Column({name:'next_check_at',type:'timestamptz',nullable:true}) nextCheckAt: Date | null;
  @Column({ name: "archived_at", type: "timestamptz", nullable: true }) archivedAt: Date | null;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt: Date;
}
