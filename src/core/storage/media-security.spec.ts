jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {
    constructor(private readonly config: Record<string, unknown> = {}) {}
    get(key: string, fallback?: unknown) {
      return this.config[key] ?? fallback;
    }
  },
}));
import { ConfigService } from "@nestjs/config";
import { StorageService } from "./storage.service";
import {
  DriverVerificationResolver,
  DriversResolver,
} from "../../modules/drivers/drivers.resolver";
import {
  VehicleVerificationResolver,
  VehiclesResolver,
} from "../../modules/vehicles/vehicles.resolver";

describe("Media ownership and private KYC reads", () => {
  const storage = new StorageService(
    new ConfigService({
      AZURE_STORAGE_CONNECTION_STRING: `DefaultEndpointsProtocol=https;AccountName=reviewtest;AccountKey=${Buffer.alloc(32, 1).toString("base64")};EndpointSuffix=core.windows.net`,
      AZURE_STORAGE_CONTAINER_NAME: "media",
    }),
  );
  const avatar = "uploads/owner/avatar/photo.jpg";

  it("normalizes legacy URLs and discards old SAS tokens", () => {
    expect(
      storage.normalizeOwnedKey(
        `https://reviewtest.blob.core.windows.net/media/${avatar}?sv=old&sig=old`,
        "owner",
        "AVATAR",
      ),
    ).toBe(avatar);
  });
  it("rejects legacy mock storage URLs instead of trusting fabricated media", () => {
    expect(() =>
      storage.normalizeOwnedKey(
        `https://mock-storage.routeshare.vn/routeshare-dev/${avatar}`,
        "owner",
        "AVATAR",
      ),
    ).toThrow();
  });
  it.each([
    "uploads/other/avatar/photo.jpg",
    "uploads/owner/identity_card/photo.jpg",
    "https://evil.blob.core.windows.net/media/uploads/owner/avatar/photo.jpg",
    "https://reviewtest.blob.core.windows.net/other/uploads/owner/avatar/photo.jpg",
    "uploads/owner/avatar/../identity_card/photo.jpg",
    "https://reviewtest.blob.core.windows.net/media/uploads/owner/avatar/%2Fsecret",
  ])("rejects unauthorized or malformed avatar %s", (value) => {
    expect(() => storage.normalizeOwnedKey(value, "owner", "AVATAR")).toThrow();
  });
  it("re-signs old SAS with read-only permissions and 15-minute expiry", async () => {
    const before = Date.now();
    const url = new URL(
      await storage.getReadSasUrl(
        `https://reviewtest.blob.core.windows.net/media/${avatar}?sv=old&sig=old`,
        "owner",
        "AVATAR",
      ),
    );
    expect(url.searchParams.get("sp")).toBe("r");
    expect(url.searchParams.get("sig")).not.toBe("old");
    expect(
      new Date(url.searchParams.get("se")!).getTime() - before,
    ).toBeGreaterThan(899000);
    expect(
      new Date(url.searchParams.get("se")!).getTime() - before,
    ).toBeLessThanOrEqual(901000);
  });
  it("upload response is short-lived and normalizable for persistence", async () => {
    const result = await storage.getPresignedUploadUrl("owner", {
      purpose: "IDENTITY_CARD",
      fileName: "photo.jpg",
      mimeType: "image/jpeg",
    });
    expect(
      storage.normalizeOwnedKey(result.fileUrl, "owner", "IDENTITY_CARD"),
    ).toBe(result.key);
    expect(new URL(result.fileUrl).searchParams.get("sp")).toBe("r");
  });

  it("only signs the passenger's receipt and controls the browser download mode", async () => {
    const key = "uploads/owner/booking_receipt/document.pdf";
    await expect(storage.getReadSasUrl(key, "other", "BOOKING_RECEIPT", true)).rejects.toThrow();
    const link = new URL(await storage.getReadSasUrl(key, "owner", "BOOKING_RECEIPT", true));
    expect(link.searchParams.get("sp")).toBe("r");
    expect(link.searchParams.get("rscd")).toContain("attachment;");
    expect(link.searchParams.get("rscc")).toBe("private, no-store");
    const view = new URL(await storage.getReadSasUrl(key, "owner", "BOOKING_RECEIPT"));
    expect(view.searchParams.has("rscd")).toBe(false);
  });

  const docs = [
    {
      resolver: new DriverVerificationResolver(storage),
      doc: {
        type: "IDENTITY_CARD",
        frontPhotoUrl: "uploads/owner/identity_card/photo.jpg",
        documentNumber: "012345678901",
        driverProfile: { userId: "owner" },
      },
    },
    {
      resolver: new VehicleVerificationResolver(storage),
      doc: {
        frontPhotoUrl: "uploads/owner/vehicle_registration/photo.jpg",
        documentNumber: "012345",
        vehicle: { driverProfile: { userId: "owner" } },
      },
    },
  ];
  it.each(docs)(
    "allows document owner and verified admin",
    async ({ resolver, doc }) => {
      for (const actor of [
        { userId: "owner", role: "USER" },
        { userId: "admin", role: "ADMIN" },
      ]) {
        expect(await resolver.frontPhotoUrl(doc as any, actor)).toContain(
          "sig=",
        );
        expect(resolver.documentNumber(doc as any, actor)).toBe(
          doc.documentNumber,
        );
      }
    },
  );
  it.each(docs)(
    "denies outsiders and unauthenticated reads before signing",
    ({ resolver, doc }) => {
      for (const actor of [{ userId: "other", role: "USER" }, null]) {
        expect(() =>
          resolver.frontPhotoUrl(doc as any, actor as any),
        ).toThrow();
        expect(() =>
          resolver.documentNumber(doc as any, actor as any),
        ).toThrow();
      }
    },
  );
  it("protects nested KYC collections, including document numbers", () => {
    const drivers = new DriversResolver({} as any, storage);
    const vehicles = new VehiclesResolver({} as any, storage);
    expect(() =>
      drivers.verifications({ userId: "owner", verifications: [] } as any, {
        userId: "other",
      }),
    ).toThrow();
    expect(() =>
      vehicles.verifications(
        { driverProfile: { userId: "owner" }, verifications: [] } as any,
        { userId: "other" },
      ),
    ).toThrow();
  });
  it("fails closed when owner relation is missing", () => {
    expect(() =>
      docs[0].resolver.frontPhotoUrl(
        { ...docs[0].doc, driverProfile: undefined } as any,
        {
          userId: "admin",
          role: "ADMIN",
        },
      ),
    ).toThrow();
  });
});
