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

function drawStar(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  filled: boolean,
) {
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const radius = i % 2 ? 2.5 : 5.5;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (!i) doc.moveTo(px, py);
    else doc.lineTo(px, py);
  }
  doc.closePath().fill(filled ? "#B87615" : "#CDD9D3");
}

function drawDriver(doc: PDFKit.PDFDocument, x: number, y: number) {
  doc.save().translate(x, y);
  doc.circle(0, 0, 14).fill("#DCEFE6");
  doc.path("M-9 9Q-8 3 0 3Q8 3 9 9Q0 14-9 9Z").fill("#498F77");
  doc.roundedRect(-2, 1, 4, 5, 2).fill("#E4A376");
  doc.ellipse(0, -3, 6.5, 7).fill("#4A2F25");
  doc.path("M-5 -5Q0-5 3-8Q6-5 5-1Q4 4 0 4Q-4 4-5-1Z").fill("#F3C49D");
  doc.circle(-2.2, -2.5, 0.55).fill("#4A2F25");
  doc.circle(2.2, -2.5, 0.55).fill("#4A2F25");
  doc.path("M-2.3-.2Q0 2.6 2.3-.2Q0 .4-2.3-.2Z").fill("#A4513A");
  doc.path("M-6.3-5.6Q-6.4-11.7 0-11.7Q5.8-11.7 6.3-6.2L-6.3-5.6Z").fill(green);
  doc.path("M-6.3-6.3Q-.4-7.7 7.4-6.3Q9.3-5.7 7.5-5Q.5-5.4-6.3-5Z").fill("#347C64");
  doc.circle(0, 8, 4).lineWidth(1.5).fillAndStroke("#DCEFE6", green);
  doc.path("M-3 7L0 8.5L3 7M0 8.5V11").lineWidth(1).stroke(green);
  doc.circle(-4, 7.3, 1).fill("#F3C49D");
  doc.circle(4, 7.3, 1).fill("#F3C49D");
  doc.restore();
}

function drawDiscount(doc: PDFKit.PDFDocument, x: number, y: number) {
  doc.save().translate(x, y).lineWidth(1).strokeColor(green);
  doc.path("M1 2H8L14 8L8 14L1 7Z").stroke();
  doc.circle(4, 5, 0.9).fill(green);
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
  const line = (label: string, value: string, discountIcon = false) => {
    ensure(24);
    if (discountIcon) drawDiscount(doc, x, y);
    doc
      .font("regular")
      .fontSize(10.5)
      .fillColor(muted)
      .text(label, x + (discountIcon ? 19 : 0), y, {
        width: width * 0.58 - 19,
      });
    doc
      .font("bold")
      .fillColor(ink)
      .text(value, x + width * 0.58, y, {
        width: width * 0.42,
        align: "right",
      });
    y += 22;
  };

  doc.roundedRect(x, y, width, 151, 16).fill(green);
  doc
    .font("bold")
    .fontSize(13)
    .fillColor("#A6E1C5")
    .text("RouteShare", x + 20, y + 17);
  doc
    .fontSize(21)
    .fillColor("#FFFFFF")
    .text("Biên nhận thanh toán\nchuyến đi", x + 20, y + 40, {
      width: width - 241,
    });
  doc.image(
    join(__dirname, "assets", "receipt-carpool.png"),
    x + width - 239,
    y + 8,
    {
      fit: [232, 138],
      align: "center",
      valign: "center",
    },
  );
  y += 164;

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
    ensure(43);
    drawDriver(doc, x + 14, y + 15);
    doc
      .font("bold")
      .fontSize(11)
      .fillColor(ink)
      .text("Đánh giá tài xế", x + 36, y);
    for (let i = 0; i < 5; i++)
      drawStar(doc, x + 41 + i * 14, y + 22, i < snapshot.rating);
    doc
      .font("bold")
      .fontSize(9)
      .fillColor(muted)
      .text(`${snapshot.rating}/5`, x + 115, y + 16);
    y += 36;
    if (snapshot.comment?.trim()) {
      const comment = `“${snapshot.comment.trim()}”`;
      const commentWidth = width - 24;
      doc.font("regular").fontSize(10);
      const height = doc.heightOfString(comment, { width: commentWidth }) + 16;
      ensure(height + 6);
      if (height <= doc.page.height - 84)
        doc.roundedRect(x, y, width, height, 8).fill(soft);
      doc.fillColor(ink).text(comment, x + 12, y + 8, { width: commentWidth });
      y = doc.y + 11;
    }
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
    if (discount > 0n)
      line("Ưu đãi", `−${money(snapshot.discount_amount!)}`, true);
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
  const stops = [
    ["Điểm đón", snapshot.pickup, snapshot.boarded_at, green],
    ["Điểm trả", snapshot.dropoff, snapshot.alighted_at, "#C25642"],
  ] as const;
  doc.font("bold").fontSize(11);
  const pickupHeight =
    doc.heightOfString(snapshot.pickup, { width: width - 18 }) + 25;
  const dropoffHeight =
    doc.heightOfString(snapshot.dropoff, { width: width - 18 }) + 30;
  if (pickupHeight + dropoffHeight <= doc.page.height - 84) {
    ensure(pickupHeight + dropoffHeight);
    doc
      .save()
      .strokeColor("#B7CFC4")
      .lineWidth(1.15)
      .moveTo(x + 4, y + 7)
      .lineTo(x + 4, y + pickupHeight + 7)
      .stroke()
      .restore();
  }
  for (const [label, address, at, color] of stops) {
    doc.font("bold").fontSize(11);
    ensure(doc.heightOfString(address, { width: width - 18 }) + 30);
    doc.circle(x + 4, y + 7, 4.5).fill(color);
    doc.circle(x + 4, y + 7, 1.6).fill("#FFFFFF");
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
