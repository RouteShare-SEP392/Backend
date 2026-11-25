import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { CreateDriverFeeWallet1795161611000 } from '../../core/database/migrations/1795161611000-CreateDriverFeeWallet';
import { assertDriverFeePublishingAllowed, recordCollectedBookingFee } from './driver-fee-ledger';
import { DriverFeesService } from './driver-fees.service';
import { FeePeriod } from './driver-fees.dto';

const port = process.env.TRANSFER_TEST_LOCAL_PORT;
(port ? it : it.skip)('reconciles top-ups once, charges both receipt methods, and preserves old bookings', async () => {
  const db = await new DataSource({type:'postgres',host:'127.0.0.1',port:Number(port),username:'p1_test',database:'postgres'}).initialize();
  const r = db.createQueryRunner();
  await r.startTransaction();
  try {
    const schema = `fee_${randomUUID().replace(/-/g,'')}`;
    await r.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema};
      CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE driver_profiles(user_id uuid, verification_status text);
      CREATE TABLE trips(id uuid PRIMARY KEY, driver_id uuid);
      CREATE TABLE bookings(id uuid PRIMARY KEY, trip_id uuid, platform_fee numeric(12,2), requested_at timestamptz,
        receipt_confirmed_at timestamptz, receipt_confirmed_by uuid, receipt_confirmed_amount numeric(12,2),
        receipt_method text, fare_status text, no_payment_reason text, total_amount numeric(12,2));
      CREATE TABLE booking_stop_events(booking_id uuid,event_type text,occurred_at timestamptz);`);
    await new CreateDriverFeeWallet1795161611000().up(r);
    const driver = randomUUID(), admin = randomUUID(), trip = randomUUID();
    await r.query('INSERT INTO users VALUES ($1),($2)', [driver,admin]);
    await r.query("INSERT INTO driver_profiles VALUES($1,'APPROVED')", [driver]);
    await r.query('INSERT INTO trips VALUES($1,$2)', [trip,driver]);
    const fees = new DriverFeesService({manager:r.manager,query:r.query.bind(r),transaction:fn=>fn(r.manager)} as DataSource,
      new ConfigService({DRIVER_FEE_ALLOW_ACTIVATION:'true',DRIVER_FEE_BANK_NAME:'Test Bank',DRIVER_FEE_ACCOUNT_HOLDER:'Test Account',DRIVER_FEE_ACCOUNT_NUMBER:'00000001'}));
    const dormant = new DriverFeesService({manager:r.manager,query:r.query.bind(r)} as DataSource, new ConfigService({}));
    await expect(dormant.readPolicy()).resolves.toEqual({publishMode:0,effectiveAt:null});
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
      await r.query(`INSERT INTO bookings VALUES($1,$2,2000,clock_timestamp()-CASE WHEN $5 THEN interval '1 year' ELSE interval '0' END,
        clock_timestamp(),$3,20000,$4,'FINALIZED',NULL,20000)`, [id,trip,driver,method,old]);
      await recordCollectedBookingFee(r.manager,driver,id);
      await recordCollectedBookingFee(r.manager,driver,id);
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
