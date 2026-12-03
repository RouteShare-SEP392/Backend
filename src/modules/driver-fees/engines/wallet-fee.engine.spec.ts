import { allocateWalletFee, estimatePublicationFeeVnd } from './wallet-fee.engine';

describe('estimatePublicationFeeVnd', () => {
  it('uses the configured percentage and the wallet rounding rule', () => {
    expect(estimatePublicationFeeVnd(499, 10)).toBe(0n);
    expect(estimatePublicationFeeVnd(500, 10)).toBe(100n);
    expect(estimatePublicationFeeVnd(120000, 10.25)).toBe(12300n);
  });
});

describe('allocateWalletFee', () => {
  it('rounds the fee to the nearest hundred and records the unpaid remainder', () => {
    expect(allocateWalletFee('5123.50', 3000n)).toEqual({
      dueVnd: 5100n,
      collectedVnd: 3000n,
      outstandingVnd: 2100n,
    });
  });

  it.each([
    ['49.99', 0n],
    ['50.00', 100n],
    ['5150.00', 5200n],
  ])('rounds %s without charging more than the receivable', (fee, dueVnd) => {
    expect(allocateWalletFee(fee, 10000n)).toEqual({
      dueVnd,
      collectedVnd: dueVnd,
      outstandingVnd: 0n,
    });
  });

  it('rejects a negative available balance', () => {
    expect(() => allocateWalletFee('100.00', -1n)).toThrow();
  });
});
