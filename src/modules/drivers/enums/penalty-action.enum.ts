import { registerEnumType } from '@nestjs/graphql';

export enum PenaltyAction {
  NONE = 'NONE',
  WARNING_SENT = 'WARNING_SENT',
  SUSPENDED_24H = 'SUSPENDED_24H',
  SUSPENDED_72H = 'SUSPENDED_72H',
  REVOKED_DRIVER_LICENSE = 'REVOKED_DRIVER_LICENSE',
}

registerEnumType(PenaltyAction, {
  name: 'PenaltyAction',
  description: 'Hình thức chế tài xử phạt đối với tài xế vi phạm',
});
