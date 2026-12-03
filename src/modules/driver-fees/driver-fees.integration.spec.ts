import { BookingWalletFeeService } from './services/booking-wallet-fee.service';
import { AddDriverWalletJournal1795161615000 } from '../../core/database/migrations/1795161615000-AddDriverWalletJournal';
import { AddWalletFeeReceivables1795161616000 } from '../../core/database/migrations/1795161616000-AddWalletFeeReceivables';
import { AddWalletPublicationActivation1795161617000 } from '../../core/database/migrations/1795161617000-AddWalletPublicationActivation';
import { AddPayosWalletTopups1795161619000 } from '../../core/database/migrations/1795161619000-AddPayosWalletTopups';
import { LinkWalletFeeEntries1795161629000 } from '../../core/database/migrations/1795161629000-LinkWalletFeeEntries';
import { WalletLedgerService } from '../wallets/services/accounts/wallet-ledger.service';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { CreateDriverFeeWallet1795161614000 } from '../../core/database/migrations/1795161614000-CreateDriverFeeWallet';
import { assertDriverFeePublishingAllowed, recordCollectedBookingFee } from './driver-fee-ledger';
import { DriverFeesService } from './driver-fees.service';
import { FeePeriod } from './driver-fees.dto';
import { BookingReceiptService } from '../bookings/services/booking-receipt.service';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';

