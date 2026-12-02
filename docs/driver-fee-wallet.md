# Driver platform fee balance

Local rollout only until approved. Apply the additive migration before backend deployment. Migration leaves collection disabled. To enable in an approved environment, configure `DRIVER_FEE_BANK_NAME`, `DRIVER_FEE_ACCOUNT_NUMBER`, `DRIVER_FEE_ACCOUNT_HOLDER` for a RouteShare-owned account, and explicitly set `DRIVER_FEE_ALLOW_ACTIVATION=true`. Then an Admin activates mode 0 or 1. Configure the account and refund/exception process before accepting funds; never use a driver's VietQR account for fee deposits.

The app displays the monthly replenishment target and low balance in Account. A top-up request snapshots its destination and shows a transfer reference. Admin checks the destination, amount, reference and bank transaction ID against the actual statement before crediting the ledger. A request or screenshot alone is not evidence of receipt. There is no transfer execution or provider callback.

One pending request per driver. This version has no automated reminders, provider reconciliation, cancellation or refunds. Use only local acceptance until those operational policies and test coverage are agreed. Reviews should cover signer/roles, double submission, reconciliation, overdraw on existing trips, and both single/recurring publication paths; never test these on production bookings.
