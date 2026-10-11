import { encodePolyline, decodePolyline } from "./polyline";
it("round trips an ordered route with return visits", () => {
  const points = [
    { latitude: 10.12345, longitude: 106.56789 },
    { latitude: 11, longitude: 107 },
    { latitude: 10.12345, longitude: 106.56789 },
  ];
  expect(decodePolyline(encodePolyline(points))).toEqual(points);
});
it.each(["?", "~~~~~", "\u0000"])(
  "rejects truncated/corrupt encoded geometry %s",
  (value) => {
    expect(() => decodePolyline(value)).toThrow();
  },
);
