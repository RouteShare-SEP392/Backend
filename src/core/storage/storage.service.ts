import { Injectable, Logger, BadRequestException } from '@nestjs/common';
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

        // Tạo Read SAS URL có thời hạn (5 năm) để mobile app và client hiển thị ảnh trực tiếp mà không bị lỗi PublicAccessNotPermitted
        const fileUrl = await blockBlobClient.generateSasUrl({
          permissions: BlobSASPermissions.parse('r'),
          expiresOn: new Date(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000),
        });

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

  /**
   * Tự động ký Read SAS URL (thời hạn 5 năm) cho bất kỳ URL ảnh nào được lưu trữ trên Azure Blob
   * Đảm bảo mobile app và web app luôn load được ảnh thực tế mà không bị chặn lỗi PublicAccessNotPermitted
   */
  async getReadSasUrl(blobUrlOrKey?: string | null): Promise<string | null> {
    if (!blobUrlOrKey) return null;

    // Nếu là ảnh từ bên ngoài (Google Avatar, CDN bên ngoài...) hoặc đã có SAS token
    if (blobUrlOrKey.includes('?sv=')) {
      return blobUrlOrKey;
    }
    if (!blobUrlOrKey.includes('blob.core.windows.net') && !blobUrlOrKey.startsWith('uploads/')) {
      return blobUrlOrKey;
    }

    if (this.storageProvider === 'AZURE' && this.containerClient) {
      try {
        let key = blobUrlOrKey;
        if (blobUrlOrKey.includes(this.azureContainerName + '/')) {
          key = blobUrlOrKey.split(this.azureContainerName + '/')[1]?.split('?')[0] || blobUrlOrKey;
        } else if (blobUrlOrKey.startsWith('https://')) {
          const parts = blobUrlOrKey.split('.blob.core.windows.net/')[1];
          if (parts) {
            const afterContainer = parts.substring(parts.indexOf('/') + 1).split('?')[0];
            key = afterContainer;
          }
        }

        const blockBlobClient = this.containerClient.getBlockBlobClient(key);
        const expiresOn = new Date(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000); // 5 năm
        return await blockBlobClient.generateSasUrl({
          permissions: BlobSASPermissions.parse('r'),
          expiresOn,
        });
      } catch (err: any) {
        this.logger.warn(`Không thể sinh Read SAS URL cho ${blobUrlOrKey}: ${err.message}`);
        return blobUrlOrKey;
      }
    }

    return blobUrlOrKey;
  }
}

