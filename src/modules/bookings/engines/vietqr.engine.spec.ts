import { buildVietQr } from "./vietqr.engine";

it("encodes the destination, whole-VND amount and booking-specific transfer message", () => {
  const qr = buildVietQr("970436", "00123456789", "15750", "RS1234");
  expect(qr).toMatch(
    /^00020101021238550010A000000727012500069704360111001234567890208QRIBFTTA53037045405157505802VN62100806RS12346304[0-9A-F]{4}$/,
  );
});
