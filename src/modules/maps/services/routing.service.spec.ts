import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { RoutingService } from "./routing.service";
import { RedisService } from "../../../core/redis/redis.service";

describe("RoutingService (Goong Maps)", () => {
  let service: RoutingService;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: any) => {
      if (key === "GOONG_API_KEY") return "test-goong-key";
      return defaultValue;
    }),
  };

  const mockRedisService = {
    getJson: jest.fn(),
    setJson: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedisService.getJson.mockResolvedValue(null);
    mockRedisService.setJson.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RoutingService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    service = module.get<RoutingService>(RoutingService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("should return cached route if available in Redis without calling API", async () => {
    const cachedRoute = {
      distanceMeters: 18500,
      distanceKm: 18.5,
      durationSeconds: 2100,
      durationMinutes: 35,
      polyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
      points: [
        { latitude: 10.8411, longitude: 106.8099 },
        { latitude: 10.7769, longitude: 106.7009 },
      ],
    };
    mockRedisService.getJson.mockResolvedValueOnce(cachedRoute);

    const fetchSpy = jest.spyOn(global, "fetch");
    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result).toEqual(cachedRoute);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("should call Goong Direction API and parse distance, duration, and polyline points", async () => {
    const mockGoongResponse = {
      routes: [
        {
          overview_polyline: {
            points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
          },
          legs: [
            {
              distance: { text: "18.5 km", value: 18500 },
              duration: { text: "35 mins", value: 2100 },
            },
          ],
        },
      ],
    };

    jest.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockGoongResponse,
    } as Response);

    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result.distanceMeters).toBe(18500);
    expect(result.durationSeconds).toBe(2100);
    expect(result.distanceKm).toBe(18.5);
    expect(result.durationMinutes).toBe(35);
    expect(result.polyline).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(mockRedisService.setJson).toHaveBeenCalledWith(
      expect.stringContaining(
        "route:goong:v4:10.8411,106.8099:10.7769,106.7009",
      ),
      result,
      86400,
    );
  });

  it("returns a Vietnamese error without switching provider or caching an estimate", async () => {
    const fetchSpy = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new Error("Network error"));
    await expect(
      service.computeRoute(
        { latitude: 10.8411, longitude: 106.8099 },
        { latitude: 10.7769, longitude: 106.7009 },
      ),
    ).rejects.toThrow("Không thể tính lộ trình bằng Goong. Vui lòng thử lại.");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(mockRedisService.setJson).not.toHaveBeenCalled();
  });

  it("reports missing configuration without requesting an external provider", async () => {
    const unconfigured = new RoutingService(
      { get: () => "" } as unknown as ConfigService,
      mockRedisService as unknown as RedisService,
    );
    const fetchSpy = jest.spyOn(global, "fetch");
    await expect(
      unconfigured.computeRoute(
        { latitude: 10.8411, longitude: 106.8099 },
        { latitude: 10.7769, longitude: 106.7009 },
      ),
    ).rejects.toThrow(
      "Chưa cấu hình dịch vụ lộ trình Goong. Vui lòng thử lại sau.",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([403, 429, 500])(
    "does not silently estimate a route on Goong HTTP %s",
    async (status) => {
      const fetchSpy = jest
        .spyOn(global, "fetch")
        .mockResolvedValue({ ok: false, status } as Response);
      await expect(
        service.computeRoute(
          { latitude: 10.8411, longitude: 106.8099 },
          { latitude: 10.7769, longitude: 106.7009 },
        ),
      ).rejects.toThrow(
        "Không thể tính lộ trình bằng Goong. Vui lòng thử lại.",
      );
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(mockRedisService.setJson).not.toHaveBeenCalled();
    },
  );

  it("should decode encoded polyline into array of lat/lng points", () => {
    const encoded = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
    const points = (service as any).decodePolyline(encoded);
    expect(points.length).toBeGreaterThan(1);
    expect(points[0]).toHaveProperty("latitude");
    expect(points[0]).toHaveProperty("longitude");
    expect(points[0].latitude).toBeCloseTo(38.5, 5);
    expect(points[0].longitude).toBeCloseTo(-120.2, 5);
  });
});
