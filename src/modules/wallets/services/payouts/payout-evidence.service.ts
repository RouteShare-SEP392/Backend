interface ExpectedTransfer {
  referenceId: string;
  amountVnd: bigint;
  bankBin: string;
  accountNumber: string;
}

interface PayoutEvidence {
  id: string;
  referenceId: string;
  approvalState: string;
  transactions: unknown[];
}

interface PayosTransfer {
  amount?: unknown;
  toBin?: unknown;
  toAccountNumber?: unknown;
  reference?: unknown;
  state?: unknown;
}

export function confirmedPayoutTransfer(
  expected: ExpectedTransfer,
  payout: PayoutEvidence,
): { payoutId: string; bankReference: string } | null {
  if (
    !payout.id.trim() ||
    payout.referenceId !== expected.referenceId ||
    !['COMPLETED', 'SUCCEEDED'].includes(payout.approvalState) ||
    payout.transactions.length !== 1
  ) {
    return null;
  }

  const transfer = payout.transactions[0] as PayosTransfer | null;
  if (
    !transfer ||
    transfer.state !== 'SUCCEEDED' ||
    transfer.toBin !== expected.bankBin ||
    transfer.toAccountNumber !== expected.accountNumber ||
    typeof transfer.amount !== 'number' ||
    !Number.isSafeInteger(transfer.amount) ||
    transfer.amount <= 0 ||
    BigInt(transfer.amount) !== expected.amountVnd ||
    typeof transfer.reference !== 'string' ||
    !transfer.reference.trim()
  ) {
    return null;
  }
  return { payoutId: payout.id, bankReference: transfer.reference };
}
