import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

export enum AdminWorkKind {
  SUPPORT_CASE = 'SUPPORT_CASE',
  CONVERSATION_REPORT = 'CONVERSATION_REPORT',
  TRIP = 'TRIP',
  UNPAID_BOOKING = 'UNPAID_BOOKING',
  WALLET = 'WALLET',
  DRIVER_DOCUMENT = 'DRIVER_DOCUMENT',
  VEHICLE_DOCUMENT = 'VEHICLE_DOCUMENT',
}
registerEnumType(AdminWorkKind, { name: 'AdminWorkKind', description: 'Nhóm việc cần quản trị viên xử lý' });

export enum AdminWorkLevel {
  URGENT = 'URGENT',
  HIGH = 'HIGH',
  NORMAL = 'NORMAL',
}
registerEnumType(AdminWorkLevel, { name: 'AdminWorkLevel', description: 'Mức khẩn của việc cần xử lý' });

/** Why the record is in the queue. Reasons state recorded facts and never assign fault. */
export enum AdminWorkReason {
  PRIORITY_CASE = 'PRIORITY_CASE',
  UNASSIGNED = 'UNASSIGNED',
  ASSIGNED_TO_ME = 'ASSIGNED_TO_ME',
  TRIP_NOT_STARTED = 'TRIP_NOT_STARTED',
  TRIP_NOT_FINISHED = 'TRIP_NOT_FINISHED',
  DRIVER_REPORTED_UNPAID = 'DRIVER_REPORTED_UNPAID',
  RECEIPT_UNCONFIRMED = 'RECEIPT_UNCONFIRMED',
  TRANSFER_MISMATCH = 'TRANSFER_MISMATCH',
  CHECKOUT_UNAVAILABLE = 'CHECKOUT_UNAVAILABLE',
  WITHDRAWAL_STALLED = 'WITHDRAWAL_STALLED',
  WITHDRAWAL_NOT_REFUNDED = 'WITHDRAWAL_NOT_REFUNDED',
  DOCUMENT_PENDING = 'DOCUMENT_PENDING',
}
registerEnumType(AdminWorkReason, { name: 'AdminWorkReason', description: 'Lý do bản ghi nằm trong danh sách việc' });

@ObjectType()
export class AdminWorkItem {
  @Field(() => ID) id: string;
  @Field(() => AdminWorkKind) kind: AdminWorkKind;
  @Field(() => AdminWorkLevel) level: AdminWorkLevel;
  @Field(() => AdminWorkReason) reason: AdminWorkReason;
  /** Issue label, route, booking code, transaction code, document type or plate number, depending on kind. */
  @Field(() => String, { nullable: true }) title: string | null;
  @Field(() => String, { nullable: true }) subject: string | null;
  @Field(() => ID, { nullable: true }) tripId: string | null;
  @Field(() => String, { nullable: true }) amount: string | null;
  @Field(() => Date) since: Date;
}

@ObjectType()
export class AdminWorkCount {
  @Field(() => AdminWorkKind) kind: AdminWorkKind;
  @Field(() => Int) total: number;
  @Field(() => Int) urgent: number;
}

@ObjectType()
export class AdminWorkQueue {
  @Field(() => [AdminWorkItem]) items: AdminWorkItem[];
  @Field(() => [AdminWorkCount]) counts: AdminWorkCount[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}
