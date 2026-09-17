import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  Index,
} from 'typeorm';
import { ObjectType, Field, ID } from '@nestjs/graphql';
import { UserRole } from '../enums/user-role.enum';
import { UserStatus } from '../enums/user-status.enum';
import { Profile } from './profile.entity';

@ObjectType()
@Entity('users')
export class User {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Field({ nullable: true })
  @Index({ unique: true })
  @Column({ name: 'clerk_id', unique: true, nullable: true })
  clerkId?: string;

  @Field({ nullable: true })
  @Index({ unique: true })
  @Column({ name: 'phone_number', unique: true, nullable: true })
  phoneNumber?: string;

  @Field({ nullable: true })
  @Index({ unique: true })
  @Column({ unique: true, nullable: true })
  email?: string;

  // passwordHash is hidden from GraphQL API by omitting @Field
  @Column({ name: 'password_hash', nullable: true })
  passwordHash?: string;

  @Field(() => UserRole)
  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.PASSENGER,
  })
  role: UserRole;

  @Field(() => UserStatus)
  @Column({
    type: 'enum',
    enum: UserStatus,
    default: UserStatus.ACTIVE,
  })
  status: UserStatus;

  @Field(() => Profile, { nullable: true })
  @OneToOne(() => Profile, (profile) => profile.user, { cascade: true, eager: true })
  profile?: Profile;

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
