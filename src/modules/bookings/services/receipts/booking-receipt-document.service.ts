import { InjectQueue } from "@nestjs/bullmq";
import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import type { Queue } from "bullmq";
import { DataSource } from "typeorm";
import { StorageService } from "../../../../core/storage/storage.service";

export const BOOKING_RECEIPT_QUEUE = "booking-receipt-pdf";
export const RECEIPT_ATTEMPTS = 4;
const templateVersion = "7";

export interface ReceiptSnapshot {
  booking_id: string;
  passenger_name: string;
  amount: string;
  base_amount: string | null;
  discount_amount: string | null;
  platform_fee: string | null;
  fee_in_payable: boolean;
  pickup_surcharge_vnd?: number;
  method: "CASH" | "BANK_TRANSFER" | "WALLET" | null;
  paid_at: string;
  pickup: string;
  dropoff: string;
  boarded_at: string | null;
  alighted_at: string;
  distance_meters: number | null;
  rating: number | null;
  comment: string | null;
  review_id: string | null;
}

export interface ReceiptDocument {
  id: string;
  state: "PENDING" | "READY" | "FAILED";
}

export function bookingReceiptBlobKey(ownerId: string, documentId: string) {
  return `uploads/${ownerId}/booking_receipt/${documentId}.pdf`;
}

@Injectable()
export class BookingReceiptDocumentService {
  private readonly logger = new Logger(BookingReceiptDocumentService.name);

  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
    @InjectQueue(BOOKING_RECEIPT_QUEUE) private readonly queue: Queue,
  ) {}

  async request(ownerId: string, bookingId: string): Promise<ReceiptDocument> {
    const receipt = await this.db.transaction(async (manager) => {
      const [source]: ReceiptSnapshot[] = await manager.query(
        `SELECT b.id AS booking_id, u.full_name AS passenger_name,
                b.receipt_confirmed_amount::text AS amount, b.base_amount::text,
                b.discount_amount::text, b.platform_fee::text, b.pickup_surcharge_vnd,
                COALESCE(t.journey_fare_policy_version=2,false) AS fee_in_payable,
                b.receipt_method AS method,
                b.receipt_confirmed_at AS paid_at, b.pickup_label AS pickup,
                CASE WHEN EXISTS (
                  SELECT 1 FROM booking_early_dropoff_quotes q
                   WHERE q.booking_id=b.id AND q.completed_at IS NOT NULL
                ) THEN 'Xuống xe sớm' ELSE b.dropoff_label END AS dropoff,
                board.occurred_at AS boarded_at, alight.occurred_at AS alighted_at,
                (SELECT sum((s.end_fraction-s.start_fraction)*l.distance_meters)::double precision
                   FROM booking_segments s JOIN trip_legs l ON l.id=s.trip_leg_id
                  WHERE s.booking_id=b.id) AS distance_meters,
                r.id AS review_id, r.rating, r.comment
           FROM bookings b JOIN users u ON u.id=b.passenger_id JOIN trips t ON t.id=b.trip_id
           JOIN booking_stop_events alight ON alight.booking_id=b.id AND alight.event_type='ALIGHT'
           LEFT JOIN booking_stop_events board ON board.booking_id=b.id AND board.event_type='BOARD'
           LEFT JOIN reviews r ON r.booking_id=b.id AND r.reviewer_id=b.passenger_id
          WHERE b.id=$1 AND b.passenger_id=$2 AND b.fare_status='FINALIZED'
            AND b.receipt_confirmed_at IS NOT NULL AND b.receipt_confirmed_amount>0
            AND b.no_payment_reason IS NULL`,
        [bookingId, ownerId],
      );
      if (!source) {
        const [owned] = await manager.query(
          "SELECT id FROM bookings WHERE id=$1 AND passenger_id=$2",
          [bookingId, ownerId],
        );
        if (!owned) throw new NotFoundException("Không tìm thấy lượt đặt.");
        throw new ConflictException(
          "Chưa đủ điều kiện tạo biên nhận thanh toán.",
        );
      }
      const version = `${templateVersion}:${source.review_id ?? "no-review"}`;
      const [created]: ReceiptDocument[] = await manager.query(
        `INSERT INTO booking_receipt_documents(booking_id, version, snapshot)
         VALUES ($1,$2,$3::jsonb)
         ON CONFLICT (booking_id, version) DO UPDATE SET
           state = CASE WHEN booking_receipt_documents.state='FAILED' THEN 'PENDING' ELSE booking_receipt_documents.state END,
           attempts = CASE WHEN booking_receipt_documents.state='FAILED' THEN 0 ELSE booking_receipt_documents.attempts END,
           next_check_at = CASE WHEN booking_receipt_documents.state='FAILED' THEN now() ELSE booking_receipt_documents.next_check_at END
         RETURNING id, state`,
        [bookingId, version, JSON.stringify(source)],
      );
      return created;
    });
    if (receipt.state === "PENDING")
      void this.enqueue(receipt.id).catch(() => {
        this.logger.warn(
          `Receipt ${receipt.id} will be recovered from PostgreSQL.`,
        );
      });
    return receipt;
  }

  async status(
    ownerId: string,
    id: string,
    download: boolean,
    attachment: boolean,
  ) {
    const [receipt]: ReceiptDocument[] = await this.db.query(
      `SELECT d.id, d.state FROM booking_receipt_documents d JOIN bookings b ON b.id=d.booking_id
       WHERE d.id=$1 AND b.passenger_id=$2`,
      [id, ownerId],
    );
    if (!receipt) throw new NotFoundException("Không tìm thấy biên nhận.");
    const url =
      download && receipt.state === "READY"
        ? await this.storage.getReadSasUrl(
            bookingReceiptBlobKey(ownerId, id),
            ownerId,
            "BOOKING_RECEIPT",
            attachment,
          )
        : undefined;
    return { ...receipt, downloadUrl: url };
  }

  async enqueue(id: string) {
    await this.queue.add(
      "render",
      { id },
      { jobId: id, removeOnComplete: true, removeOnFail: true },
    );
  }
}
