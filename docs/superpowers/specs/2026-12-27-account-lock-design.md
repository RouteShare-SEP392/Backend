# Account lock design

Status: business rules confirmed by the user on 2026-12-27. Items marked *implementation choice* were not discussed beforehand.

## Rules

- Only an admin can lock an account, with a reason of 5 to 500 characters. Admin accounts cannot be locked.
- An account with unfinished work is not locked. It enters `PENDING` ("Chờ khoá"): existing trips and bookings finish, but it cannot publish trips, book seats, or accept passengers. New bookings on its published trips are refused without telling the passenger why.
- Unfinished work means a `PUBLISHED`/`IN_PROGRESS` trip as driver, or a `PENDING`/`CONFIRMED` booking on such a trip as passenger.
- *Implementation choice:* a finalized fare that is neither confirmed nor reported unpaid also delays the lock, for at most 24 hours after drop-off, so both sides can settle it.
- A locked account can sign in, read the reason, read its wallet, withdraw to a bank account saved before the lock, read notifications and contact support. Every other operation is denied.
- An admin can cancel a pending lock or unlock a locked account, with a reason.

This is separate from `driver_profiles.suspended_until`, which only suspends publishing for a fixed time.

## Design

- `account_locks` stores one row per request: `PENDING -> LOCKED -> UNLOCKED`, or `PENDING -> CANCELLED`. A partial unique index allows one open row per user. `users.status` becomes `SUSPENDED` only when the lock takes effect.
- `GqlJwtGuard` reloads the user on every request and denies `SUSPENDED` accounts with code `ACCOUNT_LOCKED`, unless the operation has `@AllowLockedAccount()`. New operations are therefore denied by default.
- Trip publication and booking writers take a shared advisory lock per account and check for an open lock (code `ACCOUNT_LOCK_REQUESTED`). Admin changes take it exclusively, so a trip cannot be published while a lock is being decided.
- `AccountLockSettler` scans every 30 seconds and locks accounts whose work is done.
- Each transition persists an inbox notification and push intent in the same transaction. Push text omits the reason.

## Rollout

Apply migration `1795161645000-CreateAccountLocks` before starting the new version. Trip publication and booking read `account_locks` and fail without it.
