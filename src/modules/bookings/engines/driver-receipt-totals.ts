// Keep confirmed receipts distinct from estimated or finalized-but-uncollected fares.
export const DRIVER_RECEIPT_TOTALS = `CASE
  WHEN count(*) FILTER (WHERE receipt_confirmed_at IS NOT NULL
    AND (receipt_confirmed_amount IS NULL OR platform_fee IS NULL)) = 0
  THEN coalesce(sum(receipt_confirmed_amount - platform_fee)
    FILTER (WHERE receipt_confirmed_at IS NOT NULL), 0)::text
END AS "netCollectedAmount",
CASE
  WHEN count(*) FILTER (WHERE receipt_confirmed_at IS NOT NULL
    AND (receipt_confirmed_amount IS NULL OR platform_fee IS NULL)) = 0
  THEN coalesce(sum(platform_fee) FILTER (WHERE receipt_confirmed_at IS NOT NULL), 0)::text
END AS "collectedPlatformFee"`;
