import PDFDocument = require("pdfkit");
import { join } from "node:path";
import {
  formatRecordedVnd,
  moneyCents,
  moneyText,
} from "../../engines/finalized-fare.engine";
import type { ReceiptSnapshot } from "./booking-receipt-document.service";

const green = "#145844";
const ink = "#172A25";
const muted = "#4F635C";
const soft = "#EDF6F1";
const amber = "#E1AE49";
const money = formatRecordedVnd;
const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short",
});
const time = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function drawJourney(doc: PDFKit.PDFDocument, x: number, y: number) {
  doc.save().translate(x, y);
  doc.circle(71, 28, 25).fill("#28755B");
  doc.circle(27, 20, 5).fill("#F4CB97");
  doc.circle(94, 13, 5).fill("#F4CB97");
  doc.roundedRect(21, 26, 12, 19, 5).fill("#F6D47F");
  doc.roundedRect(88, 19, 12, 22, 5).fill("#95D7B9");
  doc
    .moveTo(42, 38)
    .lineTo(52, 24)
    .lineTo(73, 24)
    .lineTo(83, 38)
    .closePath()
    .fill("#B1E5CC");
  doc.roundedRect(34, 35, 61, 18, 7).fill("#FFFFFF");
  doc.circle(47, 53, 6).fill("#233E36");
  doc.circle(82, 53, 6).fill("#233E36");
  doc.restore();
}

function drawPaymentIcon(
  doc: PDFKit.PDFDocument,
  method: ReceiptSnapshot["method"],
  x: number,
  y: number,
) {
  doc.save().translate(x, y).lineWidth(1.4).strokeColor(green);
  if (method === "CASH") {
    doc.roundedRect(1, 4, 17, 11, 2).stroke();
    doc.circle(9.5, 9.5, 2.2).stroke();
  } else if (method === "BANK_TRANSFER") {
    doc.moveTo(1, 6).lineTo(9, 1).lineTo(17, 6).closePath().stroke();
    for (const column of [4, 9, 14])
      doc.moveTo(column, 8).lineTo(column, 14).stroke();
    doc.moveTo(1, 16).lineTo(17, 16).stroke();
  } else if (method === "WALLET") {
    doc.roundedRect(1, 3, 17, 13, 3).stroke();
    doc.roundedRect(11, 7, 7, 5, 2).stroke();
  } else {
    doc.circle(9, 9, 7).stroke();
    doc.moveTo(9, 8).lineTo(9, 12).stroke();
    doc.circle(9, 5.5, 0.6).fill(green);
  }
  doc.restore();
}

