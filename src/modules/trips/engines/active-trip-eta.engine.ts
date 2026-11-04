export interface EtaMilestone {
  routeMeters: number;
  type: string;
  appointment?: Date | string | null;
  waitSeconds?: number;
}
export function estimateMilestones<T extends EtaMilestone>(
  position: number,
  now: Date,
  milestones: T[],
  legs: Array<{ distanceMeters: number; durationSeconds: number }>,
): Array<T & { eta: Date }> {
  const travel = (from: number, to: number) => {
    let prefix = 0,
      seconds = 0;
    for (const leg of legs) {
      seconds +=
        (Math.max(
          0,
          Math.min(to, prefix + leg.distanceMeters) - Math.max(from, prefix),
        ) /
          leg.distanceMeters) *
        leg.durationSeconds;
      prefix += leg.distanceMeters;
    }
    return seconds;
  };
  let metres = position,
    clock = now.getTime();
  const result: Array<T & { eta: Date }> = [];
  // The itinerary already excludes completed milestones. GPS overshoot must
  // never mark an unfinished pickup/rest complete or erase its required wait.
  const remaining = milestones;
  for (let index = 0; index < remaining.length;) {
    const group: T[] = [remaining[index++]];
    while (
      index < remaining.length &&
      Math.abs(remaining[index].routeMeters - group[0].routeMeters) < 0.1
    )
      group.push(remaining[index++]);
    clock += travel(metres, Math.max(metres, group[0].routeMeters)) * 1000;
    metres = Math.max(metres, group[0].routeMeters);
    const eta = new Date(clock);
    for (const m of group) result.push({ ...m, eta });
    for (const m of group)
      if (m.type === "PICKUP" && m.appointment)
        clock = Math.max(clock, new Date(m.appointment).getTime());
    clock +=
      Math.max(
        0,
        ...group
          .filter((m) => m.type === "REST")
          .map((m) => m.waitSeconds ?? 0),
      ) * 1000;
  }
  return result;
}
