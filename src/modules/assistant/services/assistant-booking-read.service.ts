import { Injectable } from '@nestjs/common';
import { BookingListScope } from '../../bookings/enums/booking-list-scope.enum';
import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { BookingQueryService } from '../../bookings/services/booking-query.service';
import { RecurringEnrollmentQueryService } from '../../bookings/services/recurring/recurring-enrollment-query.service';

export const bookingReadScopes = ['UPCOMING', 'HISTORY', 'RECURRING'] as const;
export type BookingReadScope = typeof bookingReadScopes[number];

export interface AssistantBookingCard {
  bookingId: string;
  pickupLabel: string;
  dropoffLabel: string;
  plannedPickupTime: string;
  status: BookingStatus;
  seatsBooked: number;
  isRecurringTrip: boolean;
}

export interface AssistantBookingReadState {
  prompt?: { id: string; scope: BookingReadScope };
  page?: { scope: BookingReadScope; items: AssistantBookingCard[]; recurringItems?: AssistantRecurringCard[]; next?: { id: string; cursor: string } };
}

export interface AssistantRecurringCard {
  id: string;
  pickupLabel: string;
  dropoffLabel: string;
  schedule: string;
  statusLabel: string;
  approved: boolean;
  upcoming: string;
}

@Injectable()
export class AssistantBookingReadService {
  constructor(
    private readonly bookings: BookingQueryService,
    private readonly enrollments: RecurringEnrollmentQueryService,
  ) {}

  async recurring(owner: string, cursor?: string) {
    const page = await this.enrollments.mine(owner, 6, cursor);
    const days = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const recurringItems = page.items.map((item): AssistantRecurringCard => {
      const scope = item.approvedScope ?? item.scope;
      const schedule = scope.weekdays.map(day => days[day]).filter(Boolean).join(', ');
      const status = item.status === 'APPROVED' ? 'Đã duyệt'
        : item.status === 'PENDING_APPROVAL' ? 'Chờ tài xế duyệt'
        : item.status === 'NEEDS_CONSENT' ? 'Cần xác nhận lại' : 'Đã dừng';
      const dates = item.retainedUpcomingDates ?? [];
      const upcoming = dates.length
        ? `Có đặt chỗ sắp tới (gồm cả yêu cầu đang chờ nếu có): ${dates.map(date => date.split('-').reverse().join('/')).join(', ')}.`
        : item.status === 'APPROVED' && item.waitingForTrips
          ? 'Chưa có đặt chỗ sắp tới. Tài xế chưa có chuyến sắp tới được đăng cho lịch này.'
          : 'Chưa có đặt chỗ sắp tới cho đăng ký này.';
      return { id: item.id, pickupLabel: scope.pickupLabel, dropoffLabel: scope.dropoffLabel,
        schedule, statusLabel: status, approved: item.status === 'APPROVED', upcoming };
    });
    return {
      items: [],
      recurringItems,
      cursor: page.hasNextPage ? page.endCursor : undefined,
      reply: recurringItems.length ? 'Đây là các đăng ký chuyến định kỳ của bạn.' : 'Bạn chưa có đăng ký chuyến định kỳ.',
    };
  }

  async page(owner: string, scope: BookingReadScope, cursor?: string) {
    const page = scope === 'UPCOMING'
      ? await this.bookings.upcomingPageForPassenger(owner, 6, cursor)
      : await this.bookings.listForActor(owner, 6, cursor, BookingListScope.PASSENGER, true);
    const items = page.items.map((item): AssistantBookingCard => ({
      bookingId: item.id,
      pickupLabel: item.pickupLabel,
      dropoffLabel: item.dropoffLabel,
      plannedPickupTime: new Date(item.plannedPickupTime).toISOString(),
      status: item.status,
      seatsBooked: item.seatsBooked,
      isRecurringTrip: item.isRecurringTrip === true,
    }));
    return { items, cursor: page.hasNextPage ? page.endCursor : undefined };
  }
}