const port = process.env.TRANSFER_TEST_LOCAL_PORT;
(port ? it : it.skip)('reconciles top-ups once, charges both receipt methods, and preserves old bookings', async () => {
  const db = await new DataSource({type:'postgres',host:'127.0.0.1',port:Number(port),username:process.env.TRANSFER_TEST_LOCAL_USER ?? 'p1_test',database:'postgres'}).initialize();
  const r = db.createQueryRunner();
  await r.startTransaction();
  try {
    const schema = `fee_${randomUUID().replace(/-/g,'')}`;
    await r.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema};
      CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE driver_profiles(user_id uuid, verification_status text);
      CREATE TABLE trips(id uuid PRIMARY KEY, driver_id uuid, status text DEFAULT 'COMPLETED');
      CREATE TABLE bookings(id uuid PRIMARY KEY, trip_id uuid, platform_fee numeric(12,2), requested_at timestamptz,
        receipt_confirmed_at timestamptz, receipt_confirmed_by uuid, receipt_confirmed_amount numeric(12,2),
        receipt_method text, fare_status text, no_payment_reason text, total_amount numeric(12,2),
        transition_version int DEFAULT 0, passenger_id uuid, pickup_label text DEFAULT 'A', dropoff_label text DEFAULT 'B',
        planned_pickup_time timestamptz DEFAULT clock_timestamp(), seats_booked int DEFAULT 1,
        unpaid_reported_at timestamptz, unpaid_reported_by uuid, unpaid_report_note text);
      CREATE TABLE booking_transfer_destinations(booking_id uuid PRIMARY KEY);
      CREATE TABLE booking_stop_events(booking_id uuid,event_type text,occurred_at timestamptz);`);
    await new CreateDriverFeeWallet1795161614000().up(r);
    await new AddDriverWalletJournal1795161615000().up(r);
    await new AddWalletFeeReceivables1795161616000().up(r);
    await new AddWalletPublicationActivation1795161617000().up(r);
    await new AddPayosWalletTopups1795161619000().up(r);
    await new LinkWalletFeeEntries1795161629000().up(r);
    const driver = randomUUID(), admin = randomUUID(), trip = randomUUID();
    await r.query('INSERT INTO users VALUES ($1),($2)', [driver,admin]);
    await r.query("INSERT INTO driver_profiles VALUES($1,'APPROVED')", [driver]);
    await r.query('INSERT INTO trips VALUES($1,$2)', [trip,driver]);
    const fixture = {manager:r.manager,query:r.query.bind(r),transaction:fn=>fn(r.manager)} as DataSource;
    const receipt = new BookingReceiptService(fixture, {
      persist: jest.fn().mockResolvedValue([]), enqueueCreated: jest.fn().mockResolvedValue(undefined),
    } as unknown as NotificationDeliveryService, new BookingWalletFeeService(new WalletLedgerService()));
    const fees = new DriverFeesService(fixture,
      new ConfigService({DRIVER_FEE_ALLOW_ACTIVATION:'true',DRIVER_FEE_BANK_NAME:'Test Bank',DRIVER_FEE_ACCOUNT_HOLDER:'Test Account',DRIVER_FEE_ACCOUNT_NUMBER:'00000001'}), new WalletLedgerService());
    const dormant = new DriverFeesService(fixture, new ConfigService({}), new WalletLedgerService());
    await expect(dormant.readPolicy()).resolves.toEqual({publishMode:0,effectiveAt:null,walletActive:false});
    await expect(dormant.policy(0)).rejects.toThrow();
    await expect(dormant.policy(1)).rejects.toThrow();
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).resolves.toBeUndefined();
    const dormantBooking = randomUUID();
    await r.query(`INSERT INTO bookings VALUES($1,$2,2000,clock_timestamp(),clock_timestamp(),$3,
      20000,'CASH','FINALIZED',NULL,20000)`, [dormantBooking,trip,driver]);
    await recordCollectedBookingFee(r.manager,driver,dormantBooking);
    expect(await r.query('SELECT id FROM driver_fee_ledger')).toEqual([]);
    await r.query('DELETE FROM bookings WHERE id=$1', [dormantBooking]);
    await expect(fees.requestTopup(driver,'100000')).rejects.toThrow();
    await fees.policy(0);
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).resolves.toBeUndefined();
    await fees.policy(1);
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).rejects.toThrow();
    await expect(fees.wallet(admin,1)).rejects.toThrow();
    const topup = await fees.requestTopup(driver,'100000');
    await expect(fees.wallet(driver,1)).resolves.toMatchObject({balance:'0',pendingTopup:{id:topup.id}});
    await expect(fees.pending(1)).resolves.toMatchObject([{id:topup.id,receivingAccount:{bankName:'Test Bank',accountNumber:'00000001',accountHolder:'Test Account'}}]);
    await expect(fees.confirm(admin,topup.id,'BANK-01','90000')).rejects.toThrow();
    await fees.confirm(admin,topup.id,'BANK-01','100000');
    await fees.confirm(admin,topup.id,'BANK-01','100000');
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).resolves.toBeUndefined();
    for (const [method, old] of [['CASH',false],['BANK_TRANSFER',false],['CASH',true]] as const) {
      const id = randomUUID();
      await r.query(`INSERT INTO bookings(id,trip_id,platform_fee,requested_at,fare_status,total_amount,passenger_id)
        VALUES($1,$2,2000,clock_timestamp()-CASE WHEN $3 THEN interval '1 year' ELSE interval '0' END,'FINALIZED',20000,$4)`, [id,trip,old,admin]);
      await r.query(`INSERT INTO booking_stop_events VALUES($1,'ALIGHT',clock_timestamp())`, [id]);
      if (method === 'BANK_TRANSFER') {
        await expect(receipt.confirmTransfer(driver,id)).rejects.toThrow();
        await r.query('INSERT INTO booking_transfer_destinations VALUES($1)', [id]);
        await receipt.confirmTransfer(driver,id);
        await receipt.confirmTransfer(driver,id);
      } else {
        await receipt.confirm(driver,id);
        await receipt.confirm(driver,id);
      }
      expect(await r.query('SELECT receipt_method, receipt_confirmed_amount, total_amount, transition_version FROM bookings WHERE id=$1', [id]))
        .toEqual([{receipt_method:method,receipt_confirmed_amount:'20000.00',total_amount:'20000.00',transition_version:1}]);
      expect(await r.query('SELECT amount FROM driver_fee_ledger WHERE booking_id=$1', [id]))
        .toEqual(old ? [] : [{amount:'-2000.00'}]);
    }
    await expect(fees.wallet(driver,1)).resolves.toMatchObject({balance:'96000.00',suggestedTopup:'4000',publishMode:1});
    await expect(fees.report(FeePeriod.quarter,new Date(),driver)).resolves.toMatchObject({topups:'100000.00',fees:'4000.00',cash:'40000.00',transfer:'20000.00',net:'56000.00'});
    const next = await fees.requestTopup(driver,'4000');
    await expect(fees.confirm(admin,next.id,'BANK-01','4000')).rejects.toThrow();
    const adjustment = randomUUID();
    await fees.adjust(admin,driver,adjustment,'-97000','Fixture adjustment');
    await fees.adjust(admin,driver,adjustment,'-97000','Fixture adjustment');
    await expect(fees.wallet(driver,1)).resolves.toMatchObject({balance:'-1000.00',suggestedTopup:'101000',lowBalance:true});
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).rejects.toMatchObject({code:'DRIVER_FEE_BALANCE_EXHAUSTED'});
    await fees.policy(0);
    await expect(assertDriverFeePublishingAllowed(r.manager,driver)).resolves.toBeUndefined();
    const boundary = await fees.report(FeePeriod.month,new Date('2026-12-31T17:00:00Z'),driver);
    expect(boundary.start.toISOString()).toBe('2026-12-31T17:00:00.000Z');
    expect(boundary.end.toISOString()).toBe('2027-01-31T17:00:00.000Z');
    expect(boundary.buckets).toHaveLength(31);
    const rideAt = '2030-01-31T17:00:00Z'; // Midnight February 1 in Vietnam.
    await r.query(`INSERT INTO bookings VALUES($1,$2,0,$3,$3,$4,125.99,'CASH','FINALIZED',NULL,125.99)`, [randomUUID(),trip,rideAt,driver]);
    const day = await fees.report(FeePeriod.day,new Date(rideAt),driver);
    expect(day.buckets).toHaveLength(24);
    expect(day.buckets[0]).toEqual({start:new Date(rideAt),cash:'125.99',transfer:'0',other:'0'});
    expect(day.buckets[23].cash).toBe('0');
    const prior = await fees.report(FeePeriod.day,new Date('2030-01-31T16:59:59Z'),driver);
    expect(prior.cash).toBe('0');
    expect((await fees.report(FeePeriod.week,new Date(rideAt),driver)).buckets).toHaveLength(7);
    const quarter = await fees.report(FeePeriod.quarter,new Date(rideAt),driver);
    expect(quarter.buckets.map((point: {cash: string}) => point.cash)).toEqual(['0','125.99','0']);
  } finally {
    await r.rollbackTransaction();
    await r.release();
    await db.destroy();
  }
}, 20000);
