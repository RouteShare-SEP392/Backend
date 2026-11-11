import { recurringDeparture } from './recurring-trip.engine';
const DAY=86400000;
export function adjustedRecurringCheck(saved:Date,time:string):Date {
  const localDate=new Date(saved.getTime()+7*3600000).toISOString().slice(0,10);
  return recurringDeparture(localDate,time);
}
export function nextRecurringCheck(time:string,now:Date):Date {
  const candidate=adjustedRecurringCheck(now,time);
  return candidate.getTime()>now.getTime()?candidate:new Date(candidate.getTime()+DAY);
}
export function publicationReminderDue(lastDeparture:Date|null,now:Date,leadMinutes:number):boolean {
  return lastDeparture!==null && lastDeparture.getTime()-now.getTime()<=leadMinutes*60000;
}