export async function renderBookingReceipt(
  snapshot: ReceiptSnapshot,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 42,
    info: { Title: "Biên nhận thanh toán chuyến đi", Author: "RouteShare" },
  });
  doc.registerFont(
    "regular",
    join(__dirname, "assets", "BeVietnamPro-Regular.ttf"),
  );
  doc.registerFont("bold", join(__dirname, "assets", "BeVietnamPro-Bold.ttf"));
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.once("error", reject);
  });
  const x = 42;
  const width = doc.page.width - 2 * x;
  let y = 42;
  const ensure = (height: number) => {
    if (y + height <= doc.page.height - 42) return;
    doc.addPage();
    y = 42;
  };
  const text = (value: string, size = 11, bold = false, color = ink) => {
    doc
      .font(bold ? "bold" : "regular")
      .fontSize(size)
      .fillColor(color);
    ensure(doc.heightOfString(value, { width }) + 8);
    doc.text(value, x, y, { width });
    y = doc.y + 8;
  };
  const line = (label: string, value: string) => {
    ensure(24);
    doc
      .font("regular")
      .fontSize(10.5)
      .fillColor(muted)
      .text(label, x, y, { width: width * 0.58 });
    doc
      .font("bold")
      .fillColor(ink)
      .text(value, x + width * 0.58, y, {
        width: width * 0.42,
        align: "right",
      });
    y += 22;
  };

  doc.roundedRect(x, y, width, 126, 16).fill(green);
  doc
    .font("bold")
    .fontSize(13)
    .fillColor("#A6E1C5")
    .text("RouteShare", x + 20, y + 17);
  doc
    .fontSize(21)
    .fillColor("#FFFFFF")
    .text("Biên nhận thanh toán\nchuyến đi", x + 20, y + 40, {
      width: width - 160,
    });
  drawJourney(doc, x + width - 128, y + 37);
  y += 142;

  doc.roundedRect(x, y, width, 73, 12).fill(soft);
  doc
    .font("regular")
    .fontSize(11)
    .fillColor(green)
    .text("Tổng đã thanh toán", x + 16, y + 12);
  doc
    .font("bold")
    .fontSize(26)
    .fillColor(green)
    .text(money(snapshot.amount), x + 16, y + 30, { width: width - 32 });
  y += 90;
  text(`Mã lượt đặt  ${snapshot.booking_id}`, 9, false, muted);
  text(`Hành khách  ${snapshot.passenger_name}`, 11);

  if (snapshot.rating) {
    y += 4;
    text(`Đánh giá của bạn  ${snapshot.rating}/5`, 11, true);
    if (snapshot.comment) text(snapshot.comment, 10, false, muted);
  }

  y += 8;
  ensure(66);
  text("Chi tiết thanh toán", 14, true);
  const paid = moneyCents(snapshot.amount);
  const base =
    snapshot.base_amount === null ? null : moneyCents(snapshot.base_amount);
  const discount =
    snapshot.discount_amount === null
      ? 0n
      : moneyCents(snapshot.discount_amount);
  const fee =
    snapshot.fee_in_payable && snapshot.platform_fee
      ? moneyCents(snapshot.platform_fee)
      : 0n;
  const adjustment = base === null ? 0n : paid - (base + fee - discount);
  if (
    base !== null &&
    (adjustment === 0n ||
      (snapshot.fee_in_payable && adjustment >= -5000n && adjustment <= 5000n))
  ) {
    line("Chi phí chuyến đi", money(snapshot.base_amount!));
    if (fee > 0n) line("Phí nền tảng", money(moneyText(fee)));
    if (discount > 0n) line("Ưu đãi", `−${money(snapshot.discount_amount!)}`);
    if (adjustment !== 0n)
      line(
        "Làm tròn",
        `${adjustment < 0n ? "−" : "+"}${money(moneyText(adjustment < 0n ? -adjustment : adjustment))}`,
      );
  }
  line("Đã thanh toán", money(snapshot.amount));
  ensure(39);
  drawPaymentIcon(doc, snapshot.method, x, y);
  const method =
    snapshot.method === "CASH"
      ? "Tiền mặt"
      : snapshot.method === "BANK_TRANSFER"
        ? "Chuyển khoản"
        : snapshot.method === "WALLET"
          ? "Ví RouteShare"
          : "Phương thức chưa được ghi nhận";
  doc
    .font("bold")
    .fontSize(10.5)
    .fillColor(ink)
    .text(method, x + 26, y + 2, { width: width - 26 });
  doc
    .font("regular")
    .fontSize(9)
    .fillColor(muted)
    .text(dateTime.format(new Date(snapshot.paid_at)), x + 26, y + 19);
  y += 47;

  ensure(105);
  text("Chuyến đi của bạn", 14, true);
  if (snapshot.distance_meters && snapshot.distance_meters > 0) {
    text(
      `Quãng đường đã đặt  ${(snapshot.distance_meters / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} km`,
      9,
      false,
      muted,
    );
  }
  for (const [label, address, at, color] of [
    ["Điểm đón", snapshot.pickup, snapshot.boarded_at, green],
    ["Điểm trả", snapshot.dropoff, snapshot.alighted_at, amber],
  ] as const) {
    doc.font("bold").fontSize(11);
    ensure(doc.heightOfString(address, { width: width - 18 }) + 30);
    doc.circle(x + 4, y + 7, 4).fill(color);
    doc
      .font("regular")
      .fontSize(9)
      .fillColor(muted)
      .text(
        at ? `${label}  ·  ${time.format(new Date(at))}` : label,
        x + 17,
        y,
      );
    doc
      .font("bold")
      .fontSize(11)
      .fillColor(ink)
      .text(address, x + 17, y + 13, { width: width - 17 });
    y = doc.y + 12;
  }
  y += 6;
  text("RouteShare  ·  Biên nhận thanh toán chuyến đi", 9, false, muted);
  doc.end();
  return output;
}
