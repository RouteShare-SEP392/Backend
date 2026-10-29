import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomInt, randomUUID } from "crypto";
import { RedisService } from "../../../core/redis/redis.service";
@Injectable()
export class BoardingCodeService {
  constructor(private readonly redis: RedisService) {}
  async consumeIssueQuota(actor: string): Promise<void> {
    let n: unknown;
    try {
      n = await this.redis.evalStrict(
        "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],60) end;return n",
        [`boarding:request-budget:${actor}`],
      );
    } catch {
      throw new ServiceUnavailableException(
        "Chưa lấy được mã đón. Vui lòng thử lại.",
      );
    }
    if (Number(n) > 60)
      throw new ConflictException(
        "Bạn làm mới mã quá nhanh. Thử lại sau một phút.",
      );
  }
  async issue(bookingId: string): Promise<string> {
    try {
      const candidate = `${randomUUID()}:${String(randomInt(10000)).padStart(4, "0")}`;
      const stored = await this.redis.evalStrict(
        `local old=redis.call('GET',KEYS[1]);if old then return old end;redis.call('SET',KEYS[1],ARGV[1],'EX',86400);return ARGV[1]`,
        [`boarding:code:${bookingId}`],
        [candidate],
      );
      return String(stored).slice(-4);
    } catch {
      throw new ServiceUnavailableException(
        "Chưa lấy được mã đón. Vui lòng kết nối lại.",
      );
    }
  }
  async verify(bookingId: string, code: string): Promise<string> {
    if (!/^\d{4}$/.test(code))
      throw new BadRequestException("Mã đón gồm đúng 4 chữ số.");
    let result: unknown;
    try {
      result = await this.redis.evalStrict(
        `
   local n=tonumber(redis.call('GET',KEYS[2]) or '0');if n>=5 then return -2 end;
   local value=redis.call('GET',KEYS[1]);if not value then return -3 end;
   if string.sub(value,-4)==ARGV[1] then return value end;
   local k=redis.call('INCR',KEYS[2]);if k==1 then redis.call('EXPIRE',KEYS[2],300) end;return -1`,
        [`boarding:code:${bookingId}`, `boarding:attempts:${bookingId}`],
        [code],
      );
    } catch {
      throw new ServiceUnavailableException(
        "Không xác nhận được mã đón. Kiểm tra kết nối.",
      );
    }
    if (typeof result !== "string")
      throw new ConflictException(
        result === -2
          ? "Đã nhập sai nhiều lần. Thử lại sau 5 phút."
          : result === -3
            ? "Mã đón đã hết hiệu lực. Khách cần mở lại mã đón."
            : "Mã đón không chính xác.",
      );
    return result;
  }
  async invalidate(bookingId: string, verified?: string): Promise<void> {
    try {
      await this.redis.evalStrict(
        `if ARGV[1]=='' or redis.call('GET',KEYS[1])==ARGV[1] then redis.call('DEL',KEYS[1]) end;return 1`,
        [`boarding:code:${bookingId}`],
        [verified ?? ""],
      );
    } catch {
      /* PostgreSQL state already revokes access. */
    }
  }
}
