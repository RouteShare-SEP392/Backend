import { Injectable } from '@nestjs/common';
import { BookingListScope } from '../../bookings/enums/booking-list-scope.enum';
import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { BookingQueryService } from '../../bookings/services/booking-query.service';

export const bookingReadScopes = ['UPCOMING', 'HISTORY'] as const;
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
  page?: { scope: BookingReadScope; items: AssistantBookingCard[]; next?: { id: string; cursor: string } };
}

@Injectable()
export class AssistantBookingReadService {
  constructor(private readonly bookings: BookingQueryService) {}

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
