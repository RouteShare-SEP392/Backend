import { DataSource } from 'typeorm';
import { AddDriverWalletJournal1795161615000 } from '../../../core/database/migrations/1795161615000-AddDriverWalletJournal';
import { LinkWalletFeeEntries1795161629000 } from '../../../core/database/migrations/1795161629000-LinkWalletFeeEntries';
import { AddBookingWalletHolds1795161631000 } from '../../../core/database/migrations/1795161631000-AddBookingWalletHolds';
import { AddBookingWalletSettlements1795161632000 } from '../../../core/database/migrations/1795161632000-AddBookingWalletSettlements';
import { AddWalletNotificationSubject1795161633000 } from '../../../core/database/migrations/1795161633000-AddWalletNotificationSubject';
import { AllowBookingWalletJournalMovements1795161634000 } from '../../../core/database/migrations/1795161634000-AllowBookingWalletJournalMovements';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { AdminWalletFinanceService } from '../../admin/services/admin-wallet-finance.service';
import { BookingWalletHoldService } from '../../wallets/services/accounts/booking-wallet-hold.service';
import { WalletLedgerService } from '../../wallets/services/accounts/wallet-ledger.service';
import { BookingWalletSettlementService } from './booking-wallet-settlement.service';

const url = process.env.BOOKING_WALLET_INTEGRATION_URL;
const describeLocal = url ? describe : describe.skip;

