import { BookingStatus } from '../enums/booking-status.enum';
import { BookingRejectionReason } from '../enums/booking-rejection-reason.enum';
import { BOOKING_EVENTS } from './booking-event.constants';

export type BookingNotificationType = typeof BOOKING_EVENTS[keyof typeof BOOKING_EVENTS];

export interface BookingNotificationWork {
  id: string;
  bookingId: string;
  transitionVersion: number;
  type: BookingNotificationType;
  tripId: string;
  passengerId: string;
  driverId: string;
  actorId: string | null;
  status: BookingStatus;
  bookingCode: string;
  estimatedTotalAmount?: string | null;
  rejectionReasonCode?: BookingRejectionReason | null;
  driverRejectionExplanation?: string | null;
  walletReleasedVnd?: string;
}
