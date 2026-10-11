import { BadRequestException } from "@nestjs/common";
export interface TripScheduleStop {
  sequenceOrder: number;
  plannedArrivalTime: Date;
  plannedDepartureTime: Date;
}
export interface TripScheduleResult {
  stops: TripScheduleStop[];
  estimatedArrivalTime: Date;
  totalDurationMinutes: number;
}
export function buildTripSchedule(
  departureTime: Date,
  legDurationsSeconds: readonly number[],
  waypointDepartures: readonly (Date | undefined)[],
  maxStopWaitMinutes: number,
): TripScheduleResult {
  const fail = (message = "Lịch trình chuyến đi không hợp lệ."): never => {
    throw new BadRequestException(message);
  };
  const start = departureTime instanceof Date ? departureTime.getTime() : NaN;
  if (
    !Number.isFinite(start) ||
    !Number.isInteger(maxStopWaitMinutes) ||
    maxStopWaitMinutes < 1 ||
    maxStopWaitMinutes > 1440 ||
    !legDurationsSeconds.length ||
    waypointDepartures.length !== legDurationsSeconds.length - 1 ||
    legDurationsSeconds.some((d) => !Number.isFinite(d) || d <= 0)
  )
    fail();
  const stops: TripScheduleStop[] = [
    {
      sequenceOrder: 0,
      plannedArrivalTime: new Date(start),
      plannedDepartureTime: new Date(start),
    },
  ];
  let previous = start;
  for (let i = 0; i < legDurationsSeconds.length; i++) {
    const arrival = previous + legDurationsSeconds[i] * 1000;
    if (!Number.isFinite(new Date(arrival).getTime())) fail();
    const chosen =
      i < waypointDepartures.length ? waypointDepartures[i] : undefined;
    const departure =
      chosen === undefined
        ? arrival
        : chosen instanceof Date
          ? chosen.getTime()
          : NaN;
    if (
      !Number.isFinite(departure) ||
      departure < arrival ||
      departure > arrival + maxStopWaitMinutes * 60000
    )
      fail(
        `Giờ rời điểm dừng ${i + 1} phải nằm từ giờ đến dự kiến đến tối đa ${maxStopWaitMinutes} phút sau đó. Vui lòng kiểm tra lại lịch trình.`,
      );
    stops.push({
      sequenceOrder: i + 1,
      plannedArrivalTime: new Date(arrival),
      plannedDepartureTime: new Date(departure),
    });
    previous = departure;
  }
  return {
    stops,
    estimatedArrivalTime: new Date(previous),
    totalDurationMinutes: Math.ceil((previous - start) / 60000),
  };
}
