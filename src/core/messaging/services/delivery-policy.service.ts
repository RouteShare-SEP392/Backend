import { PermanentMessageError } from '../contracts/event-envelope';
import { RETRY_DELAYS } from '../contracts/messaging.constants';
export function retryDestination(queue: string, attempt: number, error: unknown): string {
    if (!Number.isInteger(attempt) || attempt < 0 || attempt >= RETRY_DELAYS.length || error instanceof PermanentMessageError)
        return `${queue}.dlq`;
    return `${queue}.retry.${RETRY_DELAYS[attempt]}`;
}
