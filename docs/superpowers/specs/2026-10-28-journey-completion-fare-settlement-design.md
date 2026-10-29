# Journey completion, per-booking fares and direct receipt confirmation

Date: 2026-10-28
Status: Written design approved by the user on 2026-10-28 after clarification of uncollected receipts and confirmation placement. Implementation plan prepared for review; no product implementation or commit authorized.
Scope: Backend and Frontend-mobile on `feat/journey-completion-fare-settlement`.

## Intent

Let each passenger see their official fare when the driver confirms dropoff, and let the driver acknowledge receipt with one action. Complete the operational journey without making passenger collection or future platform-fee remittance a prerequisite. Preserve transparent interval-based cost sharing, including the explicitly approved exception for voluntary early dropoff.

Product copy is short Vietnamese. Agent/design prose is English. This document consolidates the latest decisions and supersedes earlier contradictory payment-before-ALIGHT proposals in master context.

## Approaches

Selected by the user: extend existing active-trip operations and fare calculation, adding minimal direct-receipt recording within the modular monolith. Keep GraphQL resolvers thin, services in their owning modules, PostgreSQL transactions and existing notification inbox/outbox delivery.

Considered: build a complete payment/provider and settlement subsystem now. This adds provider callbacks, reconciliation, refunds and driver-remittance workflows before they are needed. It is outside the user's current scope. MoMo/VNPay are possible future integrations, not selected providers.

Considered earlier: finalize every booking only when the entire driver trip completes. Existing runtime follows this model; it cannot show an official fare when a passenger leaves hours before the driver reaches the destination. The user selected per-booking finalization instead.

## Scope and anti-goals

Include ordinary dropoff, fare finalization, driver-confirmed receipt, passenger notification, zero-payable bookings, voluntary early dropoff and its interval coverage, breakdown termination, unpaid receipts after completion and completed-trip summaries.

Exclude provider integration, passenger demo-payment buttons, internal wallets/escrow, platform-fee collection/remittance screens, weekly invoices/reminders/restrictions, automatic debt penalties, partial-group boarding/alighting, automatic fare refunds and generic dispute-management tooling. Existing booked party size remains fixed; whole bookings board/alight together.

Future weekly remittance direction remains recorded but is not a delivery requirement. No new editable setting is introduced by this design. Continue using the snapshotted platform-fee policy and existing active-operation GPS settings.

Failure conditions: ALIGHT inferred from GPS or payment; payment inferred from ALIGHT; repricing finalized bookings; charging the same shared interval twice; claiming cash collected merely because a receivable exists; exposing vehicle GPS after ALIGHT; indefinitely keeping a finished trip active because money remains uncollected.

## Current runtime and affected components

- `BookingOperationService.alight` checks owner driver, BOARD, ordered dropoff and GPS, writes ALIGHT, creates a passenger review invitation and persists notifications. It does not finalize the fare.
- `FinalizedFareService.finalize` currently prices an entire trip from CONFIRMED bookings with BOARD and ALIGHT, writes segment amounts and completes bookings. Its current status filters cannot simply be reused after per-booking completion.
- `TripJourneyOperationService.complete` validates the remaining destination and no unresolved passengers, then calls whole-trip fare finalization. Replace that pricing responsibility with validation/aggregation of already finalized booking outcomes.
- `allocateIntervalCents` provides deterministic integer monetary allocation and existing rounding behavior. Reuse this behavior; never calculate payable amounts in floating-point frontend code.
- Mobile `DriverJourneyActions` currently confirms ALIGHT and refreshes the active view. Extend it and existing detail/history data rather than create a second active-trip navigation stack.
- Booking currently has fare totals and status but no direct-receipt fields. Payment data needs an additive migration and authorized projections; do not assume the conceptual payment ERD is implemented.

## Confirmed ordinary flow

1. Driver selects the next booking and confirms "Trả khách" while stopped near its correct saved-route occurrence.
2. One server transaction records ALIGHT, finalizes that booking's fare, persists notification inbox/outbox rows and the review invitation. Set the booking operational result to COMPLETED and its fare to FINALIZED. The trip can remain IN_PROGRESS.
3. Passenger receives "Đã đến điểm trả" and the amount, for example "Cần trả: 120.000đ". Persist the same short amount/body used by push, retaining required segment/date/time/seats context in notification detail.
4. Stop this booking's tracking immediately on authoritative ALIGHT, including direct location APIs/cache reads. Passenger review eligibility still follows ALIGHT, independent of payment.
5. Driver sees the finalized amount and confirms "Đã thanh toán" only after actual receipt. This writes a receipt acknowledgment, not another ALIGHT.
6. Passenger sees the updated payment state. No passenger-side demo confirmation is offered.

A positive finalized fare initially remains "Chưa thu". Receipt acknowledgment changes the driver-facing display to "Đã thu". Driver confirmation is evidence of acknowledged direct receipt, not independent bank-provider verification.

