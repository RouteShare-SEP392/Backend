import { conductReportGuidance } from './conduct-report-guidance';

describe('conduct guidance for a support case', () => {
  const bookingId = 'booking';

  it('distinguishes payer and recipient without turning a payment dispute into a penalty', () => {
    expect(conductReportGuidance('unpaid_fare', 'DRIVER', bookingId)).toMatchObject({
      reportedRole: 'PASSENGER',
      rules: [{ code: 'P06', topicLabel: 'Thanh toán', points: 4 }],
      note: expect.stringContaining('Chưa thu tiền không phải căn cứ trừ điểm'),
    });
    expect(conductReportGuidance('cash_difference', 'PASSENGER', bookingId)).toMatchObject({
      reportedRole: 'DRIVER',
      rules: [{ code: 'D05', topicLabel: 'Thanh toán', points: 4 }],
    });
    expect(conductReportGuidance('receipt_state', 'PASSENGER', bookingId).rules).toEqual([]);
  });

  it('uses only rules for the other participant when the same issue is reported by either role', () => {
    expect(conductReportGuidance('pickup_delay', 'DRIVER', bookingId).rules.map(({ code }) => code)).toEqual(['P02']);
    expect(conductReportGuidance('pickup_delay', 'PASSENGER', bookingId).rules.map(({ code }) => code)).toEqual(['D02']);
    expect(conductReportGuidance('driver_no_show', 'DRIVER', bookingId).rules).toEqual([]);
  });

  it('does not guess the subject of a trip-wide report or a matching rule for an unsupported issue', () => {
    expect(conductReportGuidance('threat', 'DRIVER', null)).toMatchObject({ reportedRole: null, rules: [] });
    for (const key of ['wrong_dropoff', 'left_item', 'disputed_absence', 'custom_issue']) {
      expect(conductReportGuidance(key, 'PASSENGER', bookingId).rules).toEqual([]);
    }
  });
});
