import type { EntityManager } from 'typeorm';
import { collectBookingWalletFee } from './booking-wallet-fee.service';
import { WalletLedgerService } from './wallet-ledger.service';

describe('collectBookingWalletFee', () => {
  const ledger = new WalletLedgerService();
  const apply = jest
    .spyOn(ledger, 'apply')
    .mockResolvedValue({ availableVnd: 0n, heldVnd: 0n });

  beforeEach(() => apply.mockClear());

  it('records the outstanding portion and queues an event through the caller transaction', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ available_vnd: '3000' }])
      .mockResolvedValueOnce([{ booking_id: 'booking' }])
      .mockResolvedValueOnce([]);
    const manager = { query } as unknown as EntityManager;
    await collectBookingWalletFee(
      manager,
      ledger,
      'driver',
      'booking',
      '5123.50',
    );
    expect(query.mock.calls[1][1]).toEqual([
      'booking',
      'driver',
      '5123.50',
      '5100',
      '3000',
    ]);
    expect(apply).toHaveBeenCalledWith(manager, 'driver', {
      operationId: 'booking-fee:booking',
      availableDeltaVnd: -3000n,
      heldDeltaVnd: 0n,
    });
    expect(query.mock.calls[2][0]).toContain('driver_wallet_outbox');
  });

  it('does not debit or enqueue again when the receivable already exists', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ available_vnd: '3000' }])
      .mockResolvedValueOnce([]);
    await collectBookingWalletFee(
      { query } as unknown as EntityManager,
      ledger,
      'driver',
      'booking',
      '5123.50',
    );
    expect(apply).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(2);
  });
});
