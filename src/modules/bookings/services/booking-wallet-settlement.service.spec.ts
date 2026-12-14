import type { EntityManager } from 'typeorm';
import { BookingWalletSettlementService } from './booking-wallet-settlement.service';

describe('BookingWalletSettlementService', () => {
  it.each([
    ['65000.00', '60000'],
    ['95000.00', null],
  ])(
    'previews the driver credit only when the hold covers %s',
    async (totalAmount, expected) => {
      const { query, apply, manager, service } = setup();
      query.mockReset().mockResolvedValueOnce([{ amount_vnd: '90000' }]);
      await expect(
        service.previewDriverCredit(manager, 'booking', async () => ({
          totalAmount,
          platformFee: '5000.00',
        })),
      ).resolves.toBe(expected);
      expect(apply).not.toHaveBeenCalled();
    },
  );
  function setup(totalAmount = '65000.00') {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          owner_id: 'passenger',
          driver_id: 'driver',
          amount_vnd: '90000',
          platform_fee: '5000.00',
          total_amount: totalAmount,
        },
      ])
      .mockResolvedValue([]);
    const apply = jest.fn().mockResolvedValue({ availableVnd: 125000n });
    const release = jest.fn().mockResolvedValue(90000n);
    const persist = jest.fn().mockResolvedValue([]);
    const manager = {
      query,
      queryRunner: { isTransactionActive: true },
    } as unknown as EntityManager;
    const service = new BookingWalletSettlementService(
      { apply } as never,
      { release } as never,
      { persist } as never,
    );
    return { query, apply, release, persist, manager, service };
  }

  it('charges the held wallet, credits the net amount, and records the platform credit', async () => {
    const { query, apply, persist, manager, service } = setup();
    await expect(
      service.settle(manager, 'booking', new Date()),
    ).resolves.toMatchObject({ paid: true });
    expect(apply).toHaveBeenNthCalledWith(
      1,
      manager,
      'passenger',
      expect.objectContaining({
        availableDeltaVnd: 25000n,
        heldDeltaVnd: -90000n,
      }),
    );
    expect(apply).toHaveBeenNthCalledWith(
      2,
      manager,
      'driver',
      expect.objectContaining({
        availableDeltaVnd: 60000n,
        heldDeltaVnd: 0n,
      }),
    );
    expect(
      query.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO booking_wallet_settlements'),
      )?.[1],
    ).toEqual([
      'booking',
      'driver',
      '65000',
      '60000',
      '5000',
      '25000',
      expect.any(Date),
    ]);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('releases the whole hold for above-hold totals and leaves collection unpaid', async () => {
    const { apply, release, manager, service } = setup('95000.00');
    await expect(
      service.settle(manager, 'booking', new Date()),
    ).resolves.toMatchObject({ paid: false });
    expect(release).toHaveBeenCalledWith(manager, 'booking');
    expect(apply).not.toHaveBeenCalled();
  });

  it('leaves cash and previously settled bookings untouched', async () => {
    const { query, apply, persist, manager, service } = setup();
    query.mockReset().mockResolvedValue([]);
    await expect(
      service.settle(manager, 'booking', new Date()),
    ).resolves.toBeNull();
    expect(apply).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });

  it('releases hold and returns unpaid without notices on 0.00 VND boundary', async () => {
    const { apply, release, persist, manager, service } = setup('0.00');
    await expect(
      service.settle(manager, 'booking', new Date()),
    ).resolves.toEqual({ paid: false, notices: [] });
    expect(release).toHaveBeenCalledWith(manager, 'booking');
    expect(apply).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });
});
