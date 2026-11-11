import { nextRecurringCheck, adjustedRecurringCheck, publicationReminderDue } from './recurring-check.engine';
describe('Vietnam daily recurring check',()=>{
  it('runs at the configured local time across UTC day boundaries',()=>{
    expect(nextRecurringCheck('18:00',new Date('2026-11-10T10:59:00Z')).toISOString()).toBe('2026-11-10T11:00:00.000Z');
    expect(nextRecurringCheck('18:00',new Date('2026-11-10T11:00:00Z')).toISOString()).toBe('2026-11-11T11:00:00.000Z');
    expect(nextRecurringCheck('00:15',new Date('2026-11-10T16:59:00Z')).toISOString()).toBe('2026-11-10T17:15:00.000Z');
  });
  it('applies a new setting to the saved due day without running a completed day twice',()=>{
    expect(adjustedRecurringCheck(new Date('2026-11-11T11:00:00Z'),'17:00').toISOString()).toBe('2026-11-11T10:00:00.000Z');
  });
  it('includes the configured nearing-end boundary and requires actual publication history',()=>{
    const now=new Date('2026-11-10T11:00:00Z');
    expect(publicationReminderDue(new Date(now.getTime()+2880*60000),now,2880)).toBe(true);
    expect(publicationReminderDue(new Date(now.getTime()+2880*60000+1),now,2880)).toBe(false);
    expect(publicationReminderDue(null,now,2880)).toBe(false);
  });
});
