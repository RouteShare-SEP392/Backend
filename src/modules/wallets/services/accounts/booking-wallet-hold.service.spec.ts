import type { EntityManager } from 'typeorm';
import { BookingWalletHoldService } from './booking-wallet-hold.service';
import type { WalletLedgerService } from './wallet-ledger.service';

describe('BookingWalletHoldService', () => {
  const owner = 'wallet-owner';
  const booking = 'booking-id';
  const amount = 90000n;

  function setup() {
    const query = jest.fn();
    const apply = jest.fn().mockResolvedValue({});
    const manager = {
      query,
      queryRunner: { isTransactionActive: true },
    } as unknown as EntityManager;
    return {
      query,
      apply,
      manager,
      service: new BookingWalletHoldService({
        apply,
      } as unknown as WalletLedgerService),
    };
  }

  it('holds funds under a booking-specific journal operation', async () => {
    const { query, apply, manager, service } = setup();
    query.mockResolvedValueOnce([{ booking_id: booking }]);
    await service.reserve(manager, booking, owner, amount);
    expect(apply).toHaveBeenCalledWith(manager, owner, {
      operationId: `booking-hold:${booking}`,
      bookingId: booking,
      availableDeltaVnd: -amount,
      heldDeltaVnd: amount,
    });
  });

  it('deduplicates a matching retry and rejects conflicting retries', async () => {
    const { query, apply, manager, service } = setup();
    const existing = [{ owner_id: owner, amount_vnd: amount.toString() }];
    query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(existing);
    await service.reserve(manager, booking, owner, amount);
    await expect(
      service.reserve(manager, booking, owner, amount + 100n),
    ).rejects.toMatchObject({ status: 409 });
    expect(apply).not.toHaveBeenCalled();
  });

  it('releases a hold once and restores exactly the held amount', async () => {
    const { query, apply, manager, service } = setup();
    query
      .mockResolvedValueOnce([
        { owner_id: owner, amount_vnd: amount.toString() },
      ])
      .mockResolvedValueOnce([]);
    await expect(service.release(manager, booking)).resolves.toBe(amount);
    await expect(service.release(manager, booking)).resolves.toBe(0n);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(manager, owner, {
      operationId: `booking-release:${booking}`,
      bookingId: booking,
      availableDeltaVnd: amount,
      heldDeltaVnd: -amount,
    });
  });

  it('makes no write outside a transaction', async () => {
    const { query, service } = setup();
    const manager = { query } as unknown as EntityManager;
    await expect(
      service.reserve(manager, booking, owner, amount),
    ).rejects.toThrow();
    await expect(service.release(manager, booking)).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it('skips ledger write on zero hold boundary and rejects negative hold amount', async () => {
    const { query, apply, manager, service } = setup();
    query.mockResolvedValueOnce([{ booking_id: booking }]);
    await service.reserve(manager, booking, owner, 0n);
    expect(apply).not.toHaveBeenCalled();
    await expect(service.reserve(manager, booking, owner, -1n)).rejects.toThrow(
      'Số xu tạm giữ không hợp lệ.',
    );
  });
});
