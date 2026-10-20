export const BOOKING_EXCHANGE = 'routeshare.booking.events.v1';
export const WORK_EXCHANGE = 'routeshare.notification.work.v1';
export const QUEUES = ['booking.notifications.v1', 'notification.push.v1'] as const;
export const RETRY_DELAYS = [10000, 60000, 300000] as const;
export function routeFor(name: string) { return name.startsWith('booking.') ? BOOKING_EXCHANGE : WORK_EXCHANGE; }
