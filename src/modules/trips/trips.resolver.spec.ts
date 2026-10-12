jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import "reflect-metadata";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { TripsResolver } from "./trips.resolver";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RequireApprovedDriverGuard } from "../../common/guards/require-approved-driver.guard";
it("keeps preview JWT protected and create authenticated before checking driver eligibility", () => {
  expect(
    Reflect.getMetadata(
      GUARDS_METADATA,
      TripsResolver.prototype.previewTripRoute,
    ),
  ).toEqual([GqlJwtGuard]);
  expect(
    Reflect.getMetadata(GUARDS_METADATA, TripsResolver.prototype.createTrip),
  ).toEqual([GqlJwtGuard, RequireApprovedDriverGuard]);
});
