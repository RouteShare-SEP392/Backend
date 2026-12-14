import { BookingWalletFeeService } from '../../driver-fees/services/booking-wallet-fee.service';
import { BookingReceiptService } from "./booking-receipt.service";
import { WalletLedgerService } from "../../wallets/services/accounts/wallet-ledger.service";

function fixture(patch: Record<string, unknown> = {}) {
  const row = {
    id: "b",
    passenger_id: "p",
    trip_id: "t",
    fare_status: "FINALIZED",
    status: "COMPLETED",
    total_amount: "120000.00",
    receipt_confirmed_at: null as Date | null,
    receipt_method: null as string | null,
    transfer_destination: true,
    no_payment_reason: null,
    alighted: true,
    pickup_label: "A",
    dropoff_label: "B",
    planned_pickup_time: new Date("2026-10-28T02:00:00Z"),
    seats_booked: 1,
    transition_version: 2,
    ...patch,
  };
  const notices: unknown[] = [];
  const feeWrites: string[][] = [];
  const walletFeeWrites: string[][] = [];
  const walletLedger = new WalletLedgerService();
  jest.spyOn(walletLedger, "apply").mockResolvedValue({ availableVnd: 0n, heldVnd: 0n });
  const manager = {
    query: async (sql: string, args: string[]) => {
      if (sql.includes("FROM trips"))
        return [{ id: "t", driver_id: "d", status: "COMPLETED", wallet_fee_collection_enabled: patch.wallet_fee_collection_enabled }];
      if (sql.includes("FROM driver_wallets")) return [{ available_vnd: "3000" }];
      if (sql.includes("INSERT INTO driver_wallet_fee_receivables")) {
        walletFeeWrites.push(args);
        return [{ booking_id: row.id }];
      }
      if (sql.includes("UPDATE bookings SET receipt")) {
        row.receipt_confirmed_at = new Date();
        row.receipt_method = args[2];
        row.transition_version++;
        return [row];
      }
      if (sql.includes("FROM booking_transfer_destinations"))
        return row.transfer_destination ? [{ booking_id: row.id }] : [];
      if (sql.includes("INSERT INTO driver_fee_ledger")) {
        feeWrites.push(args);
        return [];
      }
      if (sql.includes("UPDATE bookings SET unpaid")) return [row];
      return [row];
    },
  };
  const db = { transaction: async (fn) => fn(manager) };
  const service = new BookingReceiptService(
    db as never,
    {
      persist: async (_m, n) => {
        notices.push(n);
        return [];
      },
      enqueueCreated: async () => {},
    } as never,
    new BookingWalletFeeService(walletLedger),
  );
  return { service, row, notices, feeWrites, walletFeeWrites, walletLedger };
}
describe("driver receipt acknowledgment", () => {
  it("collects the new wallet fee once without charging the legacy ledger", async () => {
    const f = fixture({ wallet_fee_collection_enabled: true, platform_fee: "5123.50" });
    await f.service.confirm("d", "b");
    await f.service.confirm("d", "b");
    expect(f.walletFeeWrites).toEqual([["b", "d", "5123.50", "5100", "3000"]]);
    expect(f.walletLedger.apply).toHaveBeenCalledTimes(1);
    expect(f.feeWrites).toEqual([]);
  });
  it("records transfer only on owner-driver confirmation and does not duplicate receipt", async () => {
    const f = fixture();
    await expect(f.service.confirmTransfer("p", "b")).rejects.toThrow();
    expect(f.row.receipt_method).toBeNull();
    await f.service.confirmTransfer("d", "b");
    await f.service.confirmTransfer("d", "b");
    expect(f.row.receipt_method).toBe("BANK_TRANSFER");
    expect(f.notices).toHaveLength(1);
    expect(f.feeWrites).toEqual([["d", "b", expect.any(String)]]);
  });
  it("writes the fee only after a cash receipt, not an unpaid report", async () => {
    const f = fixture();
    await f.service.reportUnpaid("d", "b");
    expect(f.feeWrites).toHaveLength(0);
    await f.service.confirm("d", "b");
    await f.service.confirm("d", "b");
    expect(f.row.receipt_method).toBe("CASH");
    expect(f.feeWrites).toEqual([["d", "b", expect.any(String)]]);
  });
  it.each([{ transfer_destination: false }, { total_amount: "15749.99" }])(
    "does not confirm an ineligible bank transfer: %j",
    async (patch) => {
      const f = fixture(patch);
      await expect(f.service.confirmTransfer("d", "b")).rejects.toThrow();
      expect(f.row.receipt_confirmed_at).toBeNull();
    },
  );
  it("does not replace an existing cash receipt with a transfer", async () => {
    const f = fixture();
    await f.service.confirm("d", "b");
    await expect(f.service.confirmTransfer("d", "b")).rejects.toThrow();
    expect(f.row.receipt_method).toBe("CASH");
  });
  it("uses the unchanged legacy fare in both receipt notices", async () => {
    const f = fixture({ total_amount: "15749.99" });
    const receipt = await f.service.confirm("d", "b");
    expect(receipt.totalAmount).toBe("15749.99");
    expect(f.notices).toEqual([
      expect.objectContaining({
        messages: [
          expect.objectContaining({
            recipientId: "d",
            body: expect.stringContaining("15.750 đ"),
          }),
          expect.objectContaining({
            recipientId: "p",
            body: expect.stringContaining("15.750 đ"),
          }),
        ],
      }),
    ]);
  });
  it("records receipt for an already completed trip without changing the fare and is idempotent", async () => {
    const f = fixture();
    const first = await f.service.confirm("d", "b");
    const second = await f.service.confirm("d", "b");
    expect(first.collectionState).toBe("RECEIVED");
    expect(second.receiptConfirmedAt).toEqual(first.receiptConfirmedAt);
    expect(f.row.total_amount).toBe("120000.00");
    expect(f.notices).toHaveLength(1);
  });
  it.each(["p", "stranger"])("denies a non-driver actor %s", async (actor) => {
    const f = fixture();
    await expect(f.service.confirm(actor, "b")).rejects.toThrow();
    expect(f.row.receipt_confirmed_at).toBeNull();
  });
  it.each([
    { total_amount: "0.00", no_payment_reason: "COVERED" },
    { fare_status: "ESTIMATED" },
    { alighted: false },
  ])(
    "rejects receipt without a positive finalized delivered fare: %j",
    async (patch) => {
      await expect(fixture(patch).service.confirm("d", "b")).rejects.toThrow();
    },
  );
  it("confirms receipt for minimum non-zero 100 VND payable fare", async () => {
    const f = fixture({ total_amount: "100.00" });
    const receipt = await f.service.confirm("d", "b");
    expect(receipt.collectionState).toBe("RECEIVED");
    expect(receipt.totalAmount).toBe("100.00");
  });
});
