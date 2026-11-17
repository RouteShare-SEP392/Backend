export type ChatAccess = 'NONE' | 'READ' | 'SEND';

const READ_WINDOW_MS = 24 * 60 * 60 * 1000;

export class ChatAccessService {
  resolve(
    participantIds: readonly [string, string],
    accountId: string,
    sendCutoff: Date | null,
    now: Date,
  ): ChatAccess {
    if (!participantIds.includes(accountId)) return 'NONE';
    if (!sendCutoff || now < sendCutoff) return 'SEND';
    return now.getTime() - sendCutoff.getTime() < READ_WINDOW_MS
      ? 'READ'
      : 'NONE';
  }

  sendCutoff(eventTime: Date, graceMinutes: number): Date {
    return new Date(eventTime.getTime() + graceMinutes * 60_000);
  }
}
