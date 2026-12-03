// Keep confirmed receipts distinct from estimated or finalized-but-uncollected fares.
export const DRIVER_RECEIPT_TOTALS = `CASE
  WHEN count(*) FILTER (WHERE receipt_confirmed_at IS NOT NULL
    AND (receipt_confirmed_amount IS NULL OR receipt_fee_due IS NULL)) = 0
  THEN coalesce(sum(receipt_confirmed_amount - receipt_fee_due)
    FILTER (WHERE receipt_confirmed_at IS NOT NULL), 0)::text
END AS "netCollectedAmount",
CASE
  WHEN count(*) FILTER (WHERE receipt_confirmed_at IS NOT NULL
    AND (receipt_confirmed_amount IS NULL OR receipt_fee_due IS NULL)) = 0
  THEN coalesce(sum(receipt_fee_due) FILTER (WHERE receipt_confirmed_at IS NOT NULL), 0)::text
END AS "collectedPlatformFee"`;

export const DRIVER_RECEIPT_BOOKINGS = `(
  SELECT b.*, t.wallet_fee_collection_enabled,
    CASE WHEN t.wallet_fee_collection_enabled THEN coalesce(f.due_vnd, 0)
         ELSE b.platform_fee END AS receipt_fee_due,
    coalesce(f.collected_vnd, 0) AS wallet_fee_debited,
    coalesce(f.due_vnd - f.collected_vnd, 0) AS wallet_fee_outstanding
  FROM bookings b JOIN trips t ON t.id = b.trip_id
  LEFT JOIN driver_wallet_fee_receivables f ON f.booking_id = b.id AND f.driver_id = t.driver_id
) AS receipt_bookings`;
