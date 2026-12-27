import { walletReconciliationCode } from '../wallets/wallet-reconciliation-code';

/** Wallet movements an admin can reconcile. Shared by the audit screen and the work queue so both agree. */
export const WALLET_AUDIT_ENTRIES = `
      SELECT t.id::text, t.driver_id, 'TOPUP' AS kind,
        CASE WHEN t.credited_at IS NOT NULL THEN 'CREDITED'
          ELSE COALESCE(t.provider_status, CASE WHEN t.payment_link_id IS NULL
            AND t.created_at < now() - interval '30 seconds' THEN 'CHECKOUT_UNAVAILABLE'
            ELSE 'PENDING_PAYMENT' END) END AS status,
        t.amount_vnd::text AS amount, t.order_code::text AS reference, t.created_at,
        ${walletReconciliationCode('NV', 't')} AS code, NULL::timestamptz AS refunded_at,
        'NV-' || t.order_code::text AS legacy_code
      FROM driver_wallet_topups t
      UNION ALL
      SELECT t.id::text || ':' || x.provider_reference, t.driver_id, 'TOPUP_TRANSFER', x.status,
        x.amount_vnd::text, x.provider_reference, x.recorded_at, ${walletReconciliationCode('NV', 't')}, NULL::timestamptz,
        'NV-' || t.order_code::text
      FROM driver_wallet_topup_transfers x JOIN driver_wallet_topups t ON t.id=x.topup_id
      WHERE x.status='RECONCILIATION'
      UNION ALL
      SELECT w.id::text, w.driver_id, 'WITHDRAWAL', w.status, w.amount_vnd::text,
        w.id::text, w.created_at, ${walletReconciliationCode('RV', 'w')}, j.created_at, 'RV-' || w.id::text
      FROM driver_wallet_withdrawals w LEFT JOIN driver_wallet_journal j ON j.driver_id=w.driver_id
        AND j.operation_id='withdrawal-settle:' || w.id::text
        AND j.available_delta_vnd=w.amount_vnd AND j.held_delta_vnd=-w.amount_vnd
      UNION ALL
      SELECT j.operation_id, j.driver_id, 'LEGACY_TRANSFER', 'CREDITED', j.available_delta_vnd::text,
        substr(l.note, length('LEGACY_WALLET_TRANSFER:') + 1), j.created_at,
        'CV-' || l.id::text, NULL::timestamptz, NULL::text
      FROM driver_fee_ledger l JOIN driver_wallet_journal j
        ON j.driver_id=l.driver_id AND j.operation_id='legacy-transfer:' || l.id::text`;

/** Predicate over WALLET_AUDIT_ENTRIES rows that still need a person to look at them. */
export const WALLET_AUDIT_EXCEPTION = `(status IN ('RECONCILIATION','CHECKOUT_UNAVAILABLE')
  OR (kind='WITHDRAWAL' AND (status IN ('QUEUED','PROCESSING') OR (status='FAILED' AND refunded_at IS NULL))))`;
