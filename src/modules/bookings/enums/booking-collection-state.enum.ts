import { registerEnumType } from "@nestjs/graphql";
export enum BookingCollectionState {
  UNFINALIZED = "UNFINALIZED",
  UNCONFIRMED = "UNCONFIRMED",
  RECEIVED = "RECEIVED",
  NOT_REQUIRED = "NOT_REQUIRED",
}
registerEnumType(BookingCollectionState, { name: "BookingCollectionState" });
export function collectionState(row: {
  fare_status?: string;
  fareStatus?: string;
  no_payment_reason?: string | null;
  noPaymentReason?: string | null;
  total_amount?: string | null;
  totalAmount?: string | null;
  receipt_confirmed_at?: Date | null;
  receiptConfirmedAt?: Date | null;
}): BookingCollectionState {
  if ((row.fare_status ?? row.fareStatus) !== "FINALIZED")
    return BookingCollectionState.UNFINALIZED;
  if (
    row.no_payment_reason ||
    row.noPaymentReason ||
    Number(row.total_amount ?? row.totalAmount) === 0
  )
    return BookingCollectionState.NOT_REQUIRED;
  return row.receipt_confirmed_at || row.receiptConfirmedAt
    ? BookingCollectionState.RECEIVED
    : BookingCollectionState.UNCONFIRMED;
}
