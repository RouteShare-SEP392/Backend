import type { Queue } from "bullmq";
import type { DataSource } from "typeorm";
import type { StorageService } from "../../../../core/storage/storage.service";
import { BookingReceiptDocumentService } from "./booking-receipt-document.service";

jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => undefined }));

describe(BookingReceiptDocumentService.name, () => {
  const query = jest.fn();
  const readLink = jest.fn();
  const enqueue = jest.fn();
  const db = {
    query,
    transaction: (run: (manager: { query: typeof query }) => unknown) =>
      run({ query }),
  } as unknown as DataSource;
  const service = new BookingReceiptDocumentService(
    db,
    { getReadSasUrl: readLink } as unknown as StorageService,
    { add: enqueue } as unknown as Queue,
  );

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("does not generate a document for a booking outside the passenger scope", async () => {
    query.mockResolvedValue([]);
    await expect(service.request("actor", "booking")).rejects.toThrow(
      "Không tìm thấy lượt đặt.",
    );
    expect(query.mock.calls.every((call) => call[1][1] === "actor")).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("enqueues by durable document ID and versions by the recorded review", async () => {
    query
      .mockResolvedValueOnce([
        { booking_id: "booking", amount: "63000.00", review_id: "review" },
      ])
      .mockResolvedValueOnce([{ id: "document", state: "PENDING" }]);
    await expect(service.request("actor", "booking")).resolves.toEqual({
      id: "document",
      state: "PENDING",
    });
    expect(query.mock.calls[1][1][1]).toBe("6:review");
    expect(enqueue).toHaveBeenCalledWith(
      "render",
      { id: "document" },
      expect.objectContaining({ jobId: "document" }),
    );
  });

  it("only signs a ready receipt accessible to the passenger", async () => {
    query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "document", state: "READY" }]);
    await expect(
      service.status("other", "document", true, true),
    ).rejects.toThrow("Không tìm thấy biên nhận.");
    expect(readLink).not.toHaveBeenCalled();
    readLink.mockResolvedValueOnce("https://storage.example/receipt.pdf");
    await expect(
      service.status("actor", "document", true, true),
    ).resolves.toMatchObject({
      downloadUrl: "https://storage.example/receipt.pdf",
    });
    expect(readLink).toHaveBeenCalledWith(
      "uploads/actor/booking_receipt/document.pdf",
      "actor",
      "BOOKING_RECEIPT",
      true,
    );
  });
});