describeLocal('Booking wallet settlement on PostgreSQL', () => {
  const passenger = '11111111-1111-4111-8111-111111111111';
  const driver = '22222222-2222-4222-8222-222222222222';
  const trip = '33333333-3333-4333-8333-333333333333';
  const booking = '44444444-4444-4444-8444-444444444444';
  let db: DataSource;
  const ledger = new WalletLedgerService();
  const holds = new BookingWalletHoldService(ledger);
  const delivery = new NotificationDeliveryService({} as never);
  const persist = jest.fn(delivery.persist.bind(delivery));
  const settlement = new BookingWalletSettlementService(ledger, holds, {
    persist,
  } as never);

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      target.hostname !== '127.0.0.1' ||
      target.pathname !== '/routeshare_wallet_test'
    )
      throw new Error('Use an isolated local wallet test database.');
    db = new DataSource({ type: 'postgres', url });
    await db.initialize();
    const runner = db.createQueryRunner();
    try {
      await runner.query(`
        CREATE TABLE users (id uuid PRIMARY KEY);
        CREATE TABLE trips (id uuid PRIMARY KEY, driver_id uuid NOT NULL REFERENCES users(id));
        CREATE TABLE bookings (
          id uuid PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips(id),
          fare_status text, total_amount numeric(12,2), platform_fee numeric(12,2),
          receipt_confirmed_at timestamptz, receipt_confirmed_by uuid REFERENCES users(id),
          receipt_confirmed_amount numeric(12,2),
          receipt_method varchar(16) CHECK (receipt_method IN ('CASH','BANK_TRANSFER'))
        );
        CREATE TABLE notifications (
          id uuid PRIMARY KEY, event_id uuid NOT NULL, recipient_id uuid NOT NULL,
          notification_type text NOT NULL, booking_id uuid, trip_id uuid,
          aggregate_version int NOT NULL, title text NOT NULL, body text NOT NULL,
          recurring_template_id uuid, recurring_enrollment_id uuid, recurring_management_id uuid,
          support_case_id uuid,
          CONSTRAINT notifications_subject_check CHECK (
            num_nonnulls(booking_id, trip_id, recurring_template_id, recurring_enrollment_id,
              recurring_management_id, support_case_id) = 1
          ),
          UNIQUE(event_id, recipient_id, notification_type)
        );
        CREATE TABLE recurring_publication_reminder_expiries (notification_id uuid, expires_at timestamptz);
        CREATE TABLE notification_push_outbox (notification_id uuid PRIMARY KEY, expires_at timestamptz);
        CREATE TABLE driver_wallet_fee_receivables (
          booking_id uuid, driver_id uuid, created_at timestamptz, due_vnd bigint, collected_vnd bigint
        );
        CREATE TABLE driver_wallet_topups (id uuid PRIMARY KEY, driver_id uuid, order_code bigint);
        CREATE TABLE driver_wallet_withdrawals (id uuid, driver_id uuid, reconciliation_number bigint);
      `);
      await new AddDriverWalletJournal1795161615000().up(runner);
      await new LinkWalletFeeEntries1795161629000().up(runner);
      await new AddBookingWalletHolds1795161631000().up(runner);
      await new AddBookingWalletSettlements1795161632000().up(runner);
      await new AddWalletNotificationSubject1795161633000().up(runner);
    } finally {
      await runner.release();
    }
    await db.query('INSERT INTO users VALUES ($1), ($2)', [passenger, driver]);
    await db.query('INSERT INTO trips VALUES ($1, $2)', [trip, driver]);
    await db.query(
      'INSERT INTO driver_wallets VALUES ($1, 100000, 0), ($2, 0, 0)',
      [passenger, driver],
    );
    await db.query(
      "INSERT INTO bookings (id, trip_id, fare_status, total_amount, platform_fee) VALUES ($1,$2,'FINALIZED',65000,5000)",
      [booking, trip],
    );
    await db.query(
      `INSERT INTO driver_wallet_journal
       (driver_id, operation_id, available_delta_vnd, held_delta_vnd, booking_id)
       VALUES ($1, $2, -100, 0, $3)`,
      [driver, `booking-fee:${booking}`, booking],
    );
    await expect(
      db.transaction((manager) =>
        holds.reserve(manager, booking, passenger, 16700n),
      ),
    ).rejects.toMatchObject({
      driverError: { constraint: 'wallet_journal_fee_reference' },
    });
    await expect(
      db.query('SELECT booking_id FROM booking_wallet_holds'),
    ).resolves.toEqual([]);
    await expect(
      db.query(
        'SELECT available_vnd, held_vnd FROM driver_wallets WHERE driver_id = $1',
        [passenger],
      ),
    ).resolves.toEqual([{ available_vnd: '100000', held_vnd: '0' }]);

    await db.transaction((manager) =>
      new AllowBookingWalletJournalMovements1795161634000().up(
        manager.queryRunner!,
      ),
    );
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it.each([
    ['booking-hold', -100, 99, booking, booking],
    ['booking-hold', -100, 0, booking, booking],
    ['booking-hold', -100, 100, booking, null],
    ['booking-release', 100, -101, booking, booking],
    ['booking-wallet-charge', 100, -100, booking, booking],
    ['booking-wallet-credit', -100, 0, booking, booking],
    ['booking-wallet-credit', 100, 0, driver, booking],
    ['unrelated-credit', 100, 0, booking, booking],
  ])(
    'rejects invalid journal movements for %s',
    async (kind, available, held, codeId, reference) => {
      await expect(
        db.query(
          `INSERT INTO driver_wallet_journal
       (driver_id, operation_id, available_delta_vnd, held_delta_vnd, booking_id)
       VALUES ($1, $2, $3, $4, $5)`,
          [passenger, `${kind}:${codeId}`, available, held, reference],
        ),
      ).rejects.toMatchObject({
        driverError: { constraint: 'wallet_journal_fee_reference' },
      });
    },
  );

  it('rolls back all credits on notification failure, then settles exactly once on retry', async () => {
    await db.transaction((manager) =>
      holds.reserve(manager, booking, passenger, 90000n),
    );
    const at = new Date();
    persist.mockImplementationOnce(async () => {
      throw new Error('inbox unavailable');
    });
    await expect(
      db.transaction((manager) => settlement.settle(manager, booking, at)),
    ).rejects.toThrow('inbox unavailable');
    const balances = () =>
      db.query(
        'SELECT available_vnd, held_vnd FROM driver_wallets ORDER BY driver_id',
      );
    await expect(balances()).resolves.toEqual([
      { available_vnd: '10000', held_vnd: '90000' },
      { available_vnd: '0', held_vnd: '0' },
    ]);
    await db.transaction((manager) => settlement.settle(manager, booking, at));
    await expect(
      db.transaction((manager) => settlement.settle(manager, booking, at)),
    ).resolves.toBeNull();
    await expect(balances()).resolves.toEqual([
      { available_vnd: '35000', held_vnd: '0' },
      { available_vnd: '60000', held_vnd: '0' },
    ]);
    await expect(
      db.query(
        'SELECT platform_credit_vnd, released_vnd FROM booking_wallet_settlements',
      ),
    ).resolves.toEqual([
      { platform_credit_vnd: '5000', released_vnd: '25000' },
    ]);
    await expect(
      db.query('SELECT receipt_method FROM bookings'),
    ).resolves.toEqual([{ receipt_method: 'WALLET' }]);
    await expect(
      db.query('SELECT count(*)::int AS count FROM notification_push_outbox'),
    ).resolves.toEqual([{ count: 2 }]);
    const finance = new AdminWalletFinanceService(db);
    await expect(finance.transactions(1, 'BOOKING_WALLET')).resolves.toEqual([
      expect.objectContaining({
        bookingId: booking,
        driverId: driver,
        kind: 'BOOKING_WALLET',
        amount: '60000',
        feeDue: '5000',
        passengerPaid: '65000',
        releasedVnd: '25000',
      }),
    ]);
  });

  it('stores wallet-only notices for the owner and deduplicates replay', async () => {
    const batch = {
      eventId: '55555555-5555-4555-8555-555555555555',
      type: 'wallet.topup_credited',
      walletOwnerId: passenger,
      aggregateVersion: 1,
      messages: [
        {
          recipientId: passenger,
          title: 'Nạp ví thành công',
          body: 'Đã nạp 50.000 đ.',
        },
      ],
    };
    await expect(
      db.transaction((manager) => delivery.persist(manager, batch)),
    ).resolves.toHaveLength(1);
    await expect(
      db.transaction((manager) => delivery.persist(manager, batch)),
    ).resolves.toHaveLength(0);
    await expect(
      db.transaction((manager) =>
        delivery.persist(manager, {
          ...batch,
          messages: [{ ...batch.messages[0], recipientId: driver }],
        }),
      ),
    ).rejects.toThrow(/notifications_subject_check/);
  });

  it('releases once only when the changed pickup crosses the Vietnam request day', async () => {
    const changedBooking = '66666666-6666-4666-8666-666666666666';
    await db.query('INSERT INTO bookings (id, trip_id) VALUES ($1, $2)', [
      changedBooking,
      trip,
    ]);
    await db.transaction((manager) =>
      holds.reserve(manager, changedBooking, passenger, 10000n),
    );
    await db.query(
      'UPDATE booking_wallet_holds SET created_at = $2 WHERE booking_id = $1',
      [changedBooking, new Date('2026-12-06T15:00:00Z')],
    );
    const releaseAt = (date: string) =>
      db.transaction((manager) =>
        holds.release(manager, changedBooking, new Date(date)),
      );
    await expect(releaseAt('2026-12-06T16:59:00Z')).resolves.toBe(0n);
    await expect(releaseAt('2026-12-06T17:00:00Z')).resolves.toBe(10000n);
    await expect(releaseAt('2026-12-06T17:00:00Z')).resolves.toBe(0n);
  });
});
