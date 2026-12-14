import { Field, Float, ID, Int, ObjectType } from "@nestjs/graphql";
import { BookingStatus } from "../enums/booking-status.enum";
import { BookingRejectionReason } from "../enums/booking-rejection-reason.enum";
import { Booking } from "../entities/booking.entity";
import { VehicleType } from "../../vehicles/enums/vehicle-type.enum";
import { EstimatedFareDetails } from './estimated-fare-details.dto';
@ObjectType()
export class DriverRecurringPassengerTag {
  @Field(() => ID) enrollmentId: string;
  @Field() status: string;
  @Field() mode: string;
}
import {
  BookingCollectionState,
  collectionState,
} from "../enums/booking-collection-state.enum";

@ObjectType()
export class BookingDto {
  @Field(() => DriverRecurringPassengerTag, { nullable: true })
  recurringEnrollment?: DriverRecurringPassengerTag;
  @Field(() => BookingCollectionState) collectionState: BookingCollectionState;
  @Field(() => Date, { nullable: true }) receiptConfirmedAt?: Date;
  @Field(() => String, { nullable: true }) receiptMethod?: string;
  @Field(() => String, { nullable: true }) walletHeldVnd?: string | null;
  @Field(() => String, { nullable: true }) walletReleasedVnd?: string | null;
  @Field(() => String, { nullable: true }) walletOriginalHoldVnd?: string | null;
  @Field(() => String, { nullable: true }) farePlatformFeePercent?: string | null;
  @Field(() => String, { nullable: true }) walletDriverCreditVnd?: string | null;
  @Field({ nullable: true }) exemptionReason?: string;
  @Field({ nullable: true }) supportsDropoffSettlement?: boolean;
  @Field({ nullable: true }) fareStatus?: string;
  @Field({ nullable: true }) totalAmount?: string;
  @Field(() => String, { nullable: true }) baseAmount?: string | null;
  @Field(() => String, { nullable: true }) discountSource?: string | null;
  @Field(() => String, { nullable: true }) originalFareAmount?: string | null;
  @Field(() => String, { nullable: true }) discountPercent?: string;
  @Field(() => String, { nullable: true }) discountAmount?: string;
  @Field(() => Int, { nullable: true }) pickupSurchargeVnd?: number;
  @Field(() => String, { nullable: true }) platformFee?: string | null;
  @Field(() => String, { nullable: true }) estimatedDriverNetVnd?: string | null;
  @Field(() => String, { nullable: true }) driverNetAfterFeesVnd?: string | null;
  @Field(() => String, { nullable: true }) driverEarnings?: string | null;
  @Field(() => Date, { nullable: true }) boardedAt?: Date;
  @Field(() => Date, { nullable: true }) alightedAt?: Date;
  @Field({ nullable: true }) cancellationReasonCode?: string;
  @Field({ nullable: true }) cancellationExplanation?: string;

  @Field(() => ID) id: string;
  @Field(() => String) bookingCode: string;
  @Field(() => ID) tripId: string;
  @Field(() => Boolean, { nullable: true }) isRecurringTrip?: boolean;
  @Field(() => Number, { nullable: true }) bookedDistanceMeters?: number | null;
  @Field(() => BookingStatus) status: BookingStatus;
  @Field(() => Int) seatsBooked: number;
  @Field(() => String, { nullable: true }) estimatedTotalAmount: string | null;
  @Field(() => EstimatedFareDetails, { nullable: true })
  estimatedFareDetails?: EstimatedFareDetails | null;
  @Field(() => Date) plannedPickupTime: Date;
  @Field(() => Date, { nullable: true }) originalAcceptedPickupTime?: Date;
  @Field(() => String, { nullable: true }) replacementTripId?: string;
  @Field(() => Date) plannedDropoffTime: Date;
  @Field(() => String) pickupLabel: string;
  @Field(() => String) dropoffLabel: string;
  @Field(() => String, { nullable: true }) pickupMeetingLabel?: string | null;
  @Field(() => String, { nullable: true }) dropoffMeetingLabel?: string | null;
  @Field(() => Date, { nullable: true }) expiresAt: Date | null;
  @Field(() => Date) requestedAt: Date;
  @Field(() => Date, { nullable: true }) confirmedAt?: Date | null;
  @Field(() => BookingRejectionReason, { nullable: true })
  rejectionReasonCode: BookingRejectionReason | null;
  @Field(() => String, { nullable: true }) driverRejectionExplanation:
    string | null;
  @Field(() => String, { nullable: true }) passengerDisplayName: string | null;
  @Field(() => String, { nullable: true }) vehiclePhotoUrl?: string | null;
  @Field(() => String, { nullable: true }) driverAvatarUrl?: string | null;
  @Field(() => String, { nullable: true }) driverDisplayName: string | null;
  @Field(() => String, { nullable: true }) vehicleLabel: string | null;
  @Field(() => VehicleType, { nullable: true })
  vehicleType?: VehicleType | null;
  @Field(() => String, { nullable: true }) vehiclePlate: string | null;
  @Field(() => Float, { nullable: true }) pickupLatitude: number | null;
  @Field(() => Float, { nullable: true }) pickupLongitude: number | null;
  @Field(() => Float, { nullable: true }) dropoffLatitude: number | null;
  @Field(() => Float, { nullable: true }) dropoffLongitude: number | null;

  static from(booking: Booking): BookingDto {
    const dto = Object.assign(new BookingDto(), booking);
    dto.platformFee = undefined;
    dto.driverEarnings = undefined;
    dto.collectionState = collectionState(booking);
    dto.pickupLongitude = booking.pickupLocation?.coordinates[0] ?? null;
    dto.pickupLatitude = booking.pickupLocation?.coordinates[1] ?? null;
    dto.dropoffLongitude = booking.dropoffLocation?.coordinates[0] ?? null;
    dto.dropoffLatitude = booking.dropoffLocation?.coordinates[1] ?? null;
    return dto;
  }
}

@ObjectType()
export class BookingPage {
  @Field(() => [BookingDto]) items: BookingDto[];
  @Field(() => Boolean) hasNextPage: boolean;
  @Field(() => String, { nullable: true }) endCursor: string | null;
}

@ObjectType()
export class TripPendingBookingCount {
  @Field(() => ID) tripId: string;
  @Field(() => Int) count: number;
}