The amount and acknowledgment remain accessible in booking/trip detail after leaving the active screen. Receipt confirmation after trip completion is allowed and must not reactivate the trip or GPS. Confirmed placement: show the owner-driver action "Đã thanh toán" next to the "Chưa thu" amount, both in the immediate dropoff surface and trip detail. Successful confirmation shows "Đã thu" to the driver and "Đã thanh toán" to the passenger, records server acknowledgment time and preserves the finalized amount and completed-trip state.

## Independent state dimensions

| Dimension | Source of truth | Meaning |
| --- | --- | --- |
| Boarding/alighting | PostgreSQL operation events | Who actually traveled and when access ends |
| Booking lifecycle | Existing BookingStatus | Booking operational result, independent of receipt |
| Fare | Existing ESTIMATED/FINALIZED plus persisted amounts | Official obligation, immutable after finalization |
| Direct receipt | Separate acknowledgment data | Whether the owner driver confirmed receiving the full finalized payable |
| Exemption/no payment required | Explicit reason | No funds required, distinct from receipt |
| Trip lifecycle | Existing TripStatus and interruption reason | Whether the whole journey continues or has terminated |

Author's proposed minimal representation: persist receipt actor/time against a booking and its immutable finalized amount, plus an explicit no-payment-required/exemption reason. No provider payment object, fabricated transaction or wallet balance is needed for this slice. Exact entity/column names are left to the implementation plan.

Positive fare without a receipt stays uncollected even if the driver reports nonpayment. Reporting cannot itself erase the amount or establish passenger fault. Initial confirmation acknowledges full receipt only; split tenders/partial-receipt accounting are out of scope and must not be silently reported as fully paid.

## Interval fare model

Published route legs and booking intervals remain fixed. Do not edit published stops to represent boarding, early dropoff or interrupted travel. Validate operational positions against saved route leg IDs/fractions, preserving repeated route occurrences.

The driver rate is the entire passenger-shared cost per km, excluding the driver's own contribution. For an elementary saved-route interval:

`shared_cost = saved_interval_distance_km * published_rate`

Without prior early-dropoff coverage, allocate that cost among actual onboard booking seats. PENDING and approved-but-not-boarded bookings never enter the actual denominator. BOARD changes sharing only from that boarding position forward; it never rewrites an earlier interval. Physical ALIGHT ends physical occupancy. At a shared boundary, alighting precedes boarding.

Persist interval provenance sufficient to reconstruct occupancy, coverage and assigned amounts. Finalizing one booking must not remove its historical BOARD/ALIGHT participation when calculating another booking. Do not filter historical participants solely by current CONFIRMED status.

Empty intervals without a retained early-dropoff obligation incur no passenger charge. An interval financially covered by a voluntary early-dropoff booking may have no physical passenger; that obligation is the approved exception, not fabricated physical occupancy.

## Voluntary early dropoff

Confirmed policy:

- Either party may initiate. Passenger explicitly accepts the point, total and retained obligation through the originally booked destination. Driver confirms actual exit; do not classify forced dropoff as voluntary.
- Store actual position/time/reason separately from the original booked endpoints. A booking's entire fixed party exits together.
- Finalize the traveled portion from actual historical participants. For the remaining booked portion, use only already BOARD-verified bookings and their relevant booked intervals known at acceptance; exclude future unboarded pickups.
- Preserve the finalized total after subsequent boarding, absence or cancellation. No later refund or top-up merely because participation changes.
- The early-finalized obligation on each remaining interval offsets that interval's shared cost. Later boarded passengers split only uncovered cost, potentially zero.
- Coverage exists even when the original obligation has not yet been collected. Keep collection against that original passenger; never withdraw coverage because of nonpayment or transfer the debt to later passengers.

Author's proposed computation for review: partition at saved leg boundaries and every relevant BOARD/ALIGHT/early-coverage boundary. Subtract already committed early-dropoff coverage from an interval's base shared cost once. On a future interval, allocate the residual among the exiting booking and other currently boarded bookings whose original intervals overlap it, weighted by fixed seats. Persist only the exiting booking's finalized commitment; other bookings' future shares remain estimates. As actual operations advance, accrue the remaining uncovered physical cost using actual onboard seats. Historical ordinary fare assignments are not future coverage and must not be subtracted a second time.

Trip serialization orders multiple early-finalizations. Before accepting another early departure, account for earlier commitments; preserve the interval cap and never allocate a negative residual. Identical retry cannot create another commitment. Keep contributor booking IDs and exact interval bounds for audit.

Author's consent mechanics: bind acceptance to a server quote revision covering point, amount and relevant allocation inputs. If a concurrent operation changes them before final acceptance, reject stale consent and request reconfirmation. The consent is not a payment confirmation. Missing consent/connectivity does not create voluntary exit evidence. Offline/safety reports require later verification; no driver bypass is introduced.

