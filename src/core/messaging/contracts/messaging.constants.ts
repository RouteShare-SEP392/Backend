export const BOOKING_EXCHANGE = 'routeshare.booking.events.v1';
export const QUEUES = ['booking.notifications.v1'] as const;
export const RETRY_DELAYS = [10000, 60000, 300000] as const;
export function routeFor(name: string) {
    if (!name.startsWith('booking.')) throw new Error('Sự kiện không thuộc luồng booking.');
    return BOOKING_EXCHANGE;
}
