import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";
@Entity("recurring_trip_occurrences")
@Index(["templateId", "localDate"], { unique: true })
export class RecurringTripOccurrence {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "template_id", type: "uuid" }) templateId: string;
  @Column({ name: "local_date", type: "date" }) localDate: string;
  @Column({ name: "batch_id", type: "uuid" }) batchId: string;
  @Column({ name: "current_trip_id", type: "uuid" }) currentTripId: string;
  @CreateDateColumn({name:'published_at',type:'timestamptz',default:()=> 'clock_timestamp()'}) publishedAt:Date;
}
