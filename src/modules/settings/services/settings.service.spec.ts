import { SettingsService } from "./settings.service";
import { ServiceUnavailableException } from "@nestjs/common";
it('updates a valid Vietnam clock and numeric priority together without numeric coercion', async () => {
  const {service} = setup();
  await expect(service.updateSettings('admin', {recurringDriverCheckLocalTime:'19:30',recurringPassengerPriorityMinutes:90} as never)).resolves.toMatchObject({recurringDriverCheckLocalTime:'19:30',recurringPassengerPriorityMinutes:90});
});
it('rejects null clocks and invalid recurring updates instead of defaulting', async () => {
  const {service} = setup();
  for (const value of [null,123,'24:00','19:3']) await expect(service.updateSettings('admin',{recurringDriverCheckLocalTime:value} as never)).rejects.toThrow();
});
function setup(rows: { settingKey: string; settingValue: string }[] = []) {
  const repo = { find: jest.fn().mockResolvedValue(rows), upsert: jest.fn() };
  const manager = {
    query: jest.fn(),
    getRepository: jest.fn().mockReturnValue(repo),
  };
  const db = {
    transaction: jest.fn(async (fn: (m: typeof manager) => unknown) =>
      fn(manager),
    ),
  };
  return {
    repo,
    manager,
    db,
    service: new SettingsService(repo as never, db as never),
  };
}
it("reads effective settings in one database call", async () => {
  const { service, repo } = setup();
  expect((await service.getAppSettings()).maxStopWaitMinutes).toBe(30);
  expect(repo.find).toHaveBeenCalledTimes(1);
});
it("masks database failures instead of defaulting", async () => {
  const { service, repo } = setup();
  repo.find.mockRejectedValue(new Error("secret sql"));
  await expect(service.getAppSettings()).rejects.toThrow(
    ServiceUnavailableException,
  );
});
it.each([
  {},
  { maxStopWaitMinutes: null },
  { adminId: "fake" },
  { maxSearchRadiusMeters: 9999 },
  { maxStopWaitMinutes: 0 },
])("rejects invalid admin input %j", async (input) => {
  const { service, repo } = setup();
  await expect(
    service.updateSettings("admin", input as never),
  ).rejects.toThrow();
  expect(repo.upsert).not.toHaveBeenCalled();
});
it("locks, validates merged values and writes only supplied fields with authenticated owner", async () => {
  const { service, manager, repo } = setup([
    { settingKey: "min_cost_per_km", settingValue: "900" },
  ]);
  const result = await service.updateSettings("verified-admin", {
    maxStopWaitMinutes: 45,
  });
  expect(manager.query).toHaveBeenCalledWith(
    "SELECT pg_advisory_xact_lock($1, $2)",
    [1791676800, 1],
  );
  expect(result.minCostPerKm).toBe(900);
  expect(result.maxStopWaitMinutes).toBe(45);
  expect(repo.upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      settingKey: "trip.max_stop_wait_minutes",
      settingValue: "45",
      updatedById: "verified-admin",
    }),
    ["settingKey"],
  );
});
it("allows replacing a corrupt row but rejects corrupt untouched settings", async () => {
  const { service } = setup([
    { settingKey: "trip.max_stop_wait_minutes", settingValue: "bad" },
  ]);
  await expect(
    service.updateSettings("admin", { maxStopWaitMinutes: 30 }),
  ).resolves.toMatchObject({ maxStopWaitMinutes: 30 });
  await expect(
    service.updateSettings("admin", { minCostPerKm: 900 }),
  ).rejects.toThrow();
});
it("propagates transaction failure as a masked exception", async () => {
  const { service, repo } = setup();
  repo.upsert.mockRejectedValue(new Error("secret connection"));
  await expect(
    service.updateSettings("admin", { maxStopWaitMinutes: 50 }),
  ).rejects.toThrow(ServiceUnavailableException);
});

it("round trips a valid finite decimal price through its canonical numeric text", async () => {
  const { service } = setup();
  await expect(
    service.updateSettings("admin", { minCostPerKm: 1e-7 }),
  ).resolves.toMatchObject({ minCostPerKm: 1e-7 });
});
it("reads policy on the caller transaction connection instead of opening another pool checkout", async () => {
  const { service, repo } = setup();
  const transactionRepo = { find: jest.fn().mockResolvedValue([]) };
  const manager = { getRepository: jest.fn(() => transactionRepo) };
  await service.getAppSettings(manager as never);
  expect(transactionRepo.find).toHaveBeenCalledTimes(1);
  expect(repo.find).not.toHaveBeenCalled();
});


it("records the previous and next settings with the authenticated reviewer", async () => {
  const { service, manager } = setup();
  await service.updateSettings("verified-admin", { maxStopWaitMinutes: 45 });
  expect(manager.query).toHaveBeenCalledWith(
    expect.stringContaining("INSERT INTO admin_setting_changes"),
    ["verified-admin", "trip.max_stop_wait_minutes", "30", "45"],
  );
});


it("rejects a stale settings preview before writes and audit", async () => {
  const { service, repo, manager } = setup([
    { settingKey: "trip.max_stop_wait_minutes", settingValue: "40" },
  ]);
  await expect(service.updateSettings("admin", { maxStopWaitMinutes: 45 }, { maxStopWaitMinutes: 30 }))
    .rejects.toThrow("Cấu hình đã thay đổi");
  expect(repo.upsert).not.toHaveBeenCalled();
  expect(manager.query).toHaveBeenCalledTimes(1);
});
