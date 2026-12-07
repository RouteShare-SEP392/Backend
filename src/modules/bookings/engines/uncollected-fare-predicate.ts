/** Predicate for a payable, finalized booking after verified alighting (booking alias b). */
export const UNCOLLECTED_FARE_PREDICATE = `
  b.fare_status='FINALIZED' AND b.total_amount>0
  AND b.receipt_confirmed_at IS NULL AND b.no_payment_reason IS NULL
  AND EXISTS (
    SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT'
  )
`;
