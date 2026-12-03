import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { WalletLedgerService } from './wallet-ledger.service';

describe('WalletLedgerService', () => {
  const service = new WalletLedgerService();
  const operation = {
    operationId: 'withdrawal-hold:1',
    availableDeltaVnd: -50000n,
    heldDeltaVnd: 50000n,
  };

  it('locks the wallet before moving funds to held', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ available_vnd: '50000', held_vnd: '0' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    await expect(
      service.apply(
        {
          query,
          queryRunner: { isTransactionActive: true },
        } as unknown as EntityManager,
        'driver',
        operation,
      ),
    ).resolves.toEqual({ availableVnd: 0n, heldVnd: 50000n });
    expect(query.mock.calls[0][0]).toContain('FOR UPDATE');
    expect(query.mock.calls[2][1]).toEqual([
      'driver',
      'withdrawal-hold:1',
      '-50000',
      '50000',
      null,
      null,
    ]);
    expect(query.mock.calls[3][1]).toEqual(['driver', '0', '50000']);
  });

  it('returns the current balance for an identical retry without moving funds again', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ available_vnd: '0', held_vnd: '50000' }])
      .mockResolvedValueOnce([
        { available_delta_vnd: '-50000', held_delta_vnd: '50000' },
      ]);
    await expect(
      service.apply(
        {
          query,
          queryRunner: { isTransactionActive: true },
        } as unknown as EntityManager,
        'driver',
        operation,
      ),
    ).resolves.toEqual({ availableVnd: 0n, heldVnd: 50000n });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects a hold when the available balance is insufficient', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ available_vnd: '49999', held_vnd: '0' }])
      .mockResolvedValueOnce([]);
    await expect(
      service.apply(
        {
          query,
          queryRunner: { isTransactionActive: true },
        } as unknown as EntityManager,
        'driver',
        operation,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
