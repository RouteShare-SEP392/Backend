import { EntityManager } from "typeorm";
import { Trip } from "../../trips/entities/trip.entity";
import { effectiveRepeatPassengerRate } from "../engines/repeat-passenger-discount.engine";

export async function readRepeatPassengerRate(
  manager: EntityManager,
  trip: Trip,
  passengerId: string,
  cap: number,
): Promise<number> {
  const [preference] = await manager.query(
    `SELECT discount_percent FROM driver_passenger_preferences
     WHERE driver_id = $1 AND passenger_id = $2 AND is_active`,
    [trip.driverId, passengerId],
  );
  return preference
    ? effectiveRepeatPassengerRate(Number(preference.discount_percent), cap, trip.platformFeePercentSnapshot ?? "10")
    : 0;
}
