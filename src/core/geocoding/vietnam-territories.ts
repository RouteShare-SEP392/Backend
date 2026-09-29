import { PlaceResult } from './dto/place-result.dto';

const HOANG_SA: PlaceResult = {
  placeId: 'vn-hoang-sa',
  label: 'Quần đảo Hoàng Sa, Đà Nẵng, Việt Nam',
  shortLabel: 'Quần đảo Hoàng Sa',
  latitude: 16.833,
  longitude: 112.333,
  city: 'Đà Nẵng',
  district: 'Quần đảo Hoàng Sa',
};

const TRUONG_SA: PlaceResult = {
  placeId: 'vn-truong-sa',
  label: 'Quần đảo Trường Sa, Khánh Hòa, Việt Nam',
  shortLabel: 'Quần đảo Trường Sa',
  latitude: 8.643,
  longitude: 111.923,
  city: 'Khánh Hòa',
  district: 'Quần đảo Trường Sa',
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function matchVietnamTerritorySearch(query: string): PlaceResult[] {
  const q = normalize(query);
  const results: PlaceResult[] = [];

  if (
    q.includes('hoang sa') ||
    q.includes('paracel') ||
    q === 'hs' ||
    q.includes('quần đảo hoàng') ||
    q.includes('quan dao hoang')
  ) {
    results.push(HOANG_SA);
  }

  if (
    q.includes('truong sa') ||
    q.includes('spratly') ||
    q === 'ts' ||
    q.includes('quần đảo trường') ||
    q.includes('quan dao truong')
  ) {
    results.push(TRUONG_SA);
  }

  if (q.includes('bien dong') || q.includes('biển đông') || q.includes('east sea')) {
    results.push(HOANG_SA, TRUONG_SA);
  }

  return results;
}

export function reverseGeocodeVietnamTerritory(
  latitude: number,
  longitude: number,
): PlaceResult | null {
  // Hoàng Sa (~Paracel archipelago)
  if (latitude >= 15.0 && latitude <= 17.8 && longitude >= 110.8 && longitude <= 113.2) {
    return HOANG_SA;
  }

  // Trường Sa (~Spratly archipelago, vùng rộng)
  if (latitude >= 6.5 && latitude <= 12.5 && longitude >= 109.0 && longitude <= 117.5) {
    return TRUONG_SA;
  }

  return null;
}

export function mergeTerritoryResults(
  query: string,
  mapboxResults: PlaceResult[],
  limit: number,
): PlaceResult[] {
  const territory = matchVietnamTerritorySearch(query);
  const seen = new Set<string>();
  const merged: PlaceResult[] = [];

  for (const place of [...territory, ...mapboxResults]) {
    if (seen.has(place.placeId)) continue;
    seen.add(place.placeId);
    merged.push(place);
    if (merged.length >= limit) break;
  }

  return merged;
}

export function findVietnamTerritoryById(placeId: string): PlaceResult | null {
  if (placeId === 'vn-hoang-sa') return HOANG_SA;
  if (placeId === 'vn-truong-sa') return TRUONG_SA;
  return null;
}
