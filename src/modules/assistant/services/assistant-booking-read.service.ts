import { Injectable } from '@nestjs/common';
import { BookingListScope } from '../../bookings/enums/booking-list-scope.enum';
import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { BookingQueryService } from '../../bookings/services/booking-query.service';
import { RecurringEnrollmentQueryService } from '../../bookings/services/recurring/recurring-enrollment-query.service';
import { TripsService } from '../../trips/services/trips.service';
import { TripStatus } from '../../trips/enums/trip-status.enum';

export const bookingReadScopes = ['UPCOMING', 'HISTORY', 'RECURRING'] as const;
export type BookingReadScope = typeof bookingReadScopes[number];
export type AssistantTripRole = 'PASSENGER' | 'DRIVER';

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
  prompt?: { id: string; scope: BookingReadScope; includesDriverTrips?: boolean; role?: AssistantTripRole };
  page?: { scope: BookingReadScope; items: AssistantBookingCard[]; driverItems?: AssistantDriverTripCard[]; recurringItems?: AssistantRecurringCard[]; next?: { id: string; cursor: string } };
}

export interface AssistantDriverTripCard {
  tripId: string;
  originLabel: string;
  destinationLabel: string;
  departureTime: string;
  seatsOffered: number;
  status?: TripStatus;
  isRecurringTrip: boolean;
}

type UpcomingCursor = {
  booking: string | null;
  driver?: { departureTime: string; id: string } | null;
};
const upcomingPrefix = 'upcoming-v2:';
const pageSize = 6;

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
    private readonly trips: TripsService,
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

  async page(owner: string, scope: BookingReadScope, cursor?: string, role?: AssistantTripRole) {
    const position: UpcomingCursor = cursor?.startsWith(upcomingPrefix)
      ? JSON.parse(cursor.slice(upcomingPrefix.length))
      : { booking: role === 'DRIVER' ? null : cursor ?? '', driver: cursor || role === 'PASSENGER' ? null : undefined };
    const [page, trips] = await Promise.all([
      position.booking === null
        ? undefined
        : scope === 'UPCOMING'
          ? this.bookings.upcomingPageForPassenger(owner, pageSize, position.booking || undefined)
          : this.bookings.listForActor(owner, pageSize, position.booking || undefined, BookingListScope.PASSENGER, true),
      position.driver === null
        ? []
        : scope === 'UPCOMING'
          ? this.trips.upcomingPublishedTrips(owner, position.driver, pageSize + 1)
          : this.trips.driverTripHistory(owner, position.driver, pageSize + 1),
    ]);
    const items = (page?.items ?? []).map((item): AssistantBookingCard => ({
      bookingId: item.id,
      pickupLabel: item.pickupLabel,
      dropoffLabel: item.dropoffLabel,
      plannedPickupTime: new Date(item.plannedPickupTime).toISOString(),
      status: item.status,
      seatsBooked: item.seatsBooked,
      isRecurringTrip: item.isRecurringTrip === true,
    }));
    const bookingCursor = page?.hasNextPage ? page.endCursor : undefined;
    const driverItems = trips.slice(0, pageSize).map((trip): AssistantDriverTripCard => {
      const stops = [...trip.stops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      const first = stops[0];
      const last = stops.at(-1);
      return {
        tripId: trip.id,
        originLabel: first?.stopName || first?.stopAddress || 'Điểm xuất phát',
        destinationLabel: last?.stopName || last?.stopAddress || 'Điểm đến',
        departureTime: new Date(trip.departureTime).toISOString(),
        seatsOffered: trip.totalSeatsOffered,
        status: trip.status,
        isRecurringTrip: Boolean(trip.recurringTemplateId),
      };
    });
    const lastDriver = driverItems.at(-1);
    const nextDriver = trips.length > pageSize && lastDriver
      ? { departureTime: lastDriver.departureTime, id: lastDriver.tripId } : null;
    return {
      items,
      driverItems,
      cursor: bookingCursor || nextDriver !== null
        ? upcomingPrefix + JSON.stringify({ booking: bookingCursor ?? null, driver: nextDriver })
        : undefined,
    };
  }
}
