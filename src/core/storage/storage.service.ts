import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  BlobServiceClient,
  ContainerClient,
  BlobSASPermissions,
} from "@azure/storage-blob";
import * as crypto from "crypto";
import { PresignedUrlInput } from "./dto/presigned-url.input";
import { PresignedUrlResponse } from "./dto/presigned-url.response";

export type StorageProviderType = "AZURE" | "UNAVAILABLE";

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  // Azure Blob Storage
  private blobServiceClient?: BlobServiceClient;
  private containerClient?: ContainerClient;
  private readonly azureContainerName: string;

  // Active provider
  private readonly storageProvider: StorageProviderType;

  constructor(private readonly configService: ConfigService) {
    const azureConnStr = this.configService.get<string>(
      "AZURE_STORAGE_CONNECTION_STRING",
      "",
    );
    this.azureContainerName = this.configService.get<string>(
      "AZURE_STORAGE_CONTAINER_NAME",
      "routeshare-media",
    );

    if (azureConnStr) {
      try {
        this.blobServiceClient =
          BlobServiceClient.fromConnectionString(azureConnStr);
        this.containerClient = this.blobServiceClient.getContainerClient(
          this.azureContainerName,
        );
        this.storageProvider = "AZURE";
        this.logger.log(
          `✅ Azure Blob Storage configured with container: ${this.azureContainerName}`,
        );
      } catch (err: any) {
        this.logger.error(
          `❌ Failed to initialize Azure Blob Storage: ${err.message}`,
        );
        this.storageProvider = "UNAVAILABLE";
      }
    } else {
      this.storageProvider = "UNAVAILABLE";
      this.logger.warn(
        "Kho lưu trữ chưa được cấu hình. Chức năng tải ảnh chưa khả dụng.",
      );
    }
  }

  async getPresignedUploadUrl(
    userId: string,
    input: PresignedUrlInput,
  ): Promise<PresignedUrlResponse> {
    const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedMimeTypes.includes(input.mimeType)) {
      throw new BadRequestException(
        "Chỉ chấp nhận các định dạng ảnh JPEG, PNG, WEBP.",
      );
    }

    if (
      ![
        "IDENTITY_CARD",
        "DRIVER_LICENSE",
        "VEHICLE_REGISTRATION",
        "AVATAR",
        "VEHICLE_PHOTO",
        "SUPPORT_PHOTO",
      ].includes(input.purpose)
    ) {
      throw new BadRequestException("Mục đích tải ảnh không hợp lệ.");
    }
    const uniqueId = crypto.randomUUID();
    const cleanFileName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const key = `uploads/${userId}/${input.purpose.toLowerCase()}/${uniqueId}-${cleanFileName}`;
    const expiresInSeconds = 900; // 15 mins

    if (this.storageProvider === "AZURE" && this.containerClient) {
      try {
        const blockBlobClient = this.containerClient.getBlockBlobClient(key);
        const expiresOn = new Date(Date.now() + expiresInSeconds * 1000);

        const uploadUrl = await blockBlobClient.generateSasUrl({
          permissions: BlobSASPermissions.parse(
            input.purpose === "SUPPORT_PHOTO" ? "c" : "racw",
          ),
          expiresOn,
          contentType: input.mimeType,
        });

        const fileUrl = await this.getReadSasUrl(key, userId, input.purpose);

        return {
          uploadUrl,
          fileUrl,
          key,
          expiresInSeconds,
        };
      } catch (error: any) {
        this.logger.error(
          `❌ Error generating Azure SAS URL: ${error.message}`,
        );
        throw new BadRequestException(
          "Không thể khởi tạo đường dẫn tải ảnh lên Azure. Vui lòng thử lại sau.",
        );
      }
    }

    throw new ServiceUnavailableException(
      "Chức năng tải ảnh chưa khả dụng. Vui lòng thử lại sau.",
    );
  }

  /** Accept only keys in our storage namespace; legacy URLs lose their SAS. */
  normalizeOwnedKey(value: string, ownerId: string, purpose: string): string {
    if (!ownerId || typeof value !== "string") {
      throw new BadRequestException("Không thể xác định chủ sở hữu ảnh.");
    }
    let key = value.trim();
    if (!key.startsWith("uploads/")) {
      let url: URL;
      try {
        url = new URL(key);
      } catch {
        throw new BadRequestException("Đường dẫn ảnh không hợp lệ.");
      }
      if (!this.containerClient)
        throw new ServiceUnavailableException(
          "Kho lưu trữ chưa được cấu hình.",
        );
      const base = this.containerClient.url;
      const container = new URL(base);
      const fromContainerPath =
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        url.origin === container.origin &&
        url.pathname.startsWith(container.pathname + "/")
          ? (() => {
              try {
                return decodeURIComponent(
                  url.pathname.slice(container.pathname.length + 1),
                );
              } catch {
                return null;
              }
            })()
          : null;

      if (fromContainerPath) {
        key = fromContainerPath;
      } else {
        throw new BadRequestException(
          "Ảnh phải được tải lên kho lưu trữ của RouteShare.",
        );
      }
    }
    const prefix = `uploads/${ownerId}/${purpose.toLowerCase()}/`;
    const fileName = key.slice(prefix.length);
    if (
      !key.startsWith(prefix) ||
      !/^[a-zA-Z0-9._-]+$/.test(fileName) ||
      fileName === "." ||
      fileName === ".."
    ) {
      throw new ForbiddenException(
        "Ảnh không thuộc tài khoản hoặc không đúng mục đích sử dụng.",
      );
    }
    return key;
  }

  assertPrivateAccess(
    ownerId: string | undefined,
    actor?: { userId: string; role?: string },
  ): void {
    if (
      !ownerId ||
      !actor ||
      (actor.userId !== ownerId && actor.role !== "ADMIN")
    ) {
      throw new ForbiddenException(
        "Bạn không có quyền xem giấy tờ xác thực này.",
      );
    }
  }

  async getReadSasUrl(
    value: string,
    ownerId: string,
    purpose: string,
    attachment = false,
  ): Promise<string> {
    const key = this.normalizeOwnedKey(value, ownerId, purpose);
    if (!this.containerClient || this.storageProvider !== "AZURE") {
      throw new ServiceUnavailableException(
        "Chức năng xem ảnh chưa khả dụng. Vui lòng thử lại sau.",
      );
    }
    try {
      return await this.containerClient.getBlockBlobClient(key).generateSasUrl({
        permissions: BlobSASPermissions.parse("r"),
        expiresOn: new Date(Date.now() + 15 * 60 * 1000),
        ...(["SUPPORT_PHOTO", "BOOKING_RECEIPT"].includes(purpose)
          ? { cacheControl: "private, no-store" }
          : {}),
        ...(purpose === "BOOKING_RECEIPT" && attachment
          ? { contentDisposition: 'attachment; filename="bien-nhan-routeshare.pdf"' }
          : {}),
      });
    } catch {
      throw new BadRequestException("Không thể tải ảnh. Vui lòng thử lại sau.");
    }
  }

  async storeBookingReceipt(key: string, ownerId: string, pdf: Buffer): Promise<void> {
    const blobKey = this.normalizeOwnedKey(key, ownerId, "BOOKING_RECEIPT");
    if (!this.containerClient) {
      throw new ServiceUnavailableException("Kho lưu biên nhận chưa khả dụng.");
    }
    await this.containerClient.getBlockBlobClient(blobKey).uploadData(pdf, {
      abortSignal: AbortSignal.timeout(15000),
      blobHTTPHeaders: {
        blobContentType: "application/pdf",
        blobCacheControl: "private, no-store",
      },
    });
  }

  async validateSupportPhoto(value: string, ownerId: string): Promise<string> {
    const key = this.normalizeOwnedKey(value, ownerId, "SUPPORT_PHOTO");
    if (!this.containerClient) {
      throw new ServiceUnavailableException("Kho lưu trữ ảnh chưa khả dụng.");
    }
    const blob = this.containerClient.getBlockBlobClient(key);
    try {
      const abortSignal = AbortSignal.timeout(8000);
      const props = await blob.getProperties({ abortSignal });
      const size = props.contentLength ?? 0;
      if (size > 0 && size <= 5 * 1024 * 1024) {
        const prefix = await blob.downloadToBuffer(0, Math.min(size, 12), { abortSignal });
        const jpeg = prefix
          .subarray(0, 3)
          .equals(Buffer.from([0xff, 0xd8, 0xff]));
        const png = prefix
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        const webp =
          prefix.toString("ascii", 0, 4) === "RIFF" &&
          prefix.toString("ascii", 8, 12) === "WEBP";
        if (
          (jpeg && props.contentType === "image/jpeg") ||
          (png && props.contentType === "image/png") ||
          (webp && props.contentType === "image/webp")
        )
          return key;
      }
    } catch {
      throw new BadRequestException(
        "Không thể kiểm tra ảnh báo cáo đã tải lên.",
      );
    }
    throw new BadRequestException(
      "Ảnh phải là JPEG, PNG hoặc WEBP và không quá 5 MB.",
    );
  }

  isGoogleAvatar(value: string): boolean {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        (url.hostname === "lh3.googleusercontent.com" ||
          url.hostname.endsWith(".googleusercontent.com"))
      );
    } catch {
      return false;
    }
  }
}
