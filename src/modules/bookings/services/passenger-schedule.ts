import { ConflictException } from "@nestjs/common";
import type { DataSource, EntityManager } from "typeorm";

export async function findPassengerScheduleConflict(
  db: DataSource | EntityManager,
  passengerId: string,
  tripId: string,
  pickup: Date,
  dropoff: Date,
): Promise<{ pickup: Date; dropoff: Date } | undefined> {
  const [conflict] = await db.query(
    `SELECT planned_pickup_time AS pickup, planned_dropoff_time AS dropoff
     FROM bookings
     WHERE passenger_id=$1 AND trip_id<>$2 AND status='CONFIRMED'
       AND planned_pickup_time<$4 AND planned_dropoff_time>$3
     ORDER BY planned_pickup_time LIMIT 1`,
    [passengerId, tripId, pickup, dropoff],
  );
  return conflict;
}

export async function assertPassengerScheduleAvailable(
  ...args: Parameters<typeof findPassengerScheduleConflict>
): Promise<void> {
  const conflict = await findPassengerScheduleConflict(...args);
  if (!conflict) return;
  const format = (time: Date) => new Date(time).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  throw new ConflictException(
    `Trùng lịch đặt chỗ: bạn đã có chuyến xác nhận từ ${format(conflict.pickup)} đến ${format(conflict.dropoff)}.`,
  );
}
