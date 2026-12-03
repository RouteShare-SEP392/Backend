import { Processor, WorkerHost } from "@nestjs/bullmq";
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Job } from "bullmq";
import { DataSource } from "typeorm";
import { StorageService } from "../../../core/storage/storage.service";
import {
  BOOKING_RECEIPT_QUEUE,
  RECEIPT_ATTEMPTS,
  BookingReceiptDocumentService,
  bookingReceiptBlobKey,
  type ReceiptSnapshot,
} from "../services/receipts/booking-receipt-document.service";
import { renderBookingReceipt } from "../services/receipts/booking-receipt-template";

@Processor(BOOKING_RECEIPT_QUEUE, { concurrency: 2 })
export class BookingReceiptProcessor extends WorkerHost {
  private readonly logger = new Logger(BookingReceiptProcessor.name);

  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async process(job: Job<{ id: string }>) {
    const { id } = job.data;
    const lease = randomUUID();
    const [row]: {
      snapshot: ReceiptSnapshot;
      passenger_id: string;
      attempts: number;
    }[] = await this.db.query(
      `WITH claimed AS (
           UPDATE booking_receipt_documents d SET lease_id=$2, attempts=attempts+1,
                  next_check_at=now()+interval '2 minutes'
            FROM bookings b WHERE d.id=$1 AND b.id=d.booking_id
              AND d.state='PENDING' AND d.next_check_at<=now() AND d.attempts<$3
            RETURNING d.snapshot, d.attempts, b.passenger_id
         ) SELECT * FROM claimed`,
      [id, lease, RECEIPT_ATTEMPTS],
    );
    if (!row) return;
    try {
      const pdf = await renderBookingReceipt(row.snapshot);
      await this.storage.storeBookingReceipt(
        bookingReceiptBlobKey(row.passenger_id, id),
        row.passenger_id,
        pdf,
      );
      await this.db.query(
        "UPDATE booking_receipt_documents SET state='READY', lease_id=NULL WHERE id=$1 AND lease_id=$2",
        [id, lease],
      );
    } catch {
      this.logger.warn(
        `Receipt ${id} render or upload failed (attempt ${row.attempts}).`,
      );
      await this.db.query(
        `UPDATE booking_receipt_documents SET lease_id=NULL,
          state=CASE WHEN attempts >= $3 THEN 'FAILED' ELSE 'PENDING' END,
          next_check_at=now()+interval '15 seconds'*power(2,attempts-1)
          WHERE id=$1 AND lease_id=$2`,
        [id, lease, RECEIPT_ATTEMPTS],
      );
    }
  }
}

@Injectable()
export class BookingReceiptRecovery implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingReceiptRecovery.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly db: DataSource,
    private readonly documents: BookingReceiptDocumentService,
  ) {}

  onModuleInit() {
    const sweep = () => {
      if (this.running) return;
      this.running = this.recover()
        .catch(() =>
          this.logger.warn(
            "Booking receipt recovery is temporarily unavailable.",
          ),
        )
        .finally(() => {
          this.running = undefined;
        });
    };
    this.timer = setInterval(sweep, 15000);
    this.timer.unref();
    sweep();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  private async recover() {
    await this.db.query(
      "UPDATE booking_receipt_documents SET state='FAILED', lease_id=NULL WHERE state='PENDING' AND next_check_at<=now() AND attempts >= $1",
      [RECEIPT_ATTEMPTS],
    );
    const due: { id: string }[] = await this.db.query(
      "SELECT id FROM booking_receipt_documents WHERE state='PENDING' AND next_check_at<=now() ORDER BY next_check_at, id LIMIT 20",
    );
    await Promise.all(due.map(({ id }) => this.documents.enqueue(id)));
  }
}
