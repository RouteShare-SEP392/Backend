import { Injectable, Logger, BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlobServiceClient, ContainerClient, BlobSASPermissions } from '@azure/storage-blob';
import * as crypto from 'crypto';
import { PresignedUrlInput } from './dto/presigned-url.input';
import { PresignedUrlResponse } from './dto/presigned-url.response';

export type StorageProviderType = 'AZURE' | 'MOCK';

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
    const azureConnStr = this.configService.get<string>('AZURE_STORAGE_CONNECTION_STRING', '');
    this.azureContainerName = this.configService.get<string>('AZURE_STORAGE_CONTAINER_NAME', 'routeshare-media');

    if (azureConnStr) {
      try {
        this.blobServiceClient = BlobServiceClient.fromConnectionString(azureConnStr);
        this.containerClient = this.blobServiceClient.getContainerClient(this.azureContainerName);
        this.storageProvider = 'AZURE';
        this.logger.log(`✅ Azure Blob Storage configured with container: ${this.azureContainerName}`);
      } catch (err: any) {
        this.logger.error(`❌ Failed to initialize Azure Blob Storage: ${err.message}`);
        this.storageProvider = 'MOCK';
      }
    } else {
      this.storageProvider = 'MOCK';
      this.logger.warn('⚠️ Azure Storage credentials not provided. Storage running in Dev Mock Fallback mode.');
    }
  }

  async getPresignedUploadUrl(userId: string, input: PresignedUrlInput): Promise<PresignedUrlResponse> {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimeTypes.includes(input.mimeType)) {
      throw new BadRequestException('Chỉ chấp nhận các định dạng ảnh JPEG, PNG, WEBP.');
    }

    if (
      !['IDENTITY_CARD', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION', 'AVATAR', 'VEHICLE_PHOTO'].includes(input.purpose)
    ) {
      throw new BadRequestException('Mục đích tải ảnh không hợp lệ.');
    }
    const uniqueId = crypto.randomUUID();
    const cleanFileName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `uploads/${userId}/${input.purpose.toLowerCase()}/${uniqueId}-${cleanFileName}`;
    const expiresInSeconds = 900; // 15 mins

    if (this.storageProvider === 'AZURE' && this.containerClient) {
      try {
        const blockBlobClient = this.containerClient.getBlockBlobClient(key);
        const expiresOn = new Date(Date.now() + expiresInSeconds * 1000);

        const uploadUrl = await blockBlobClient.generateSasUrl({
          permissions: BlobSASPermissions.parse('racw'), // Read, Add, Create, Write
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
        this.logger.error(`❌ Error generating Azure SAS URL: ${error.message}`);
        throw new BadRequestException('Không thể khởi tạo đường dẫn tải ảnh lên Azure. Vui lòng thử lại sau.');
      }
    }

    // Dev Mock Fallback
    const mockUrl = `https://mock-storage.routeshare.vn/routeshare-dev/${key}`;
    return {
      uploadUrl: mockUrl,
      fileUrl: mockUrl,
      key,
      expiresInSeconds,
    };
  }

  private static readonly DEV_MOCK_STORAGE_ORIGIN = 'https://mock-storage.routeshare.vn';

  /** Pull `uploads/...` out of a full blob or dev-mock URL (drops container prefix + SAS). */
  private extractUploadsKeyFromUrlPath(pathname: string): string | null {
    const marker = 'uploads/';
    const idx = pathname.indexOf(marker);
    if (idx < 0) return null;
    try {
      return decodeURIComponent(pathname.slice(idx));
    } catch {
      return null;
    }
  }

  /** Accept only keys in our storage namespace; legacy URLs lose their SAS. */
  normalizeOwnedKey(value: string, ownerId: string, purpose: string): string {
    if (!ownerId || typeof value !== 'string') {
      throw new BadRequestException('Không thể xác định chủ sở hữu ảnh.');
    }
    let key = value.trim();
    if (!key.startsWith('uploads/')) {
      let url: URL;
      try {
        url = new URL(key);
      } catch {
        throw new BadRequestException('Đường dẫn ảnh không hợp lệ.');
      }
      const base = this.containerClient?.url ?? `${StorageService.DEV_MOCK_STORAGE_ORIGIN}/routeshare-dev`;
      const container = new URL(base);
      const fromContainerPath =
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        url.origin === container.origin &&
        url.pathname.startsWith(container.pathname + '/')
          ? (() => {
              try {
                return decodeURIComponent(url.pathname.slice(container.pathname.length + 1));
              } catch {
                return null;
              }
            })()
          : null;

      if (fromContainerPath) {
        key = fromContainerPath;
      } else if (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        url.origin === StorageService.DEV_MOCK_STORAGE_ORIGIN
      ) {
        const legacyKey = this.extractUploadsKeyFromUrlPath(url.pathname);
        if (!legacyKey) {
          throw new BadRequestException('Đường dẫn ảnh không hợp lệ.');
        }
        key = legacyKey;
      } else {
        throw new BadRequestException('Ảnh phải được tải lên kho lưu trữ của RouteShare.');
      }
    }
    const prefix = `uploads/${ownerId}/${purpose.toLowerCase()}/`;
    const fileName = key.slice(prefix.length);
    if (!key.startsWith(prefix) || !/^[a-zA-Z0-9._-]+$/.test(fileName) || fileName === '.' || fileName === '..') {
      throw new ForbiddenException('Ảnh không thuộc tài khoản hoặc không đúng mục đích sử dụng.');
    }
    return key;
  }

  assertPrivateAccess(ownerId: string | undefined, actor?: { userId: string; role?: string }): void {
    if (!ownerId || !actor || (actor.userId !== ownerId && actor.role !== 'ADMIN')) {
      throw new ForbiddenException('Bạn không có quyền xem giấy tờ xác thực này.');
    }
  }

  async getReadSasUrl(value: string, ownerId: string, purpose: string): Promise<string> {
    const key = this.normalizeOwnedKey(value, ownerId, purpose);
    if (!this.containerClient || this.storageProvider !== 'AZURE') {
      return `https://mock-storage.routeshare.vn/routeshare-dev/${key}`;
    }
    try {
      return await this.containerClient.getBlockBlobClient(key).generateSasUrl({
        permissions: BlobSASPermissions.parse('r'),
        expiresOn: new Date(Date.now() + 15 * 60 * 1000),
      });
    } catch {
      throw new BadRequestException('Không thể tải ảnh. Vui lòng thử lại sau.');
    }
  }

  isGoogleAvatar(value: string): boolean {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        (url.hostname === 'lh3.googleusercontent.com' || url.hostname.endsWith('.googleusercontent.com'))
      );
    } catch {
      return false;
    }
  }
}
