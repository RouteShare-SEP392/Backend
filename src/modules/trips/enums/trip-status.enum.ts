import { registerEnumType } from '@nestjs/graphql';

export enum TripStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

registerEnumType(TripStatus, {
  name: 'TripStatus',
  description: 'Trạng thái chuyến đi',
});
