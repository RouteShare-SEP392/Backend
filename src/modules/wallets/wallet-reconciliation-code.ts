/** SQL projection for fixed, server-owned table aliases. Do not pass user input. */
export function walletReconciliationCode(prefix: 'NV' | 'RV', alias: 't' | 'topup' | 'w' | 'withdrawal') {
  const column = prefix === 'NV' ? 'order_code' : 'reconciliation_number';
  const number = `${alias}.${column}::text`;
  return `'${prefix}-' || lpad(${number}, greatest(2, length(${number})), '0')`;
}
