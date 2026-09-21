import { InputType, Field, ID } from '@nestjs/graphql';
import { IsNotEmpty, IsUUID, IsEnum, IsOptional, ValidateIf } from 'class-validator';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';

@InputType()
export class AdminReviewVehicleVerificationInput {
  @Field(() => ID)
  @IsUUID('4', { message: 'Mã xác thực xe không hợp lệ' })
  verificationId: string;

  @Field(() => VerificationStatus)
  @IsEnum(VerificationStatus, { message: 'Trạng thái xét duyệt không hợp lệ' })
  status: VerificationStatus;

  @Field({ nullable: true })
  @ValidateIf((o) => o.status === VerificationStatus.REJECTED)
  @IsNotEmpty({ message: 'Bắt buộc nhập lý do từ chối khi từ chối hồ sơ xe' })
  rejectionReason?: string;
}
