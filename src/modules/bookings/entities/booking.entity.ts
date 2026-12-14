import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";
import { BookingStatus } from "../enums/booking-status.enum";
import { BookingRejectionReason } from "../enums/booking-rejection-reason.enum";

@Entity("bookings")
@Index(["tripId", "status"])
export class Booking {
  @Column({
    name: "original_accepted_pickup_time",
    type: "timestamptz",
    nullable: true,
  })
  originalAcceptedPickupTime?: Date;

  @Column({ name: "receipt_confirmed_at", type: "timestamptz", nullable: true })
  receiptConfirmedAt?: Date;
  @Column({ name: "receipt_confirmed_by", type: "uuid", nullable: true })
  receiptConfirmedBy?: string;
  @Column({
    name: "receipt_confirmed_amount",
    type: "numeric",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  receiptConfirmedAmount?: string;
  @Column({
    name: "no_payment_reason",
    type: "varchar",
    length: 32,
    nullable: true,
  })
  noPaymentReason?: string;
  @Column({ name: "unpaid_reported_at", type: "timestamptz", nullable: true })
  unpaidReportedAt?: Date;
  @Column({ name: "unpaid_reported_by", type: "uuid", nullable: true })
  unpaidReportedBy?: string;
  @Column({
    name: "unpaid_report_note",
    type: "varchar",
    length: 200,
    nullable: true,
  })
  unpaidReportNote?: string;
  @Column({
    name: "late_cancellation_eligible_at",
    type: "timestamptz",
    nullable: true,
  })
  lateCancellationEligibleAt?: Date;

  @PrimaryGeneratedColumn("uuid") id: string;
  @Column({ name: "client_request_id", type: "uuid" }) clientRequestId: string;
  @Column({ name: "request_fingerprint", type: "varchar", length: 64 })
  requestFingerprint: string;
  @Column({ name: "transition_version", type: "int", default: 1 })
  transitionVersion: number;
  @Column({ name: "booking_code", type: "varchar", unique: true })
  bookingCode: string;
  @Column({ name: "trip_id", type: "uuid" }) tripId: string;
  @Column({ name: "passenger_id", type: "uuid" }) passengerId: string;
  @Column({ name: "pickup_trip_leg_id", type: "uuid" }) pickupTripLegId: string;
  @Column({ name: "pickup_fraction", type: "decimal", precision: 12, scale: 9 })
  pickupFraction: string;
  @Column({
    name: "pickup_location",
    type: "geometry",
    spatialFeatureType: "Point",
    srid: 4326,
  })
  pickupLocation: { type: "Point"; coordinates: number[] };
  @Column({ name: "pickup_label", type: "text" }) pickupLabel: string;
  @Column({ name: "planned_pickup_time", type: "timestamptz" })
  plannedPickupTime: Date;
  @Column({ name: "dropoff_trip_leg_id", type: "uuid" })
  dropoffTripLegId: string;
  @Column({
    name: "dropoff_fraction",
    type: "decimal",
    precision: 12,
    scale: 9,
  })
  dropoffFraction: string;
  @Column({
    name: "dropoff_location",
    type: "geometry",
    spatialFeatureType: "Point",
    srid: 4326,
  })
  dropoffLocation: { type: "Point"; coordinates: number[] };
  @Column({ name: "dropoff_label", type: "text" }) dropoffLabel: string;

  @Column({ name: 'published_pickup_stop_id', type: 'uuid', nullable: true })
  pickupStopId?: string | null;

  @Column({ name: 'published_dropoff_stop_id', type: 'uuid', nullable: true })
  dropoffStopId?: string | null;
  @Column({ name: 'pickup_meeting_label', type: 'text', nullable: true })
  pickupMeetingLabel?: string | null;
  @Column({ name: 'dropoff_meeting_label', type: 'text', nullable: true })
  dropoffMeetingLabel?: string | null;
  @Column({ name: "planned_dropoff_time", type: "timestamptz" })
  plannedDropoffTime: Date;
  @Column({ name: "seats_booked", type: "int" }) seatsBooked: number;
  @Column({ name: "status", type: "varchar", default: BookingStatus.PENDING })
  status: BookingStatus;
  @Column({ name: "fare_status", type: "varchar", default: "ESTIMATED" })
  fareStatus: string;
  @Column({ name: "round_payable_to_hundreds", type: "boolean", default: false })
  roundPayableToHundreds: boolean;

  @Column({ name: "round_payable_to_units", type: "boolean", default: false })
  roundPayableToUnits: boolean;

  @Column({ name: "pickup_surcharge_vnd", type: "integer", default: 0 })
  pickupSurchargeVnd: number;
  @Column({
    name: "estimated_total_amount",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  estimatedTotalAmount: string | null;

  @Column({ name: 'estimated_fare_details', type: 'jsonb', nullable: true })
  estimatedFareDetails?: import('../dto/estimated-fare-details.dto').EstimatedFareDetails | null;
  @Column({
    name: "base_amount",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  baseAmount: string | null;
  @Column({ name: "discount_source", type: "varchar", default: "NONE" })
  discountSource: string;
  @Column({
    name: "discount_percent",
    type: "decimal",
    precision: 5,
    scale: 2,
    default: 0,
  })
  discountPercent: string;
  @Column({
    name: "discount_amount",
    type: "decimal",
    precision: 12,
    scale: 2,
    default: 0,
  })
  discountAmount: string;
  @Column({
    name: "platform_fee",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  platformFee: string | null;
  @Column({
    name: "total_amount",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  totalAmount: string | null;
  @Column({
    name: "driver_earnings",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  driverEarnings: string | null;
  @Column({ name: "cancellation_reason", type: "text", nullable: true })
  cancellationReason: string | null;
  @Column({
    name: "cancellation_explanation",
    type: "varchar",
    length: 200,
    nullable: true,
  })
  cancellationExplanation?: string;
  @Column({
    name: "cancellation_reason_code",
    type: "varchar",
    length: 40,
    nullable: true,
  })
  cancellationReasonCode?: string;
  @Column({
    name: "rejection_reason_code",
    type: "varchar",
    length: 32,
    nullable: true,
  })
  rejectionReasonCode: BookingRejectionReason | null;
  @Column({
    name: "driver_rejection_explanation",
    type: "varchar",
    length: 200,
    nullable: true,
  })
  driverRejectionExplanation: string | null;
  @Column({ name: "cancelled_by", type: "uuid", nullable: true }) cancelledBy:
    string | null;
  @Column({ name: "requested_at", type: "timestamptz", default: () => "now()" })
  requestedAt: Date;
  @Column({ name: "confirmed_at", type: "timestamptz", nullable: true })
  confirmedAt: Date | null;
  @Column({ name: "cancelled_at", type: "timestamptz", nullable: true })
  cancelledAt: Date | null;
  @Column({ name: "completed_at", type: "timestamptz", nullable: true })
  completedAt: Date | null;
  @Column({ name: "expires_at", type: "timestamptz", nullable: true })
  expiresAt: Date | null;
}
