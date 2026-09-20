import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface SendSmsResult {
  success: boolean;
  message?: string;
  tranId?: number;
}

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly accessToken: string;
  private readonly apiUrl = 'https://api.speedsms.vn/index.php/sms/send';

  constructor(private readonly configService: ConfigService) {
    this.accessToken = this.configService.get<string>('SPEEDSMS_ACCESS_TOKEN', '');
    if (!this.accessToken) {
      this.logger.warn('⚠️ SPEEDSMS_ACCESS_TOKEN not configured. SMS will run in DEV Fallback mode (printed to console).');
    }
  }

  /**
   * Normalize Vietnamese phone number (converts +84xxxxxxxxx or 84xxxxxxxxx to standard 0xxxxxxxxx)
   */
  normalizePhoneNumber(phone: string): string {
    let p = phone.trim().replace(/[\s.-]/g, '');
    if (p.startsWith('+84')) {
      p = '0' + p.substring(3);
    } else if (p.startsWith('84') && p.length === 11) {
      p = '0' + p.substring(2);
    }
    return p;
  }

  /**
   * Send 6-digit OTP SMS via SpeedSMS Gateway (sms_type: 2 = Fixed number OTP / CSKH)
   */
  async sendOtp(phone: string, otp: string): Promise<SendSmsResult> {
    const cleanPhone = this.normalizePhoneNumber(phone);
    const content = `Ma xac thuc RouteShare cua ban la: ${otp}. Ma co hieu luc trong 5 phut.`;
    const isProduction = this.configService.get<string>('NODE_ENV') === 'production';

    // In production, missing token is a hard error that must not log OTP
    if (!this.accessToken) {
      if (isProduction) {
        this.logger.error('SPEEDSMS_ACCESS_TOKEN is not configured in production environment.');
        return {
          success: false,
          message: 'Dịch vụ gửi SMS chưa được cấu hình. Vui lòng liên hệ quản trị viên.',
        };
      }

      // Dev/Test Fallback
      this.logger.log(`\n======================================================\n📱 [SmsService DEV FALLBACK] To: ${cleanPhone} | OTP: ${otp}\n======================================================\n`);
      return { success: true, message: 'OTP logged to server console in dev mode.' };
    }

    try {
      const authHeader = `Basic ${Buffer.from(`${this.accessToken}:x`).toString('base64')}`;

      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({
          to: [cleanPhone],
          content,
          sms_type: 2, // 2 = Fixed number OTP
        }),
        signal: AbortSignal.timeout(10000), // 10s timeout
      });

      const data: any = await response.json();

      if (data?.status === 'success') {
        this.logger.log(`✅ SMS OTP sent successfully to ${cleanPhone} (tranId: ${data?.data?.tranId})`);
        return {
          success: true,
          tranId: data?.data?.tranId,
        };
      }

      // If SpeedSMS returns error (e.g. sender not found, insufficient balance)
      this.logger.warn(`⚠️ SpeedSMS API warning for ${cleanPhone}: ${data?.message || 'Unknown error'}`);

      if (isProduction) {
        return {
          success: false,
          message: `Cổng SMS từ chối gửi tin nhắn: ${data?.message || 'Lỗi không xác định'}`,
        };
      }

      // In dev mode, log fallback code to console to allow local testing
      this.logger.log(`\n======================================================\n📱 [SmsService DEV FALLBACK] To: ${cleanPhone} | OTP: ${otp}\n======================================================\n`);
      return {
        success: false,
        message: `SpeedSMS: ${data?.message || 'Lỗi gửi tin nhắn'}. (Mã OTP dev: ${otp})`,
      };
    } catch (err: any) {
      this.logger.error(`❌ Failed to connect to SpeedSMS gateway: ${err.message}`);

      if (isProduction) {
        return {
          success: false,
          message: 'Không thể kết nối đến cổng dịch vụ SMS. Vui lòng thử lại sau.',
        };
      }

      this.logger.log(`\n======================================================\n📱 [SmsService DEV FALLBACK] To: ${cleanPhone} | OTP: ${otp}\n======================================================\n`);
      return {
        success: false,
        message: `Lỗi kết nối SpeedSMS. (Mã OTP dev: ${otp})`,
      };
    }
  }
}
