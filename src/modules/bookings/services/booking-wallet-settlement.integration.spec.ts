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
import { WalletHistoryService } from '../../wallets/services/accounts/wallet-history.service';
import { DRIVER_RECEIPT_BOOKINGS, DRIVER_RECEIPT_TOTALS } from '../engines/driver-receipt-totals';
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
        CREATE TABLE users (id uuid PRIMARY KEY, full_name text);
        CREATE TABLE trips (id uuid PRIMARY KEY, driver_id uuid NOT NULL REFERENCES users(id),
          departure_time timestamptz NOT NULL DEFAULT now(), wallet_fee_collection_enabled boolean NOT NULL DEFAULT true);
        CREATE TABLE trip_stops (trip_id uuid, sequence_order integer, stop_name text);
        CREATE TABLE bookings (
          id uuid PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips(id),
          fare_status text, total_amount numeric(12,2), platform_fee numeric(12,2),
          passenger_id uuid, booking_code text, status text, no_payment_reason text,
          requested_at timestamptz NOT NULL DEFAULT now(), driver_earnings numeric(12,2),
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
        CREATE TABLE driver_wallet_topups (
          id uuid PRIMARY KEY, driver_id uuid, order_code bigint, amount_vnd bigint,
          credited_at timestamptz, provider_status text, checkout_url text, created_at timestamptz
        );
        CREATE TABLE driver_wallet_withdrawals (
          id uuid, driver_id uuid, reconciliation_number bigint, amount_vnd bigint, status text, created_at timestamptz
        );
      `);
      await new AddDriverWalletJournal1795161615000().up(runner);
      await new LinkWalletFeeEntries1795161629000().up(runner);
      await new AddBookingWalletHolds1795161631000().up(runner);
      await new AddBookingWalletSettlements1795161632000().up(runner);
      await new AddWalletNotificationSubject1795161633000().up(runner);
    } finally {
      await runner.release();
    }
    await db.query("INSERT INTO users VALUES ($1,'Khách ví'), ($2,'Tài xế')", [passenger, driver]);
    await db.query('INSERT INTO trips (id, driver_id) VALUES ($1, $2)', [trip, driver]);
    await db.query(
      'INSERT INTO driver_wallets VALUES ($1, 100000, 0), ($2, 0, 0)',
      [passenger, driver],
    );
    await db.query(
      "INSERT INTO bookings (id, trip_id, fare_status, total_amount, platform_fee, passenger_id, status, booking_code) VALUES ($1,$2,'FINALIZED',65000,5000,$3,'COMPLETED','RS-WALLET')",
      [booking, trip, passenger],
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
    const history = new WalletHistoryService(db);
    await expect(history.list(passenger, 'ALL', 0, 10, booking)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'BOOKING_HOLD', amountVnd: '90000', availableDeltaVnd: '-90000' }),
        expect.objectContaining({ kind: 'BOOKING_PAYMENT', amountVnd: '65000', availableDeltaVnd: '25000' }),
      ]),
    );
    const driverHistory = await history.list(driver, 'ALL', 0, 10, booking);
    expect(driverHistory.filter(({ kind }) => kind === 'BOOKING_INCOME')).toEqual([
      expect.objectContaining({ amountVnd: '60000', availableDeltaVnd: '60000' }),
    ]);
    await expect(db.query(`SELECT ${DRIVER_RECEIPT_TOTALS} FROM ${DRIVER_RECEIPT_BOOKINGS} WHERE trip_id=$1`, [trip]))
      .resolves.toEqual([{ netCollectedAmount: '60000.00', collectedPlatformFee: '5000' }]);
    const mixed = db.createQueryRunner();
    await mixed.startTransaction();
    try {
      const cashBooking = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const fullHoldBooking = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      await mixed.query(
        `INSERT INTO bookings (id,trip_id,receipt_method,receipt_confirmed_at,receipt_confirmed_amount)
         VALUES ($1,$2,'CASH',now(),9600), ($3,$2,'CASH',now(),9600)`,
        [cashBooking, trip, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
      );
      await mixed.query(
        `INSERT INTO driver_wallet_fee_receivables (booking_id,driver_id,due_vnd,collected_vnd)
         VALUES ($1,$2,950,500), ($3,$2,950,950)`,
        [cashBooking, driver, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
      );
      await expect(mixed.query(
        `SELECT ${DRIVER_RECEIPT_TOTALS},
           sum(wallet_driver_credit)::text AS "walletCredit",
           sum(receipt_confirmed_amount) FILTER (WHERE receipt_method='CASH')::text AS "cash"
         FROM ${DRIVER_RECEIPT_BOOKINGS} WHERE trip_id=$1`, [trip],
      )).resolves.toEqual([{
        netCollectedAmount: '77300.00', collectedPlatformFee: '6900',
        walletCredit: '60000', cash: '19200.00',
      }]);
      await mixed.query('UPDATE driver_wallets SET available_vnd=50000 WHERE driver_id=$1', [passenger]);
      await mixed.query(
        `INSERT INTO bookings (id,trip_id,fare_status,total_amount,platform_fee)
         VALUES ($1,$2,'FINALIZED',38200,3000)`, [fullHoldBooking, trip],
      );
      await holds.reserve(mixed.manager, fullHoldBooking, passenger, 38200n);
      await settlement.settle(mixed.manager, fullHoldBooking, new Date());
      const transactionalHistory = new WalletHistoryService(mixed.manager as unknown as DataSource);
      await expect(transactionalHistory.list(passenger, 'ALL', 0, 10, fullHoldBooking)).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'BOOKING_HOLD', availableDeltaVnd: '-38200' }),
          expect.objectContaining({ kind: 'BOOKING_PAYMENT', amountVnd: '38200', availableDeltaVnd: '0' }),
        ]),
      );
    } finally {
      await mixed.rollbackTransaction();
      await mixed.release();
    }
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

  it('reports one fee per settlement and keeps unpaid and zero-fare bookings distinct', async () => {
    const cash = '77777777-7777-4777-8777-777777777777';
    const unpaid = '88888888-8888-4888-8888-888888888888';
    const free = '99999999-9999-4999-8999-999999999999';
    await db.query(
      `INSERT INTO bookings (id, trip_id, fare_status, total_amount, passenger_id, status, booking_code)
       VALUES ($1,$4,'FINALIZED',30000.25,$5,'COMPLETED','RS-CASH'),
              ($2,$4,'FINALIZED',10000,$5,'COMPLETED','RS-UNPAID'),
              ($3,$4,'FINALIZED',0,$5,'COMPLETED','RS-FREE')`,
      [cash, unpaid, free, trip, passenger],
    );
    await db.query("UPDATE bookings SET receipt_confirmed_at=now(), receipt_confirmed_amount=total_amount, receipt_method='CASH' WHERE id=$1", [cash]);
    await db.query(
      "INSERT INTO driver_wallet_fee_receivables VALUES ($1,$3,now(),3000,2300),($2,$3,now(),5000,5000)",
      [cash, booking, driver],
    );
    await db.transaction(async (manager) => {
      await ledger.apply(manager, driver, {
        operationId: `booking-fee:${cash}`,
        bookingId: cash,
        availableDeltaVnd: -2300n,
        heldDeltaVnd: 0n,
      });
    });
    const finance = new AdminWalletFinanceService(db);
    await expect(finance.trips(14, 1)).resolves.toEqual([
      expect.objectContaining({ tripId: trip, bookingCount: 4, unpaidCount: 1, passengerPaid: '95000.25', platformCollected: '7300' }),
    ]);
    await expect(finance.tripBookings(trip, 1)).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ bookingId: booking, platformCollected: '5000', driverShare: '60000' }),
      expect.objectContaining({ bookingId: cash, platformCollected: '2300', passengerPaid: '30000.25' }),
      expect.objectContaining({ bookingId: unpaid, passengerPaid: null, collectionStatus: 'UNPAID' }),
      expect.objectContaining({ bookingId: free, fare: '0.00', collectionStatus: 'NOT_REQUIRED' }),
    ]));
    await expect(finance.overview(1, false)).resolves.toEqual([
      expect.objectContaining({ passengerPaid: '95000.25', collected: '7300', outstanding: '700' }),
    ]);
  });
});
