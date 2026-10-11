import "reflect-metadata";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { SettingsResolver } from "./settings.resolver";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";
import { UserRole } from "../users/enums/user-role.enum";
it("authenticates before authorizing admin settings", () => {
  for (const method of [
    "adminSystemSettings",
    "updateSystemSettings",
  ] as const) {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, SettingsResolver.prototype[method]),
    ).toEqual([GqlJwtGuard, RolesGuard]);
    expect(
      Reflect.getMetadata(ROLES_KEY, SettingsResolver.prototype[method]),
    ).toEqual([UserRole.ADMIN]);
  }
  expect(
    Reflect.getMetadata(
      GUARDS_METADATA,
      SettingsResolver.prototype.appSettings,
    ),
  ).toEqual([GqlJwtGuard]);
});
it("uses the authenticated admin id rather than accepting one in the DTO", () => {
  const updateSettings = jest.fn();
  new SettingsResolver({ updateSettings } as never).updateSystemSettings(
    "jwt-owner",
    { maxStopWaitMinutes: 40 },
  );
  expect(updateSettings).toHaveBeenCalledWith("jwt-owner", {
    maxStopWaitMinutes: 40,
  });
});
