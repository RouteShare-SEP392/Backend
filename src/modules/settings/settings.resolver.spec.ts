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
it.each([undefined, { maxStopWaitMinutes: 30 }])(
  "uses the authenticated admin id and forwards expected settings (%j)",
  (expected) => {
    const updateSettings = jest.fn();
    const input = { maxStopWaitMinutes: 40 };
    new SettingsResolver({ updateSettings } as never).updateSystemSettings(
      "jwt-owner",
      input,
      expected,
    );
    expect(updateSettings).toHaveBeenCalledWith("jwt-owner", input, expected);
  },
);
