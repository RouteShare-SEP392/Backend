import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
@Entity("system_settings")
export class SystemSetting {
  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "setting_key", type: "varchar", length: 100, unique: true })
  settingKey: string;
  @Column({ name: "setting_value", type: "text" }) settingValue: string;
  @Column({ type: "text", nullable: true }) description?: string;
  @Column({ name: "updated_by", type: "uuid", nullable: true })
  updatedById?: string;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt: Date;
}
