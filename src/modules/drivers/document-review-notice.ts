import { randomUUID } from 'node:crypto';
import type { NotificationBatch } from '../notifications/services/notification-delivery.service';
import { DriverVerificationType } from './enums/driver-verification-type.enum';

export const DOCUMENT_REVIEW_NOTICES = {
  driver: { approved: 'driver.document.approved', rejected: 'driver.document.rejected' },
  vehicle: { approved: 'vehicle.document.approved', rejected: 'vehicle.document.rejected' },
} as const;

const DOCUMENT_NAMES = {
  [DriverVerificationType.IDENTITY_CARD]: 'CCCD',
  [DriverVerificationType.DRIVER_LICENSE]: 'Giấy phép lái xe',
};

export function isDocumentReviewNotice(type: string): boolean {
  return Object.values(DOCUMENT_REVIEW_NOTICES).some((kinds) => type === kinds.approved || type === kinds.rejected);
}

interface Owner { id: string; userId: string }

function notice(owner: Owner, type: string, title: string, body: string): NotificationBatch {
  return { eventId: randomUUID(), type, driverProfileId: owner.id, aggregateVersion: 1,
    messages: [{ recipientId: owner.userId, title, body }] };
}

export function driverDocumentNotice(owner: Owner, type: DriverVerificationType, rejectionReason: string | null, profileJustApproved: boolean) {
  const name = DOCUMENT_NAMES[type];
  if (rejectionReason) return notice(owner, DOCUMENT_REVIEW_NOTICES.driver.rejected, `${name} bị từ chối`,
    `Lý do: ${rejectionReason}\nMở Hồ sơ tài xế để nộp lại.`);
  return profileJustApproved
    ? notice(owner, DOCUMENT_REVIEW_NOTICES.driver.approved, 'Hồ sơ tài xế đã được duyệt',
      'Mở Hồ sơ tài xế để thêm xe hoặc kiểm tra xe trước khi đăng chuyến.')
    : notice(owner, DOCUMENT_REVIEW_NOTICES.driver.approved, `${name} đã được duyệt`, 'Mở Hồ sơ tài xế để xem trạng thái hồ sơ.');
}

export function vehicleDocumentNotice(owner: Owner, plateNumber: string, rejectionReason: string | null) {
  return rejectionReason
    ? notice(owner, DOCUMENT_REVIEW_NOTICES.vehicle.rejected, `Giấy tờ xe ${plateNumber} bị từ chối`,
      `Lý do: ${rejectionReason}\nMở Hồ sơ tài xế để nộp lại.`)
    : notice(owner, DOCUMENT_REVIEW_NOTICES.vehicle.approved, `Xe ${plateNumber} đã được duyệt`, 'Mở Hồ sơ tài xế để xem trạng thái xe.');
}
