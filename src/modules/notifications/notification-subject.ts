export interface NotificationSubject {
  bookingId?: string;
  tripId?: string;
  recurringTemplateId?: string;
  recurringManagementId?: string;
  recurringEnrollmentId?: string;
  supportCaseId?: string;
  walletOwnerId?: string;
  accountLockId?: string;
}

export function notificationSubject(input: NotificationSubject): NotificationSubject {
  const entries = (['bookingId','tripId','recurringTemplateId','recurringEnrollmentId','recurringManagementId','supportCaseId','walletOwnerId','accountLockId'] as const)
    .filter(key => input[key] !== undefined && input[key] !== null)
    .map(key => [key, input[key]] as const);
  if (entries.length !== 1 || typeof entries[0][1] !== 'string' || !entries[0][1].trim())
    throw new Error('Đối tượng thông báo không hợp lệ.');
  return Object.fromEntries(entries);
}
