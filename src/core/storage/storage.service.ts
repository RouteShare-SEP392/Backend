import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as crypto from 'crypto';
import { PresignedUrlInput } from './dto/presigned-url.input';
import { PresignedUrlResponse } from './dto/presigned-url.response';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3Client?: S3Client;
  private readonly bucketName: string;
  private readonly region: string;
  private readonly isConfigured: boolean;

  constructor(private readonly configService: ConfigService) {
    this.bucketName = this.configService.get<string>('AWS_S3_BUCKET', '');
    this.region = this.configService.get<string>('AWS_REGION', 'ap-southeast-1');
    const accessKeyId = this.configService.get<string>('AWS_ACCESS_KEY_ID', '');
    const secretAccessKey = this.configService.get<string>('AWS_SECRET_ACCESS_KEY', '');

    if (this.bucketName && accessKeyId && secretAccessKey) {
      this.s3Client = new S3Client({
        region: this.region,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
      });
      this.isConfigured = true;
      this.logger.log(`✅ AWS S3 Storage configured with bucket: ${this.bucketName}`);
    } else {
      this.isConfigured = false;
      this.logger.warn('⚠️ AWS S3 credentials not fully provided. Storage running in Dev Mock Fallback mode.');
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

    if (!this.isConfigured || !this.s3Client) {
      // Dev Mock Fallback
      const mockUrl = `https://mock-s3.routeshare.vn/${this.bucketName || 'routeshare-dev'}/${key}`;
      return {
        uploadUrl: mockUrl,
        fileUrl: mockUrl,
        key,
        expiresInSeconds,
      };
    }

    try {
      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        ContentType: input.mimeType,
      });

      const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: expiresInSeconds });
      const fileUrl = `https://${this.bucketName}.s3.${this.region}.amazonaws.com/${key}`;

      return {
        uploadUrl,
        fileUrl,
        key,
        expiresInSeconds,
      };
    } catch (error: any) {
      this.logger.error(`❌ Error generating S3 presigned URL: ${error.message}`);
      throw new BadRequestException('Không thể khởi tạo đường dẫn tải ảnh lên. Vui lòng thử lại sau.');
    }
  }
}
