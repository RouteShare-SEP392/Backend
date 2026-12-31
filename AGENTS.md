# RouteShare Backend - Agent Rules

- Assistant account reads reuse existing owner authorization. Return ordinary data in chat and sensitive summaries with links to protected screens.
- In-chat driver publication is limited to single trips. Confirm a complete route preview explicitly and reconcile retries to the same persisted trip.

- Assistant history and upcoming reads require explicit consent and default to both owned driver trips and passenger bookings. A requested role limits the query and cards to that role.

- NestJS owns assistant dialogue, Redis sessions, JWT-scoped reads and durable confirmation. FastAPI provides stateless internal Vietnamese interpretation. See the workspace AI assistant design.
- Reminder-mode recurring publication keeps the Friday 18:00 Vietnam-time driver reminder and adds an independent reminder after the last published trip is completed if the same template has no upcoming published trip. Keep the Sunday missing-date check.

- For approved recurring enrollments, passengers may request weekday changes within the driver template through the enrollment card menu. Keep one pending revision per enrollment and preserve the approved weekdays until the owner driver approves the latest revision. Rejection preserves the approved schedule. Approval applies the selected weekdays to future booking work, evaluates eligible already-published trips for newly added weekdays under the existing booking mode, and preserves bookings already created. An empty weekday selection uses the separate stop action.

- Passenger wallet history must distinguish booked fare from the change in available balance. Show the amount used from the hold and the recorded release as part of settlement. Driver history separates net wallet credits, cash receipts, and platform fees collected or outstanding.

## Scope and source of truth

- Keep AGENTS.md and master-context prose in English; keep agent instructions concise and preserve exact Vietnamese product strings as quoted examples. Store detailed business rules, formulas, UI flows, feature status, and examples in ROUTESHARE_MASTER_CONTEXT.md or existing design documents; do not append a feature diary here.
- Before architecture, database, API, business logic, or implementation decisions, consult the relevant sections of [ROUTESHARE_MASTER_CONTEXT.md](./ROUTESHARE_MASTER_CONTEXT.md). Confirm business changes with the user and update the master context immediately.
- Persist confirmed durable constraints in the workspace/root and affected repository AGENTS.md and master context, including Backend when applicable. Keep instruction summaries brief; do not duplicate full specifications.
- RouteShare shares costs on existing private trips with spare seats. Passengers pay only for their traveled segments. The platform fee is added to the booking base before applying the driver-funded discount.
- The driver-entered rate is the total passenger share per km, excluding the driver's own cost. Divide each segment's shared cost among actual passengers, excluding the driver and absent passengers. Empty segments incur no passenger charge.

## Working agreement

- Runtime UI and services must not fabricate trips, bookings, messages, personal places/contacts, balances, fares, upload URLs or successful provider actions. Use real API/user-entered data or explicit unavailable/empty states. Approved exceptions: retain local frequent-route presets and prefilled search endpoints; these are not published trips or bookings. Unit-test doubles belong only to tests. SOS currently offers dialer assistance only; no simulated SMS, recording or admin alert. Unconfigured storage rejects upload/read requests instead of returning mock URLs.

