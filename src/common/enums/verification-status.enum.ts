import { registerEnumType } from '@nestjs/graphql';

export enum VerificationStatus {
  NOT_SUBMITTED = 'NOT_SUBMITTED',
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

registerEnumType(VerificationStatus, {
  name: 'VerificationStatus',
  description: 'Trạng thái xác thực hồ sơ hoặc phương tiện',
});