## Examples

Amounts below exclude discounts and use a 10% fee snapshot where shown.

| Situation | Result |
| --- | --- |
| Two actual one-seat passengers travel the same 100.000đ interval | Each owes 50.000đ |
| A second passenger boards only at C | They share from C; earlier intervals stay unchanged |
| X leaves early and accepts 100.000đ obligation for C-D; Y later boards C-D | X stays at 100.000đ; Y owes 0đ on C-D |
| X has not paid that finalized 100.000đ | Y still owes 0đ; X remains "Chưa thu" |
| X covers C-D, Y travels C-E | C-D may be zero; Y shares D-E normally |
| Early obligations cover 40.000đ of a 100.000đ interval and two one-seat bookings physically travel it | Those bookings split the residual 60.000đ, 30.000đ each |
| Finalized base fare is 120.000đ, no discount, fee snapshot 10% | Passenger owes 120.000đ; fee 12.000đ; driver earnings 108.000đ |

## Discounts, platform fee and zero fares

Retain the published fee snapshot; do not add a fee on top of the passenger payable. Existing wishlist discount is driver-funded. Preserve existing rounding and formulas:

`discount = assigned_base * booking_discount_percent / 100`

`payable = assigned_base - discount`

`platform_fee = assigned_base * trip_fee_snapshot / 100`

`driver_earnings = payable - platform_fee`

Author's allocation decision for approval: interval coverage is based on assigned base cost before driver-funded discounts and fee deduction. A driver discount does not transfer extra expense to other passengers. This preserves existing discount ownership. Fee remittance remains deferred; showing a fee never means it has been collected.

A fully coverage-funded booking has assigned base, payable and additional fee of zero. Show "Không cần thanh toán"; do not create a receipt/provider transaction. Actual driver-confirmed ALIGHT is still required. For partial coverage, fee applies only to this booking's newly assigned uncovered base cost. Never apply the fee again to covered base borne by another booking.

## Vehicle breakdown and interruption

When breakdown makes continuation impossible, use a distinct terminal interruption action with recorded reason/location/time. Do not classify it as successful trip completion, voluntary early departure or automatic driver fault.

- Currently onboard bookings are exempt from the entire booking fare, including the traveled portion. Mark no-payment-required with an interruption reason, not "Đã thu". Author's proposed accounting: their waived payable/base/fee/earnings are zero; the driver absorbs the exempted service rather than silently shifting it to other bookings.
- Unboarded bookings close with no trip fare and an interruption reason.
- Previously alighted and paid bookings remain unchanged, including retained early-dropoff obligations. Do not initiate refunds for their untraveled remaining route.
- Revoke all trip tracking and terminalize pending operations. Persist notifications with state; push remains best effort. Do not fabricate normal ALIGHT or create a normal journey-review entitlement solely from interruption.
- Preserve completed bookings/reviews and uncollected receivables according to the scope decision below. No temporary repair/resumption workflow is included in this terminal action; temporary waiting remains a separate situation.

Use existing TripStatus.CANCELLED plus an explicit interruption cause rather than inventing a successful COMPLETED trip for a breakdown; exact reason names belong to the owning modules. Booking enums remain operational and separate from payment.

Confirmed 28/10/2026: a booking already ALIGHTed and finalized but still "Chưa thu" when breakdown occurs later retains its receivable. Its service ended before breakdown; preserve its finalized obligation just as for already-alighted paid bookings. Apply the waiver only to passengers physically onboard when terminal interruption is recorded. A forgotten receipt acknowledgment must not waive an existing fare.

## Whole-trip completion and concise UI

Retain existing destination/ordered-itinerary/GPS preconditions for ordinary completion. Do not relax them merely because the last passenger left; changing the completion location was not requested.

Completion verifies resolved operational work and finalized fares, expires leftover PENDING requests under existing rules and aggregates stored booking results. It never runs an allocator over finalized bookings again. A dropped-off booking with "Chưa thu" does not block trip completion. No fee-remittance check is added.

Driver summary uses compact labels: "Đã thu", "Chưa thu", "Phí nền tảng", "Thu nhập". Gross receipts include only acknowledged positive payments; estimated/finalized earnings and cash actually held must not be conflated. A zero/waived booking is not a cash receipt. Do not expose "Còn nộp" as an actionable remittance flow in this slice.

Passenger detail emphasizes finalized payable/payment status. The dropoff notification must remain visible without push through persisted inbox/detail data. Prefer the fare notification first and preserve the review invitation for an appropriate foreground moment; do not stack competing automatic dialogs or discard an open review draft.

Author's presentation choice: extend existing active-trip/detail surfaces and lightweight dialogs rather than build a separate checkout screen. The actual layout remains reviewable during implementation; this document does not claim a visual prototype has been approved.

