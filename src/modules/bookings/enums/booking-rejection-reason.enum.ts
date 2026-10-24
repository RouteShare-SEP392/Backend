import { registerEnumType } from "@nestjs/graphql";

export enum BookingRejectionReason {
  PICKUP_PASSED = "PICKUP_PASSED",
  DRIVER_DECLINED = "DRIVER_DECLINED",
  SEATS_UNAVAILABLE = "SEATS_UNAVAILABLE",
}

registerEnumType(BookingRejectionReason, { name: "BookingRejectionReason" });
