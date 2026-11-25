const field = (tag: string, value: string) =>
  `${tag}${value.length.toString().padStart(2, "0")}${value}`;

export function buildVietQr(
  bin: string,
  account: string,
  amount: string,
  reference: string,
): string {
  const routing = field("00", bin) + field("01", account);
  const merchant =
    field("00", "A000000727") + field("01", routing) + field("02", "QRIBFTTA");
  const payload =
    "000201010212" +
    field("38", merchant) +
    "5303704" +
    field("54", amount) +
    "5802VN" +
    field("62", field("08", reference)) +
    "6304";
  let crc = 0xffff;
  for (const char of payload) {
    crc ^= char.charCodeAt(0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
  }
  return payload + crc.toString(16).toUpperCase().padStart(4, "0");
}
