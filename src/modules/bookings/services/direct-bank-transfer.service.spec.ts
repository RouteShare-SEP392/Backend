import { DataSource } from "typeorm";
import { DirectBankTransferService } from "./direct-bank-transfer.service";
import { AddDirectBankTransfers1795161610000 } from "../../../core/database/migrations/1795161610000-AddDirectBankTransfers";

// Opt-in local-only SQL contract. Rolls back every fixture and migration write.
const port = process.env.TRANSFER_TEST_LOCAL_PORT;
const localTest = port ? it : it.skip;
localTest(
  "freezes the first QR destination without marking the booking paid",
  async () => {
    const db = await new DataSource({
      type: "postgres",
      host: "127.0.0.1",
      port: Number(port),
      username: "p1_test",
      database: "postgres",
    }).initialize();
    const runner = db.createQueryRunner();
    await runner.startTransaction();
    try {
      await runner.query(`
      CREATE SCHEMA transfer_contract_test;
      SET LOCAL search_path TO transfer_contract_test;
      CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE driver_profiles(user_id uuid PRIMARY KEY, verification_status text);
      CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid);
      CREATE TABLE bookings(id uuid PRIMARY KEY, trip_id uuid, passenger_id uuid,
        fare_status text, no_payment_reason text, receipt_confirmed_at timestamptz, total_amount numeric);
      CREATE TABLE booking_stop_events(booking_id uuid, event_type text);
    `);
      await new AddDirectBankTransfers1795161610000().up(runner);
      const ids = Array.from(
        { length: 6 },
        (_, i) => `00000000-0000-4000-8000-00000000000${i}`,
      );
      const [driver, passenger, trip, booking, stranger, fractional] = ids;
      await runner.query(`INSERT INTO users VALUES ($1),($2),($3)`, [
        driver,
        passenger,
        stranger,
      ]);
      await runner.query(`INSERT INTO driver_profiles VALUES ($1,'APPROVED')`, [
        driver,
      ]);
      await runner.query(`INSERT INTO trips VALUES ($1,$2)`, [trip, driver]);
      await runner.query(
        `INSERT INTO bookings VALUES ($1,$3,$4,'FINALIZED',NULL,NULL,15750),($2,$3,$4,'FINALIZED',NULL,NULL,15749.99)`,
        [booking, fractional, trip, passenger],
      );
      await runner.query(
        `INSERT INTO booking_stop_events VALUES ($1,'ALIGHT'),($2,'ALIGHT')`,
        [booking, fractional],
      );
      const service = new DirectBankTransferService({
        query: runner.query.bind(runner),
        transaction: (run) => run(runner.manager),
      } as DataSource);
      const input = {
        bankBin: "970436",
        accountNumber: "00123",
        accountHolder: "Tài xế test",
        enabled: true,
      };
      await expect(service.save(stranger, input)).rejects.toThrow();
      expect(await service.status(passenger, booking)).toMatchObject({
        available: false,
      });
      await service.save(driver, input);
      expect(await service.status(stranger, booking)).toEqual({
        available: false,
      });
      await expect(service.open(stranger, booking)).rejects.toThrow();
      await expect(service.open(passenger, fractional)).rejects.toThrow();
      expect(await service.status(passenger, booking)).toMatchObject({
        available: true,
      });
      const first = await service.open(passenger, booking);
      expect(first).toMatchObject({ amount: "15750", accountNumber: "00123" });
      await service.save(driver, {
        ...input,
        accountNumber: "00999",
        enabled: false,
      });
      expect(await service.open(passenger, booking)).toEqual(first);
      expect(await service.status(driver, booking)).toMatchObject({
        reference: first.reference,
      });
      expect(
        await runner.query(
          "SELECT receipt_confirmed_at,receipt_method FROM bookings WHERE id=$1",
          [booking],
        ),
      ).toEqual([{ receipt_confirmed_at: null, receipt_method: null }]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      await db.destroy();
    }
  },
);