## Transaction, authorization and recovery requirements

- Derive actor from verified JWT. Only the owner driver may ALIGHT or confirm receipt. Passenger consent and passenger read access are booking-owner scoped. Other passengers cannot inspect one another's receipts/identities through coverage data.
- Lock trip first, then affected booking rows in stable order. BOARD, ALIGHT, early consent acceptance, coverage writes, interruption and completion use that shared serialization boundary.
- Normal ALIGHT, final fare/interval records, booking result, review invitation and notification inbox/outbox persist atomically. Failed calculation rolls back the whole application operation; no partial FINALIZED booking with missing authoritative ALIGHT.
- Receipt acknowledgment checks finalized positive payable and actual ALIGHT, records actor/time once, and is idempotent. Do not require IN_PROGRESS to acknowledge receipt after completion. A retry returns the persisted result and never duplicates notices.
- A zero/waived booking rejects an attempt to fabricate a positive payment receipt. Changing a completed receipt is not a generic edit; correction/dispute workflows are deferred.
- Idempotency/uniqueness must cover ALIGHT, interval commitments, receipt and interruption notifications. A client timeout triggers refetch of authoritative state, not local success or double collection.
- Refetch Apollo on focused/foreground detail and relevant push. No empty-list polling, new unbounded payment polling or restored GPS access after termination.
- Offline operations do not become official locally. Show a brief retry state and preserve inputs; server remains authoritative. Physical safety is never dependent on successful network confirmation. Missing exit evidence/GPS requires a verification path, not invented positions or removal of authorization checks.
- Use fixed saved geometry/provenance and batched historical event/interval reads, not N+1 per booking or routing-provider requests. Keep bounded work under trip locks and never call a payment provider inside a PostgreSQL transaction.

## Data, migration and deployment boundary

Additive migration is required for direct-receipt evidence, exceptional exit/consent evidence and per-interval early obligations/allocation provenance. Keep amounts as exact numeric/integer units using existing precision and deterministic allocation, not JS floating-point totals. Preserve finalized amounts plus receipt/waiver distinctions.

Historical finalized bookings without receipt evidence remain collection-unknown, not backfilled as paid. Do not reprice legacy finalized bookings. Roll out the migration before upgraded writers/mobile; avoid mixed old/new writers where old whole-trip finalization could overwrite per-booking amounts. Existing in-progress legacy journeys need an explicit rollout guard or compatible handling in the plan; do not silently apply a new consent/coverage policy to old events.

No remote/cloud migration, server restart, commit or deployment is authorized by this design task. Native two-device acceptance remains necessary before real use.

## Verification required before completion claims

Focused backend regression checks:

- Ordinary ALIGHT finalizes immediately and notifies both roles with the passenger amount; retry and rollback do not duplicate state/notices.
- Historical occupancy survives another booking reaching COMPLETED. Later boarding never changes earlier interval charges or finalized fares.
- Fixed seats, non-overlapping routes, same-boundary alighting-before-boarding, empty intervals and route-loop occurrences remain correct.
- Early commitments, sequential/multiple early exits, partial/full coverage and unpaid coverage conserve interval base cost without double charging, negative residual or retroactive redistribution.
- Consent binds to exact point/amount/revision; owner/role attacks, stale consent and concurrent BOARD/ALIGHT/interruption fail safely.
- Discount and fee snapshots, rounding, base-cost coverage and zero receipts follow the documented formulas.
- Breakdown exempts onboard bookings without falsifying receipt, preserves prior results according to the confirmed already-alighted receivable rule, and revokes GPS on every read path.
- Trip completion accepts uncollected dropped-off fares, preserves snapshots and permits later owner-driver receipt acknowledgment without duplicate ALIGHT or review invitations.

Focused mobile/native acceptance: driver dropoff updates the passenger notification/amount, tracking stops, no passenger demo button, driver receipt works in active and historical detail, zero amount is clear, retries/foreground refresh recover, amount notification does not fight review drafts, early consent and breakdown work across two emulators. Typecheck/lint and relevant regression tests only; no remote PostgreSQL suite.

## Decisions left to the builder

Exact service/entity/DTO names, small component boundaries, index names, query batching and migration shape are implementation choices within these constraints. Author proposals above (receipt metadata, interval algorithm, base-cost coverage, stale-consent guard, zero waived accounting and lightweight surfaces) require review with the design, not attribution as separate user decisions.

Inline builder review is complete; the material question about previously alighted uncollected bookings was answered by the user and incorporated. No unresolved business gate is identified within this slice; deferred correction/dispute tooling and partial payments remain explicit non-goals rather than silent implementation assumptions. No product work or implementation plan until the written design is approved. Next step after approval: writing-plans; do not commit without separate authorization.
