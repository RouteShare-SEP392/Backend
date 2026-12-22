import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { TripWaypointInput } from "./trip-waypoint.input";
import { PreviewTripRouteInput } from "./preview-trip-route.input";
const address = {
  stopName: "Điểm dừng",
  stopAddress: "Đường A",
  latitude: 10,
  longitude: 106,
};
it("allows legacy waypoint omission but rejects null and invalid selected departures", async () => {
  expect(
    await validate(plainToInstance(TripWaypointInput, address)),
  ).toHaveLength(0);
  for (const plannedDepartureTime of [null, "bad"])
    expect(
      (
        await validate(
          plainToInstance(TripWaypointInput, {
            ...address,
            plannedDepartureTime,
          }),
        )
      ).length,
    ).toBeGreaterThan(0);
});
it("validates waypoint coordinates and bounded arrays", async () => {
  expect(
    (
      await validate(
        plainToInstance(TripWaypointInput, { ...address, latitude: 91 }),
      )
    ).length,
  ).toBeGreaterThan(0);
  const input = {
    origin: { latitude: 10, longitude: 106 },
    destination: { latitude: 11, longitude: 107 },
    departureTime: "2026-10-12T01:00:00Z",
    waypoints: Array(6).fill({ latitude: 12, longitude: 108 }),
  };
  expect(
    (await validate(plainToInstance(PreviewTripRouteInput, input))).length,
  ).toBeGreaterThan(0);
  expect(
    await validate(
      plainToInstance(PreviewTripRouteInput, {
        ...input,
        waypoints: [{ latitude: 12, longitude: 108 }],
        waypointDepartures: [null],
      }),
    ),
  ).toHaveLength(0);
});
