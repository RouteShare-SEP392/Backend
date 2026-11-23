import { formatPayableVnd } from "../../bookings/engines/finalized-fare.engine";

/** Normalize explicit VND amounts in system messages, including persisted legacy notices. */
export function formatNotificationMoney(body: string): string {
  return body.replace(
    /(?<![\p{L}\p{N}.,])(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?[\t \u00a0]*[đ₫](?![\p{L}\p{N}/])/gu,
    (_token, sign: string, whole: string, fraction: string | undefined) => {
      const amount = formatPayableVnd(whole.replace(/\./g, "") + (fraction ? "." + fraction : ""));
      return sign && amount !== "0 đ" ? sign + amount : amount;
    },
  );
}
