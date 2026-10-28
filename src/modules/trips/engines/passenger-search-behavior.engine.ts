export type BehaviorTripRecord = {
  pickupLatitude: number;
  pickupLongitude: number;
  dropoffLatitude: number;
  dropoffLongitude: number;
  seatsBooked: number;
  plannedPickupTime: Date;
};

export type PassengerBehaviorProfile = {
  sampleCount: number;
  centroidPickupLat: number;
  centroidPickupLng: number;
  centroidDropoffLat: number;
  centroidDropoffLng: number;
  medianSeats: number;
  medianPickupHourVn: number;
};

const VIETNAM_OFFSET_MS = 7 * 3600000;

export function vietnamHour(date: Date): number {
  const shifted = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  return shifted.getUTCHours();
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildPassengerBehaviorProfile(records: BehaviorTripRecord[]): PassengerBehaviorProfile | null {
  if (!records.length) return null;
  let pickupLat = 0;
  let pickupLng = 0;
  let dropoffLat = 0;
  let dropoffLng = 0;
  const seats: number[] = [];
  const hours: number[] = [];
  for (const row of records) {
    pickupLat += row.pickupLatitude;
    pickupLng += row.pickupLongitude;
    dropoffLat += row.dropoffLatitude;
    dropoffLng += row.dropoffLongitude;
    seats.push(row.seatsBooked);
    hours.push(vietnamHour(row.plannedPickupTime));
  }
  const n = records.length;
  return {
    sampleCount: n,
    centroidPickupLat: pickupLat / n,
    centroidPickupLng: pickupLng / n,
    centroidDropoffLat: dropoffLat / n,
    centroidDropoffLng: dropoffLng / n,
    medianSeats: median(seats),
    medianPickupHourVn: median(hours),
  };
}

/** Great-circle distance in km (WGS84 approximation). */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export type BehaviorMatchInput = {
  pickupLatitude: number;
  pickupLongitude: number;
  dropoffLatitude: number;
  dropoffLongitude: number;
  plannedPickupTime: Date;
  nearestPickupDistanceKm: number;
  nearestDropoffDistanceKm: number;
  seatsNeeded: number;
};

/** Higher score = better personalized fit. */
export function scoreBehaviorMatch(profile: PassengerBehaviorProfile, match: BehaviorMatchInput): number {
  const routeFit =
    haversineKm(match.pickupLatitude, match.pickupLongitude, profile.centroidPickupLat, profile.centroidPickupLng) +
    haversineKm(match.dropoffLatitude, match.dropoffLongitude, profile.centroidDropoffLat, profile.centroidDropoffLng);
  const hourDelta = Math.abs(vietnamHour(match.plannedPickupTime) - profile.medianPickupHourVn);
  const seatDelta = Math.abs(match.seatsNeeded - profile.medianSeats);
  const walkPenalty = match.nearestPickupDistanceKm + match.nearestDropoffDistanceKm;
  // Weight habit corridor strongest; keep proximity to published route as tie-breaker.
  return 100 - routeFit * 8 - hourDelta * 3 - seatDelta * 4 - walkPenalty * 2;
}
