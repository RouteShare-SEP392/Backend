import type { ConsentDecision, DatedScope, RecurringScope, TemplatePositions } from '../recurring/recurring-enrollment.types';

export function evaluateRecurringConsent(scope: RecurringScope, dated: DatedScope): ConsentDecision {
  const rate = Number(dated.costPerKm), ceiling = Number(scope.maxCostPerKm);
  if (!scope.weekdays.includes(dated.departureWeekday) || dated.materialScopeChanged ||
    !Number.isFinite(rate) || !Number.isFinite(ceiling) || rate > ceiling || rate <= 0 ||
    !Number.isInteger(scope.seatsBooked) || scope.seatsBooked < 1 || dated.seatsOffered < scope.seatsBooked)
    return {allowed:false,reasonCode:'CONSENT_REQUIRED'};
  const at = new Date(dated.plannedPickupTime).getTime();
  if (!Number.isFinite(at) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(scope.pickupWindowStart) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(scope.pickupWindowEnd)) return {allowed:false,reasonCode:'CONSENT_REQUIRED'};
  const clock = new Date(at+7*3600000).toISOString().slice(11,16);
  const start = scope.pickupWindowStart, end = scope.pickupWindowEnd;
  const inside = start <= end ? clock >= start && clock <= end : clock >= start || clock <= end;
  return inside ? {allowed:true} : {allowed:false,reasonCode:'CONSENT_REQUIRED'};
}

export interface RecurringDemand { weekdays: readonly number[]; seatsBooked: number; positions: TemplatePositions }
function interval(demand: RecurringDemand): [number,number] {
  return [demand.positions.pickup.legIndex + Number(demand.positions.pickup.fraction),
    demand.positions.dropoff.legIndex + Number(demand.positions.dropoff.fraction)];
}
export function recurringDemandFits(offered: number, requested: RecurringDemand, approved: readonly RecurringDemand[]): boolean {
  const [start,end] = interval(requested);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || requested.seatsBooked < 1 || requested.seatsBooked > offered)
    return false;
  for (const day of requested.weekdays) {
    const active = approved.filter(row => row.weekdays.includes(day));
    const boundaries = [...new Set([start,end,...active.flatMap(row => interval(row)).filter(x => x > start && x < end)])].sort((a,b)=>a-b);
    for (let i=0;i<boundaries.length-1;i++) {
      const a=boundaries[i], b=boundaries[i+1];
      const used=active.reduce((seats,row) => {
        const [x,y]=interval(row);
        return seats+(x<b && y>a ? row.seatsBooked : 0);
      },0);
      if (used+requested.seatsBooked>offered) return false;
    }
  }
  return true;
}
