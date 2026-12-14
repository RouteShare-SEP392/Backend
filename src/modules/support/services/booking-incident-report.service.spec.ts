import { GUARDS_METADATA } from "@nestjs/common/constants";
import { GqlJwtGuard } from "../../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { BookingIncidentReportResolver } from "../booking-incident-report.resolver";
import { ChatReportEvidenceReader } from "../../chat/services/chat-report-evidence.reader";
import { BookingIncidentReportService } from "./booking-incident-report.service";

const bookingId = "aefdef34-1134-4378-8de7-b358de0393dc";
const reportCreatedAt = new Date("2026-11-17T10:00:00Z");
const requestId = "b0c5e834-af04-483e-8735-44cd140704ed";

it("denies a non-participant without consulting or modifying chat access", async () => {
  const query = jest.fn().mockResolvedValue([]);
  const service = new BookingIncidentReportService(
    { query } as never,
    new ChatReportEvidenceReader({ query } as never),
  );
  await expect(
    service.submit("actor", bookingId, requestId, "Sự cố"),
  ).rejects.toThrow("Không tìm thấy lượt đặt.");
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("IN (b.passenger_id, t.driver_id)"),
    [bookingId, "actor", requestId, "Sự cố"],
  );
});

it("returns the accepted report for the same description and rejects conflicting reuse", async () => {
  const report = { bookingId, description: "Sự cố" };
  const query = jest.fn().mockResolvedValue([report]);
  const service = new BookingIncidentReportService(
    { query } as never,
    new ChatReportEvidenceReader({ query } as never),
  );
  await expect(
    service.submit("actor", bookingId, requestId, " Sự cố "),
  ).resolves.toEqual(report);
  await expect(
    service.submit("actor", bookingId, requestId, "Khác"),
  ).rejects.toThrow("Mã báo cáo đã được sử dụng.");
});

it("scopes the admin evidence query to the booking attached to a valid report", async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([
      { id: requestId, bookingId, createdAt: reportCreatedAt },
    ])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);
  const service = new BookingIncidentReportService(
    { query } as never,
    new ChatReportEvidenceReader({ query } as never),
  );
  await expect(service.detail(requestId)).resolves.toMatchObject({
    bookingId,
    messages: [],
  });
  expect(query).toHaveBeenNthCalledWith(
    2,
    expect.stringContaining("WHERE chat.booking_id = $1"),
    [bookingId, null, reportCreatedAt],
  );
  expect(
    Reflect.getMetadata(
      GUARDS_METADATA,
      BookingIncidentReportResolver.prototype.adminBookingIncidentReport,
    ),
  ).toEqual([GqlJwtGuard, RolesGuard]);
});

it("copies only selected eligible messages and keeps existing expiry on retries", async () => {
  const query = jest.fn().mockResolvedValue([{ count: 1 }]);
  const service = new BookingIncidentReportService(
    { query } as never,
    new ChatReportEvidenceReader({ query } as never),
  );
  await expect(service.saveEvidence(requestId, [bookingId], requestId)).resolves.toBe(1);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("interval '720 hours'"),
    [requestId, [bookingId], requestId],
  );
  const sql = query.mock.calls[0][0];
  expect(sql).toContain("chat.booking_id = report.booking_id");
  expect(sql).toContain("msg.expires_at > statement_timestamp()");
  expect(sql).toContain("ON CONFLICT (report_id, message_id) DO NOTHING");
});

it("enforces description 2000-char, list pagination 1..50, and evidence 1..50 boundaries", async () => {
  const report = { bookingId, description: "a".repeat(2000) };
  const query = jest.fn().mockResolvedValue([report]);
  const service = new BookingIncidentReportService(
    { query } as never,
    new ChatReportEvidenceReader({ query } as never),
  );
  await expect(service.submit("actor", bookingId, requestId, "a".repeat(2000))).resolves.toEqual(report);
  await expect(service.submit("actor", bookingId, requestId, "a".repeat(2001))).rejects.toThrow("Nội dung báo cáo không hợp lệ.");
  await expect(service.submit("actor", bookingId, requestId, "   ")).rejects.toThrow("Nội dung báo cáo không hợp lệ.");
  await expect(service.list(0)).rejects.toThrow("Tham số tải báo cáo không hợp lệ.");
  await expect(service.list(51)).rejects.toThrow("Tham số tải báo cáo không hợp lệ.");
  await expect(service.saveEvidence(requestId, [], requestId)).rejects.toThrow("Danh sách tin nhắn không hợp lệ.");
  await expect(service.saveEvidence(requestId, Array.from({ length: 51 }, () => bookingId), requestId)).rejects.toThrow("Danh sách tin nhắn không hợp lệ.");
});
