import { createGlobalValidationPipe } from "../../../common/pipes/validation.pipe";
import {
  CancelDriverTripInput,
  ChangeTripInput,
  PreviewTripChangeInput,
} from "./trip-change.input";

const v4 = "11111111-1111-4111-8111-111111111111";
const v8 = "22222222-2222-8222-8222-222222222222";
const cancel = { clientRequestId: v4, explanation: "Bận việc" };
const preview = { departureTime: "2030-01-01T04:00:00Z" };
const pipe = createGlobalValidationPipe();

describe.each([
  { metatype: CancelDriverTripInput, fields: cancel },
  { metatype: PreviewTripChangeInput, fields: preview },
  {
    metatype: ChangeTripInput,
    fields: { ...preview, clientRequestId: v4, previewFingerprint: "preview" },
  },
])("$metatype.name", ({ metatype, fields }) => {
  const validate = (tripId: string, overrides = {}) =>
    pipe.transform(
      { ...fields, tripId, expectedRevision: 1, ...overrides },
      { type: "body", metatype },
    );

  it.each([v4, v8])("accepts published trip %s", async (id) => {
    await expect(validate(id)).resolves.toMatchObject({ tripId: id });
  });

  it.each([
    "invalid",
    v4.replace("-4111", "-5111"),
    "22222222-2222-8222-0222-222222222222",
  ])("rejects invalid or unsupported trip ID %s", async (id) => {
    await expect(validate(id)).rejects.toMatchObject({ status: 400 });
  });

  if ("clientRequestId" in fields) {
    it("still requires a v4 request ID", async () => {
      await expect(validate(v4, { clientRequestId: v8 })).rejects.toMatchObject(
        {
          status: 400,
        },
      );
    });
  }
});
