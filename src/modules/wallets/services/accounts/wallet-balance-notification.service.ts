import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { NotificationDeliveryService } from '../../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../../notifications/utils/lifecycle-notification-id';
import { formatRecordedVnd } from '../../../bookings/engines/finalized-fare.engine';

const titles = {
  'wallet.topup_credited': 'Nạp ví thành công',
  'wallet.withdrawal_succeeded': 'Rút ví thành công',
  'wallet.withdrawal_released': 'Đã trả xu về ví',
} as const;

@Injectable()
export class WalletBalanceNotificationService {
  constructor(private readonly delivery: NotificationDeliveryService) {}

  async persist(
    manager: EntityManager,
    ownerId: string,
    id: string,
    type: keyof typeof titles,
    amount: bigint,
    available: bigint,
  ) {
    const movement =
      type === 'wallet.topup_credited'
        ? 'Đã nạp'
        : type === 'wallet.withdrawal_succeeded'
          ? 'Đã chuyển khoản rút'
          : 'Lệnh rút không thành công. Đã trả về ví';
    return this.delivery.persist(manager, {
      walletOwnerId: ownerId,
      eventId: lifecycleNotificationId(type, id),
      type,
      aggregateVersion: 1,
      messages: [
        {
          recipientId: ownerId,
          title: titles[type],
          body: `${movement} ${formatRecordedVnd(amount.toString())}. Số dư khả dụng sau giao dịch ${formatRecordedVnd(available.toString())}.`,
        },
      ],
    });
  }

  enqueue(
    created: Awaited<ReturnType<NotificationDeliveryService['persist']>>,
  ) {
    return this.delivery.enqueueCreated(created);
  }
}