- For new features and changes to business rules, databases, APIs or architecture, use Superpowers `brainstorming` to clarify requirements and edge cases. Write the spec in `docs/superpowers/specs/` and obtain user approval. Then use `writing-plans` to write the implementation plan in `docs/superpowers/plans/` and obtain user approval before coding.
- Execute approved plans inline with `executing-plans`. Use `test-driven-development` for business logic and regressions and `verification-before-completion` before claiming success. Do not spawn subagents or commit specs, plans or code without explicit user authorization.
- Use `systematic-debugging` before fixing complex bugs. Minor UI tweaks, copy edits and simple fixes may proceed directly when outside the scope requiring a spec and plan.
- Read only the files and context relevant to the request.
- Use YAGNI, DRY, and KISS. Explain meaningful benefits, costs, alternatives, and delivery risks.
- Preserve unrelated work. Use feat/* branches for planned features and natural English Conventional Commit messages. Split commits by verifiable feature, including its focused tests; do not bundle fare finalization, receipt collection, early dropoff and breakdown into one feature commit. Explain dependencies/merge order.
- Prepare and test changes for user review. Design/plan approval does not authorize commits. Commit, push, merge, amend, or squash only when explicitly authorized for that work.
- The user runs FE/BE. Stop only servers/watchers started by the agent when no longer needed; verify ownership before stopping a process.
- Keep backend tests lean: retain tests for critical behavior and regressions; remove redundant demos and expensive acceptance tests without unique value. Do not maintain a separate messaging test Compose stack.
- Run focused checks. Do not run suites against remote Azure PostgreSQL for small changes. Test matching, cost allocation, state transitions, and authorization before claiming completion; use broader checks for major workflows or production changes.
- Review security/state flaws, concurrency, performance, and maintainability. Report actionable findings as Critical/Important/Minor with precise file/line, impact, and remedy; also identify sound patterns.
- If .codegraph/ exists, use CodeGraph before text search to locate/understand code. Otherwise skip it; do not index automatically.

## Backend architecture and security

- Deploy the GHCR digest published by protected-main CI through GitHub Actions and SSM. EC2 uses host-installed Compose and Nginx configuration under /etc/routeshare and reads runtime secrets from Parameter Store using its instance role. See deploy/README.md.
- Deploy the AI assistant by digest with a separate Compose project on the Backend network, using the shared EC2 deployment lock. Keep provider secrets in the assistant runtime parameter and restore the last healthy release after a failed update or reboot. See deploy/SETUP.md.

- Keep module services and their unit tests in `src/modules/<module>/services/`; keep queue processors in `queues/`.
- Use a NestJS/GraphQL code-first modular monolith with TypeORM/PostgreSQL/PostGIS. Keep resolvers thin; business logic belongs in services/domain engines.
- Keep core/events for meaningful business milestones; notification delivery may be called directly from its owning BullMQ job. Never emit events for pure CRUD. Do not introduce microservices or Kafka; retain Redis for OTP and BullMQ for lifecycle/notification recovery.
- RabbitMQ is not a mandatory project objective. The approved target for booking and trip notifications is transactional PostgreSQL inbox plus push outbox, dispatched by API-hosted BullMQ workers. Business writers persist inbox/outbox in their owning transaction; apply the additive migration before upgraded writers run and reconcile retained legacy queue failures before cutover.
- Trip lifecycle BullMQ jobs use the shared notification delivery service directly; retain core/events. Persist trip inbox rows before best-effort push.
- Every booking state change notifies both passenger and driver in-app, including the actor; phone push is best effort.
- Before planned pickup, passengers may cancel PENDING/CONFIRMED bookings; drivers may reject PENDING or cancel CONFIRMED bookings. Post-boarding cancellation is a separate workflow.
- Booking creation uses a passenger-scoped clientRequestId for idempotency; identical retries return the existing booking and conflicting reuse fails.
- Keep business statuses and notification work types in their owning modules; reuse BookingStatus and BOOKING_EVENTS instead of duplicating strings.
- Driver and vehicle verification submission/review use direct synchronous service calls; do not emit KYC approval/rejection events.
- Preserve driver approval when an extra document is rejected but the approved identity card and license still qualify; KYC cannot undo a driver-rights revocation.
- Require a compatible approved license when creating a vehicle; motorcycle capacity includes the driver.
- Derive user ownership from verified JWT @CurrentUser(), never client userId. Authenticate before role checks; roles are ADMIN/USER, with driver eligibility derived from approved profiles/verifications.
- Authentication is native NestJS/Passport JWT, without Clerk. Phone is unique and required; SMS OTP lives in Redis for 5 minutes. Use bcrypt with minimum 8 characters; do not add arbitrary password complexity.
- Validate required environment variables at startup and fail fast. Use whitelist, forbidNonWhitelisted, and transform in the global validation pipe.
- Mask internal/SQL/third-party errors in GraphQL. All user-facing labels/messages/errors are Vietnamese. Protect KYC, document numbers, media URLs, and GPS with ownership/admin checks; follow the master context's Profile and KYC media security section.
- Disable production schema synchronization; use TypeORM migrations. Use batched relations/DataLoader to avoid N+1 queries, structured logs with correlation/timing, Terminus health checks, and a multi-stage non-root Docker image.

## Booking, lifecycle, and data integrity

- Manual PENDING requests expire at the passenger's planned pickup time. Check the deadline under locks when confirming; enqueue notifications after the expiry commit. See master context.

- Use fixed `trip_legs` aligned with published `trip_route_legs`; `booking_segments` stores partial route intervals. Passenger pickup/dropoff points do not modify published `trip_stops`. Along-route search checks ordered positions, ETA, and the minimum seats across the interval.
- Only `CONFIRMED` bookings reserve seats; manual `PENDING` requests do not. Recheck every leg under the trip lock when confirming. Drivers confirm whole-booking boarding/alighting without count input; derive actual passengers from events and the fixed booked seat count. Persist finalized segment amounts; see master context.
- After confirmation, reject pending requests that no longer fit on their full route interval under the same trip lock, with `SEATS_UNAVAILABLE` reason and notifications after commit; keep non-overlapping requests pending.
- Driver rejection accepts a short optional explanation (FE offers three editable suggestions); EXPIRED needs no driver input. This booking phase reviews requests inside a PUBLISHED trip's detail; live navigation and IN_PROGRESS booking remain separate.

- Reserve seats transactionally with a pessimistic trip write lock. Enforce capacity on every overlapping leg; keep trip, booking, and payment state machines separate and use their actual code enums/master context.
- Trip creation must reject driver/vehicle schedule overlaps with the 30-minute buffer.
- Passenger-history search personalization is excluded from this release; AI-based ranking remains a proposal pending approval. Preserve explicit search constraints and interval seat checks.
- Search in PostGIS using ST_DWithin on trip_route_legs.geometry::geography, ordered route positions, and interpolated pickup time windows. Do not filter whole trip lists in Node.js; the search radius ceiling is 5 km, with the default supplied by system settings.
- Search returns one seat-qualified match per trip; preserve alternative passage pairs until capacity is checked.
- Authenticated passenger search excludes owned trips and trips with an active booking for that passenger; a recurring enrollment alone is not a booking. General search must not suggest reverse-facing snapped pairs.
- Trip transitions emit stakeholder notifications after commit, including driver expiry and driver/passenger cancellation notices with suggested alternatives.
- Trip state and violation writes share a transaction. Lock driver profiles and deduplicate strikes by trip/type; strike three revokes driver approval until admin review.
- At departure + 15 minutes, expire trips without CONFIRMED passengers; otherwise atomically cancel trip/bookings and record driver no-show. Persist both parties' inbox notifications with state; push after commit. Recover overdue published trips through BullMQ. Never claim an unperformed refund.
- Register push tokens with atomic upsert and reassign on account changes. Logout removes only the current user's token; batch multicast and prune stale/unregistered tokens.

- Driver capacity is displayed by partial route intervals from CONFIRMED bookings; published-trip summaries show offered seats rather than a fixed remaining-seat counter.
- Group nearby dropoffs only in completed driver seat history. Preserve saved stops and capacity enforcement.

- Booking approval mode is selected when publishing; do not expose post-publication mode changes or a booking-closure control.

## Configuration and itinerary contracts

- Recurring batches select exactly one nearest occurrence per chosen weekday in Vietnam time: include today only if its departure meets the configured minimum lead; otherwise use the same weekday next week. Never include both dates for one weekday or roll schedule conflicts forward. Server previews and transactional publication revalidate selected dates; expired previews require review, not silent substitution.
- Recurring previews exclude driver/vehicle conflicts without changing existing trips or template weekdays; a newly conflicting selected date blocks the entire submission for review. Templates persist across explicitly confirmed rolling batches; never auto-publish the next week. Template mutations use owner-scoped request IDs and transactional immutable change evidence.

- Publishing/search allow today plus the next seven Vietnam calendar days (through today + 7); recurring publication selects one nearest eligible date per chosen weekday, including today when its time meets the configured lead. See the master context.
- BE owns typed GraphQL configuration fields, internal setting keys, defaults, and validation. Missing rows use defaults; invalid values/database errors fail visibly. Admin writes require authorization and a transaction; new policy never rewrites posted prices/schedules.
- Maintain `docs/system-settings-catalog.md` as the handoff checklist for implemented and planned server-owned configuration; update it when a feature introduces or consumes a setting.
- Rest stops are optional itinerary milestones, not an exclusive pickup/dropoff list. Automatic approval applies to every otherwise-eligible booking; manual approval lets the driver preview and decide. Drivers remain responsible for safe/legal stopping.
- Validate all rest stops against the fixed, owner-bound A-B baseline and server policy. A configured distance of 0 disables the corridor. Use the actual route through stops for ETA; preserve selected departures and reject invalid schedules instead of silently shifting times. Do not add itinerary content after publication.
- Show scheduled rests affecting the passenger's segment with arrival/departure times. Saved ETA includes waits exactly once; it is an estimate, not a guaranteed real arrival. Consult the master context for limits, formulas, and the distinction between planned rests and passenger stops.
- Booking preview segment geometry is cut from saved route legs using matched leg IDs/fractions; full published route viewing is allowed. Live vehicle tracking remains separate.
- trip_route_legs stores travel metadata and does not replace booking_segments or reservation state. Do not claim along-route booking/matching is complete merely because rest-stop creation or display works.

- Driver maps show all CONFIRMED passenger pickup/dropoff points through owner-authorized data, independently of list pagination; reuse saved route geometry.

- After booking creation, clear search/review history and keep Home directly below booking detail. Reuse signed avatar/vehicle-photo URLs; push the persisted notification title/body.

- Booking push/inbox content identifies the passenger segment, Vietnam pickup date/time and seats; use role-specific event titles and actual cancellation/rejection/expiry causes. Driver penalty notices state the persisted restriction/deadline.

- For the upcoming active-trip release, follow the confirmed active-trip section in master context: fixed booked-seat charging after code-verified boarding, separate appointment/live ETA, foreground tracking, pre-boarding cancellation, and reported absence without automatic fault. These design decisions supersede earlier conflicting summaries; implementation is development-gated pending native acceptance.
- Vehicle GPS access is limited to the owner driver and their CONFIRMED, not-yet-alighted passengers while the trip is active. Revoke on cancellation, reported absence, alighting or trip termination, including direct API/cache reads. PENDING passengers have no access.
- Boarding uses a booking-bound four-digit Redis code (leading zeroes allowed), separate from login OTP, with five failed guesses per five minutes. PostgreSQL BOARD is authoritative; invalidate access on terminal state, clean Redis after commit, and reissue to the passenger after Redis data loss without a driver bypass.

- Publishing suspension uses a blocking modal over the page; acknowledgment returns Home without requests. Coalesce eligibility checks with a 30-second cooldown; keep network retries separate and backend checks authoritative. See master context.

- Journey reviews target the booking holder per booking: passengers may review after verified ALIGHT; drivers review eligible boarded bookings individually after trip completion via one batch UI. Reviews are optional, require explicit stars, exclude canceled/absent bookings and must be authorized/deduplicated server-side. See master context; implementation is development-gated pending native acceptance.

- Platform fee defaults to 10% per booking through system settings; snapshot the rate when publishing and add the fee before applying the driver-funded discount. See master context.
- Driver active panels use a compact expandable sheet with visible pending-request count; passenger phone/avatar projection is owner-driver-only. Preserve shared map defaults; see master context.

- Booking appointments come from the accepted, server-validated pickup preview; search time and live ETA must never overwrite them. See master context.

- Active maps use validated saved-route progress: blue remaining relevant route, grey context/traveled route, vehicle arrow, and server-BOARD-driven passenger presentation. See master context.

- Live progress fractions must match saved PostGIS geometry fractions; resolve itinerary milestones by events, never GPS overshoot.

- PostgreSQL outbox plus BullMQ covers booking and trip lifecycle notices; use the approved design defaults in master context. Provider acceptance is not device delivery; notification-push is the sole runtime delivery queue; reconcile retained legacy jobs before cutover.

## Journey completion and collection

- Flow 6 requires authoritative BOARD/ALIGHT and COMPLETED bookings for v2; legacy CONFIRMED bookings remain eligible without rewriting historical fare inputs. Drivers also require Trip COMPLETED. Reviews never gate completion/payment or automatically change conduct eligibility. Keep journey continuation in Flow 5.

- For normal policy-versioned dropoff, use the published pickup/dropoff stops or the confirmed along-route points, never search addresses. Show one driver confirmation for ALIGHT and cash received using the server quote. Recheck cash due under lock and persist ALIGHT, final fare, receipt, fees and inbox atomically. Wallet-paid and zero fares need no cash confirmation. Preserve separate collection for outstanding fares and early exits.
- Preserve finalized fares and historical BOARD occupancy. Require receipt confirmation for payable finalized fares before completing a dropoff-settlement trip; never infer receipt or passenger fault from lifecycle status.
- Voluntary early exit requires passenger consent to the point/amount/retained booked-route obligation plus driver exit confirmation. Remaining-interval base obligations cover later passengers even if unpaid; charge only uncovered costs, possibly zero. Distinguish financial obligations from physical occupancy and receipts; see master context.
- Zero covered bookings require no receipt and add no duplicate platform fee. Breakdown waives onboard bookings only; preserve previously alighted finalized debts, including uncollected amounts, without automatic fault/refund.
- Keep app labels short. Driver fee-remittance and provider integrations are deferred; no wallet/escrow or overdue publishing restriction is included.
- Admin financial operations are read-only. Show persisted finalized fares, receipt confirmations and platform fees separately. Driver withdrawals, payout execution and provider integration are deferred.
- Admin verification queues use server pagination and count-only navigation badges. Load private documents on selection. Persist verification decisions and related state atomically, and reject stale decisions. Record effective system setting changes in the same transaction as the update.
- Direct VietQR is not a payment provider: snapshot the destination on first QR creation, preserve finalized fares, and accept transfer receipts only from the owner driver.
- Driver fee balances carry forward; target VND 100,000 monthly, debit recorded fees once per confirmed receipt, and apply mode 1 only to new publication when depleted. Do not hold passenger fares.
- Use the existing Admin platform-fee percentage and report actual receipts and ledger entries in Vietnam-time buckets.
- Snapshot payable rounding on new bookings. Round the base, fee, and discount for new bookings to whole VND and sum those values for the payable and receipt. Preserve prior booking policies and finalized settlements. Apply the additive rounding migration before deploying booking writers.
- Apply the additive settlement migration before upgraded writers; retain legacy behavior for existing versionless active trips. Native two-device acceptance remains required; do not imply the application/cloud DB was migrated.

- Rating visibility uses persisted per-role review counts, never ride counts. Batch counts per GraphQL request; keep missing counts distinct from zero and refresh rating data after review submission without polling.
- Conduct balances reset to 12 per role each Vietnam calendar month; preserve all decisions and never credit a prior-month reversal to the current month.

- Sent-review history is JWT-owner-only, read-only and cursor-paginated. Ratings of 1-2 stars require a trimmed written reason in both app and backend before any review write; preserve existing review eligibility and deduplication.

- Planned published-trip editing keeps vehicle, offered seats and the published per-km sharing rate fixed. Route changes or schedule changes beyond the configurable tolerance replace the trip and cancel affected bookings with typed reasons; see the master context before implementing.

- Planned recurring publication uses one immediate, all-or-nothing API submission to create all selected dates in each driver-confirmed seven-day batch, using one nearest occurrence per weekday in Vietnam time; do not enqueue separate trip-generation jobs. Show per-date outcomes and conflicts without shifting departure times; canceled occurrences must not regenerate automatically for that template/date.

- Planned recurring and published-trip changes are audited for post-action admin oversight, not pre-approval or automatic fault/penalty; see the master context for required change and notification evidence.
- Published route/time edits close at or within `tripEditCutoffMinutes` (default 30) before either the current or proposed departure, even without bookings. Recheck with database time under the trip lock; successful idempotent replays remain valid. Closing editing never cancels a trip; cancellation retains its separate reason/confirmation and historical BOARD guard.
- TripsModule owns and exports route-candidate queries. Booking-owned journey/breakdown orchestration lives in bookings/services/journey; pure trip engines live in trips/engines. Shared notification ID and trip-position key helpers must not be imported from injectable services.
- Trip change helpers must use the caller EntityManager; TripChangeService owns transactions, cutoff/lock checks and post-commit delivery/scheduling.
- TripLifecycleSchedulerService owns lifecycle enqueue/recovery; callers dispatch only after state commits.
- Trip services and adjacent tests are grouped under publication/, changes/, recurring/, active/, lifecycle/ and search/; only TripsService and its tests stay at the services root. Keep resolvers and TripsModule at the module root.
- “Khách quen” shows up to five recent eligible passengers who have no saved preference with the current driver, ordered by their latest verified ALIGHT. Show avatar, name, verified shared ride count and latest shared date for suggestions and saved passengers. Show the effective discount once with a tag icon for saved passengers and reuse the discount form for direct addition or editing. Keep saved preferences, including disabled ones, in the saved list.

- Recurring template deletion archives the owner's template, stops future publication and reminders, and sends each affected passenger one notice. Preserve existing trips and bookings.

- Show schedule conflicts as soon as the driver selects a vehicle and departure with a known route ETA, or the passenger has a pickup/dropoff ETA. Revalidate at write time. Driver and vehicle trips use the existing inclusive 30-minute buffer. Passenger bookings check against confirmed pickup-to-dropoff intervals without that buffer. Unpublished recurring templates do not reserve time.

- Planned chat uses one private conversation per booking and a separate conversation per recurring enrollment. Booking chat opens on CONFIRMED and follows the server-owned send cutoff in master context. Enrollment chat permits sending from driver approval until the enrollment stops. Initial chat supports text and preset replies. Booking confirmation and trip start appear as system milestones without extra push. Follow master context for chat history access, server-configured message retention, generic chat push and report entry points.
- Scope chat hiding to the acting participant. Enforce it in participant chat access, unread counts and push delivery; retain shared message and report evidence under existing retention rules.

- Chat message alerts use transient push delivery and never create notifications inbox rows. Persist push delivery intents separately from inbox records. Booking and trip lifecycle notices retain their existing inbox behavior.

- Post-trip support callbacks use only the verified account phone of the reporter. Mask it in the form and restrict full access to admins handling the case.
- Post-trip support uses a DB-seeded, admin-managed topic and issue catalog. Keep payment and other primary topics visible at the top level. Other covers unmatched issues. Configure required answers per issue and allow immediate submission for safety issues.
- Post-trip support is booking-scoped for passengers and for driver issues involving a specific booking. The owner driver may report a trip-wide safety issue from the detail of a trip that ran. Apply the one-open-case rule per reporter, subject and issue.
- Let reporters reopen resolved post-trip support cases with a short reason, subject to the one-open-case rule.
- Use a shared post-trip support queue with safety priority and one assigned admin per case.
- Post-trip support shows three case states: "Đã tiếp nhận", "Đang xử lý" and "Đã có kết quả".
- The assigned admin may reclassify a post-trip support case with a recorded reason while preserving the original reported issue.
- Post-trip support intake accepts a description and up to three optional private photos. Keep submitted photos with the case and restrict reads to the reporter and assigned admin.
- Post-trip support records admin handling and results. Contact takes place outside the case workflow. Case actions leave fare, receipt and account state intact.
- An assigned Admin may explicitly record a linked conduct decision for the other participant from an open booking-scoped case. Reporting, reclassifying and publishing support results do not deduct points.
- Publishing a post-trip support result requires a reporter-visible response and allows an optional admin-only note.
- Allow post-trip reports for eligible trips and bookings in history without a separate submission deadline.
- Return at most five eligible recent incident subjects per role, scoped to the authenticated account.
- Allow booking-scoped post-trip support for previously confirmed bookings with a scheduled pickup, including later cancellations and recorded absence. A verified ALIGHT makes the booking eligible for post-trip support even while the trip remains active.
- Track both passenger and driver support cases under "Tài khoản" > "Yêu cầu hỗ trợ". Trip history and case notifications link to the relevant case there.
- SupportModule owns incident reports, support cases and the issue catalog. ChatModule owns conversations, message retention and the internal evidence reader.

- Use “Tải biên nhận PDF” for eligible passenger bookings. Label the payment method from persisted booking payment evidence.
- Use a fixed conversion of 1 VND per wallet unit.
- On withdrawal request, move the requested wallet units from available to pending withdrawal. Only available units can cover fees or another withdrawal. Eligible drivers initiate automatic bank withdrawals through payOS Payout. Complete the withdrawal on confirmed transfer success and release the hold on confirmed terminal failure. Retain the hold while the outcome is unresolved.
- Partial wallet withdrawals have a configurable minimum (default 10,000 VND). Drivers can request their full positive available balance below that minimum; the publication minimum does not reserve wallet funds. Legacy prepaid balances require bank reconciliation before transfer to the new wallet.
- Drivers select a listed bank and verify the account number through Casso before saving. Show saved withdrawal destinations as compact masked rows. Open destination entry in a modal and look up a valid account when its field loses focus. Display the returned beneficiary name read-only and clear verification when bank or account number changes. Enforce one saved destination per driver, bank BIN and account number. Drivers may withdraw to any of their verified destinations regardless of beneficiary name. Admins do not approve destinations. Snapshot the verified destination on the withdrawal request.
- The planned minimum available wallet balance for new trip publication defaults to 50,000 VND and is configurable through system settings.
- When the wallet policy is active, final publication requires the greater of the configured wallet minimum and the estimated platform fee; check the full selected recurring batch without reserving or debiting funds.
- Use payOS collection to create a unique VietQR payment request for each wallet top-up. Offer a bank app picker through Casso Deeplink with payOS checkout as fallback. On provider-confirmed receipt, record the full deposit, settle outstanding platform fees first, and credit the remainder to available balance.
- Admin Finance has separate “Tổng quan”, “Giao dịch ví” and “Đối soát” views. Both wallet thresholds belong in system settings.

- Use Redis Streams for analytics work, backed by a transactional PostgreSQL outbox and durable retry and reconciliation state.

- Use BullMQ for payout processing and top-up reconciliation. Recover due jobs from PostgreSQL. After the submission window, release provably unsubmitted holds after a successful empty payOS lookup. Keep potentially submitted and legacy payouts under reconciliation.

- Recover missing VietQR top-up webhooks through PostgreSQL-backed payOS reconciliation and expose owner-only request status. Wallet credit and status reads operate independently of Redis. Read deposit totals and allocations from the PostgreSQL journal. Credit each request automatically at most once. Record additional transfers and amount mismatches for reconciliation.

- Build daily finance projections asynchronously from Redis Streams financial events, using Vietnam calendar days and transactional consumer deduplication.

- Generate passenger receipt PDFs on demand through BullMQ. Use the PostgreSQL receipt record as durable work state, recover due records when queue work is lost, and reuse one private PDF per booking and document version.

- Use original RouteShare branding, icons and artwork in passenger receipt PDFs.

- Generate a new receipt PDF version on the next export after a passenger submits a review following the initial export.

- Round the platform fee receivable for wallet collection once per booking to the nearest 100 VND, with 50 VND rounded up.

- Use backend-provided amounts for fare estimates, finalized payables, confirmed receipts and wallet fees. Format monetary values in the frontend without rounding. Display recorded legacy amounts in booking history, details and receipt PDFs.

- Accrue the platform fee at owner-driver receipt confirmation. Commit the receipt, fee receivable, available wallet debit, remaining fee debt and durable downstream work atomically. Admin tracks finalized bookings without receipt confirmation separately from fee debt.

- Apply the driver wallet platform fee policy only to trips first published from the wallet activation time. Snapshot eligibility on publication.

- RouteShare bears payOS payout service charges. Hold and transfer the full requested withdrawal amount. Track provider charges separately from driver wallet balances.


- WalletsModule owns new wallet balances, journal, deposits, withdrawals, bank destinations and payOS processing. DriverFeesModule owns booking fee receivables and calls WalletsModule in the caller transaction. BookingsModule owns receipt confirmation and receipt PDFs.
- Expose stable wallet transaction codes across Mobile and Admin. A failed withdrawal is shown as refunded only with a matching journal credit; exclude released holds from completed bank withdrawals.
- Keep Admin vehicle and terminal trip history read-only. Derive known expiry reasons from recorded lifecycle evidence, never inferred travel outside the app.

- Group wallet services and adjacent tests under services/accounts, services/topups, services/payouts and services/payos. Keep stream workers in queues and GraphQL and HTTP entry points at the module root.

- Planned passenger wallet fare payments apply to individual bookings requested on the planned pickup date in Vietnam time, including those on trips published from a recurring template. Enrollment-generated bookings do not use wallet holds. Reserve the consented maximum fare when creating the booking request. Insufficient funds prevent request creation. Release the hold when a request is rejected, expires, or is canceled. Passengers may change payment method before verified boarding. If a driver schedule change moves a retained wallet booking outside its eligible pickup day, release the hold, switch to cash, and notify the passenger. If the finalized fare exceeds the hold, release it in full and mark the booking as unpaid cash. On successful wallet settlement, allocate the fare to the driver and platform wallets and release the unused hold to the passenger. Settle on driver-confirmed alighting and reuse post-trip incident reporting. Release any wallet hold immediately when the booking ends without a fare due. Passengers may request withdrawal of their available wallet balance.

- Admins manage conduct rules by creating, editing, deactivating and reactivating codes. Preserve historical decisions and correct points only by a reasoned reversal. Conversation reports use a single admin claim, private handling notes and a published result in the reporter's inbox. Keep enforcement separate.

- Filter vehicle classes and offered seats in SQL before the bounded search scan. Preserve ordered, radius- and time-qualified alternatives through interval capacity and priority checks. Schedule one pair per trip per round. Choose each trip's shortest fully measured combined Goong bike access, keeping geographic order for ties or unavailable routes.
- Rank trips by both-end proximity tier, absolute pickup-time deviation, then complete access distance before applying the admin result limit. Use geographic fallback after measured routes within the same tier and deviation. Mobile mirrors this order. Preserve confirmed endpoints, label straight-line fallback and estimate walking at 75 m/min; never deny booking based on estimated access time.
- Only the default search radius, pickup time window, best-match radius and trip result limit are editable matching settings. Keep technical limits in Backend/src/core/route-matching.config.ts, including the 5 km ceiling.
- Along-route search may sample neighboring projections on saved edges within the search radius. Share successful directed access routes briefly across search and preview, never availability, prices or booking decisions.
- A trip with intermediate rests uses published stops. Without rests, the driver chooses along-route pickup and dropoff (default) or endpoints only. Restore the last no-rest choice when the final draft rest is removed. Freeze policy on publication and keep approval mode independent. Along-route passengers may adjust both suggestions on the saved route. Preserve existing bookings and published policies.

- Pickup surcharge is a server-configured whole-VND amount per booking with verified boarding. Show and snapshot it at booking; credit it in full to the driver after fees and discounts.

- Use “điểm dừng” consistently for planned intermediate stops in Vietnamese UI and server messages. Preserve user-entered place names.
- Route each ordered trip with intermediate stops in one Goong Directions request. Cache complete validated legs by exact ordered coordinates and vehicle for 24 hours, independently of scheduling.

- Pickup access warnings are advisory. A new passenger booking must honor the submitted whole-VND estimate or require a fresh preview. Preserve exact retries and legacy clients.

- Recover uncertain passenger bookings by authenticated owner and client request UUID only. Never resubmit automatically.

## Planned meeting choices and stop handling

- Group published-stop options by dated trip. Show one eligible pair per distinct suggested pickup with its interval seats, fare and door-to-door time. Expand up to N for a single trip and initially show one per group for multiple trips. Rank pairs within a trip by reachability, total access distance, overall duration and pickup time deviation. Allow editing both ends in results and booking review. Show N distinct suggestions per end including the current choice, with “Xem tất cả điểm hợp lệ” beyond N. Never silently replace a choice. Zero-wait intermediate stops require one verified driver action if empty. Otherwise process alighting before boarding and close after all obligations resolve without a separate departure tap. Positive waits retain arrival and departure. Admin controls meetingStopSuggestionLimit (integer 1–6, default 3) in system_settings under trip.search_meeting_stop_suggestion_limit. It limits initial suggestions per end only.

- Search map previews reuse saved driver geometry, ordered passenger segments and available access paths. Never request Directions for display.

- Only the owner template list populates schedulePoints from saved stops by sequence. Never derive arrival from rounded duration.
