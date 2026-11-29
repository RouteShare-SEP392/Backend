jest.mock("@nestjs/config", () => ({ ConfigService: class ConfigService {} }));
import { Test, TestingModule } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { BadRequestException } from "@nestjs/common";
import { StorageService } from "./storage.service";

describe("StorageService", () => {
  let service: StorageService;
  let configService: { get: jest.Mock };

  beforeEach(async () => {
    configService = {
      get: jest.fn((key: string, defaultValue?: any) => {
        if (key === "AZURE_STORAGE_CONNECTION_STRING") return "";
        if (key === "AZURE_STORAGE_CONTAINER_NAME") return "routeshare-media";
        return defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StorageService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<StorageService>(StorageService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("should reject unsupported mime types with BadRequestException", async () => {
    await expect(
      service.getPresignedUploadUrl("uuid-user-1", {
        purpose: "IDENTITY_CARD",
        fileName: "doc.pdf",
        mimeType: "application/pdf",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects uploads when Azure is unavailable instead of returning a fake success URL", async () => {
    await expect(
      service.getPresignedUploadUrl("uuid-user-1", {
        purpose: "IDENTITY_CARD",
        fileName: "front.jpg",
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow("Chức năng tải ảnh chưa khả dụng.");
  });

  it("rejects a support photo uploaded by another reporter", async () => {
    await expect(
      service.validateSupportPhoto(
        "uploads/another-user/support_photo/evidence.jpg",
        "uuid-user-1",
      ),
    ).rejects.toThrow();
  });
});
