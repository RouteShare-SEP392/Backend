import { confirmedPayoutTransfer } from './payout-evidence.service';

const expected = {
  referenceId: 'withdrawal-1',
  amountVnd: 50000n,
  bankBin: '970422',
  accountNumber: '0123456789',
};
const transfer = {
  amount: 50000,
  toBin: '970422',
  toAccountNumber: '0123456789',
  reference: 'BANK-123',
  state: 'SUCCEEDED',
};
const response = {
  id: 'payout-1',
  referenceId: expected.referenceId,
  approvalState: 'COMPLETED',
  transactions: [transfer],
};

it('recognizes a completed, matching bank transfer', () => {
  expect(confirmedPayoutTransfer(expected, response)).toEqual({
    payoutId: 'payout-1',
    bankReference: 'BANK-123',
  });
});

it('recognizes exact minimum 10000 VND withdrawal boundary', () => {
  expect(
    confirmedPayoutTransfer(
      { ...expected, amountVnd: 10000n },
      { ...response, transactions: [{ ...transfer, amount: 10000 }] },
    ),
  ).toEqual({ payoutId: 'payout-1', bankReference: 'BANK-123' });
});

it.each([
  { ...response, referenceId: 'different' },
  { ...response, approvalState: 'PROCESSING' },
  { ...response, transactions: [] },
  { ...response, transactions: [transfer, transfer] },
  { ...response, transactions: [{ ...transfer, amount: 49999 }] },
  { ...response, transactions: [{ ...transfer, toBin: '970405' }] },
  { ...response, transactions: [{ ...transfer, toAccountNumber: '123456789' }] },
  { ...response, transactions: [{ ...transfer, reference: '' }] },
  { ...response, transactions: [{ ...transfer, state: 'PROCESSING' }] },
])('retains the hold for insufficient or mismatched evidence', (payout) => {
  expect(confirmedPayoutTransfer(expected, payout)).toBeNull();
});
