import { NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { SettingsService } from "../../settings/services/settings.service";
import { RepeatPassengerPreferencesService } from "./repeat-passenger-preferences.service";

describe("RepeatPassengerPreferencesService", () => {
  const query = jest.fn();
  const database = {
    transaction: (callback: (manager: { query: typeof query }) => unknown) =>
      callback({ query }),
  } as unknown as DataSource;
  const settings = {
    getAppSettings: jest.fn().mockResolvedValue({ repeatPassengerDiscountMaxPercent: 20 }),
  } as unknown as SettingsService;
  const service = new RepeatPassengerPreferencesService(database, settings, {} as never);

  beforeEach(() => query.mockReset());

  it("returns the current cap without writing a rate that now exceeds it", async () => {
    await expect(service.save("driver", "booking", 30)).resolves.toEqual({
      preference: null,
      maxPercent: 20,
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("rejects a booking for which the owner-scoped ALIGHT lookup matched no row", async () => {
    query.mockResolvedValue([]);
    await expect(service.save("driver", "booking", 15)).rejects.toBeInstanceOf(NotFoundException);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["driver", "booking", 15]);
  });
});
