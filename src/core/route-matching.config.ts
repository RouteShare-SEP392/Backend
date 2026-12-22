// Engineering limits shared by search, preview and access routing.
// Business controls are resolved by SettingsService for each request.
export const MATCHING = {
  pageSize: 100,
  maxSearchRadiusMeters: 5000,
  maxSearchTimeWindowMinutes: 360,
  searchNeighborMinMeters: 60,
  searchNeighborTargetMeters: 150,
  searchNeighborMaxMeters: 350,
  searchAccessThresholdMeters: 5,
  searchHeadingToleranceDegrees: 120,
  searchScanLimit: 1000,
  searchPairLimit: 21,
  searchAccessRequestLimit: 48,
  searchAccessConcurrency: 6,
  searchAccessBudgetMs: 3500,
  searchAccessTimeoutMs: 1800,
  searchCacheEntries: 256,
  searchCacheTtlSeconds: 300,
  searchWalkingMetersPerMinute: 75,
} as const;
