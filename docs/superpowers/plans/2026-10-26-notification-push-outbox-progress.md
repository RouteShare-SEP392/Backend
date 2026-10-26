# Execution ledger: notification-push-outbox

- Task 1: RED persistence regression.
- Ruling: existing feature workspace, inline review, no commits; preserve unrelated src/node_modules.
- Preflight: shared persistence must run inside owning transactions before dispatch.

- Task 1: complete. Watched SQL intent regression fail then pass; isolated PostgreSQL proves rollback, uniqueness and both recipients.
- Task 2: complete. Immediate enqueue, 30-second independent recovery, SKIP LOCKED claims, renewable 120-second fenced leases; real Redis loss/retained failed job and concurrent sender checks passed.
- Task 3: complete. Partial-device successes, durable five-attempt budget, ownership checks, expiry/relevance, admin replay audit, real BullMQ delayed retry. Rate-limit regression RED→GREEN.
- Task 4: complete. BookingCommandService wraps state and inbox/outbox persistence in the same original transaction. Existing trip/active writers already used shared transactional persist; their post-commit pushCreated now enqueues. Legacy booking processor drains into the same path. Direct Firebase user-send remains only in the explicit test notification resolver.
- Task 5: in progress: final focused checks and documentation; native two-account receipt/popup acceptance remains user-run. No application DB migration or Firebase call was performed.
- Ruling: use installed Firebase SDK 15-second native transport timeout with a 120-second renewable lease (30-second heartbeat); SDK also honors Retry-After internally. DB attempts count worker sends, not SDK-internal HTTP retries. Cost: one count can cover multiple provider requests; documented in settings catalog.
- Ruling: keep token snapshots limited to registrations predating the intent; updated registration timestamps exclude reassigned/new devices from historical backlog. Cost: a token refresh during delayed dispatch may rely on inbox recovery rather than receiving old push.
- Ruling: use a unique temporary PG schema and dedicated disposable Redis queue; no permanent test Compose stack. Docker containers are agent-owned and must be stopped at completion.
- Regression found and fixed: TypeORM UPDATE RETURNING shape differs from SELECT; wrap claim/attempt/recovery returning rows in SELECT CTEs. Real PG tests caught it.
- Performance observation: indexed local scan with 10,000 terminal intents executed in 0.222 ms on one run; not a production capacity claim.
- Self-review: retain replay device-outcome audit before reset, close the added replay-script Redis connection, and use DB time for push expiry.

- Final focused verification: 19 suites / 80 tests passed, plus isolated PostgreSQL/Redis integration 12/12 passed (92 total); `npx tsc --noEmit` passed. `git diff --check` passed. Firebase tests intentionally simulate provider errors; no real push was sent.
- Final local indexed scan: 10,000 terminal intents plus pending work, 0.196 ms execution on the last run; native production/network latency is not measured.
- Final review: no outstanding Critical/Important source findings identified. Review performed inline under the workspace's no-subagent rule. Native device delivery, background notification and Home review-popup acceptance remain unverified and block production acceptance, not source completion.
- Source implementation complete. Apply `1793155200000-AddNotificationPushOutbox` after pending prerequisites before starting upgraded writers; coordinate old-worker shutdown to avoid parallel direct sends. No application DB was migrated.
- No commit or push performed. Frontend-mobile unchanged. Agent-created Jest cache under src removed; ignored .test-cache retained for focused checks. Pre-existing src/node_modules preserved.

## Approved cleanup (26/10/2026)

- User approved one notification flow and removal of unnecessary specs. Remove legacy booking queue producer/processor and their two obsolete test files; rename post-commit pushCreated to enqueueCreated across callers and mocks. Preserve critical retry, transaction, authorization and deduplication coverage.
- Read-only Redis inspection: wait=0, active=0, delayed=0, prioritized=0, waiting-children=0, paused=0, failed=1. The failed job remains untouched. Cutover requires intentional reconciliation using the prior version if needed; no runtime Redis cleanup was authorized or performed.
- Validation pending: focused affected tests, TypeScript and reference scan.

- Cleanup removes the booking-content enqueue forwarding method too; booking commands inject shared delivery directly. Two forwarding-only cases were removed from notification-delivery.service.spec.ts; critical specs remain. No legacy runtime symbol or pushCreated reference remains in Backend source/scripts.
- Cleanup verification: 12 focused suites / 68 tests passed. TypeScript passed. Legacy queue/processor and two obsolete spec files deleted; two redundant forwarding cases removed. Redis failed job preserved; no commit/push.

## Authorized commit/push handoff

User explicitly requested commit and push on 26/10/2026. Source committed as `7b04147` on `feat/active-trip-operations`; latest focused validation is 68/68 tests, TypeScript and diff checks passed. Documentation is committed separately. The retained legacy failed Redis job, application DB migration and native acceptance remain unchanged.
