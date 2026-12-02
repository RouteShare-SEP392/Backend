.mnimport { Injectable } from '@nestjs/common';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { driverSuspensionMessage } from '../../drivers/driver-suspension';
import { DriversService } from '../../drivers/services/drivers.service';
import { UsersService } from '../../users/services/users.service';
import { UserReviewCountsService } from '../../users/services/user-review-counts.service';

export type AssistantDestination = 'PUBLISH' | 'DRIVER_PROFILE';

const profileLabels: Record<VerificationStatus, string> = {
  NOT_SUBMITTED: 'chưa gửi xét duyệt',
  PENDING: 'đang chờ duyệt',
  APPROVED: 'đã được duyệt',
  REJECTED: 'chưa được duyệt',
};

@Injectable()
export class AssistantDriverReadService {
  constructor(
    private readonly drivers: DriversService,
    private readonly users: UsersService,
    private readonly reviewCounts: UserReviewCountsService,
  ) {}

  async account(owner: string, profile: boolean, ratings: boolean): Promise<string> {
    const user = await this.users.findById(owner).catch(() => undefined);
    if (!user) return 'Mình chưa tải được hồ sơ tài khoản của bạn. Vui lòng thử lại.';
    const replies: string[] = [];
    if (profile) {
      replies.push(`Tên hiển thị: ${user.fullName}. Số điện thoại ${user.isPhoneVerified ? 'đã xác minh' : 'chưa xác minh'}. Danh tính ${user.isIdentityVerified ? 'đã xác minh' : 'chưa xác minh'}. Bạn có thể xem thông tin liên hệ và giấy tờ trong mục Tài khoản.`);
    }
    if (ratings) {
      const counts = await this.reviewCounts.createLoader()(owner).catch(() => undefined);
      if (!counts) {
        replies.push('Mình chưa tải được đánh giá của bạn. Vui lòng thử lại.');
      } else {
        const rating = (role: string, count: number, score: number) => count
          ? `${role}: ${Number(score).toLocaleString('vi-VN')}/5 từ ${count} lượt đánh giá.`
          : `${role}: Chưa có đánh giá.`;
        replies.push(rating('Tài xế', counts.driver, user.ratingAsDriver));
        replies.push(rating('Hành khách', counts.passenger, user.ratingAsPassenger));
      }
    }
    return replies.join('\n');
  }

  async answer(owner: string, request: 'PUBLISH' | 'SUMMARY' | 'VEHICLES'): Promise<{ reply: string; destination?: AssistantDestination }> {
    try {
      const profile = await this.drivers.getProfileByUserId(owner);
      const approved = (profile?.vehicles ?? []).filter(
        (vehicle) => vehicle.verificationStatus === VerificationStatus.APPROVED,
      );
      const status = profile
        ? `Hồ sơ tài xế của bạn ${profileLabels[profile.verificationStatus]}.`
        : 'Bạn chưa có hồ sơ tài xế.';
      if (request === 'VEHICLES') {
        if (!approved.length) return { reply: 'Bạn chưa có xe nào được duyệt.' };
        const eligible = profile.verificationStatus === VerificationStatus.APPROVED &&
          !(profile.suspendedUntil && new Date(profile.suspendedUntil) > new Date());
        const active = eligible ? approved.filter(vehicle => vehicle.isActive).length : 0;
        const list = approved.map(vehicle => `• ${vehicle.model} — ${vehicle.isActive ? 'đang hoạt động' : 'không hoạt động'}`);
        return { reply: `Bạn có ${approved.length} xe đã được duyệt, trong đó ${active} xe đủ điều kiện đăng chuyến hiện tại.\n${list.join('\n')}` };
      }
      if (request === 'SUMMARY') {
        return { reply: `${status} Bạn có ${approved.length} xe đã được duyệt.` };
      }
      const destination: AssistantDestination = 'DRIVER_PROFILE';
      if (!profile || profile.verificationStatus !== VerificationStatus.APPROVED) {
        return { reply: `${status} Bạn cần hoàn tất xác minh hồ sơ để đăng chuyến.`, destination };
      }
      if (profile.suspendedUntil && new Date(profile.suspendedUntil) > new Date()) {
        return { reply: driverSuspensionMessage(new Date(profile.suspendedUntil)), destination };
      }
      if (!approved.some((vehicle) => vehicle.isActive)) {
        return { reply: 'Bạn cần ít nhất một xe đã được duyệt và đang hoạt động để đăng chuyến.', destination };
      }
      return { reply: 'Bạn có thể mở màn hình để đăng chuyến với vai trò tài xế.', destination: 'PUBLISH' as const };
    } catch {
      return { reply: request === 'PUBLISH'
        ? 'Mình chưa kiểm tra được quyền đăng chuyến của bạn. Vui lòng thử lại.'
        : 'Mình chưa tải được hồ sơ tài xế và phương tiện của bạn. Vui lòng thử lại.' };
    }
  }
}
