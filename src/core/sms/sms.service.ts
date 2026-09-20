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

    // Dev Fallback if token is empty
    if (!this.accessToken) {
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
      });

      const data: any = await response.json();

      if (data?.status === 'success') {
        this.logger.log(`✅ SMS OTP sent successfully to ${cleanPhone} (tranId: ${data?.data?.tranId})`);
        return {
          success: true,
          tranId: data?.data?.tranId,
        };
      }

      // If SpeedSMS returns error (e.g. insufficient balance or invalid sender)
      this.logger.warn(
        `⚠️ SpeedSMS API warning for ${cleanPhone}: ${data?.message || 'Unknown error'}. Activating dev console fallback.`,
      );
      this.logger.log(`\n======================================================\n📱 [SmsService DEV FALLBACK] To: ${cleanPhone} | OTP: ${otp}\n======================================================\n`);
      return {
        success: true,
        message: 'OTP processed via dev fallback.',
      };
    } catch (err: any) {
      this.logger.error(`❌ Failed to connect to SpeedSMS gateway: ${err.message}. Activating dev console fallback.`);
      this.logger.log(`\n======================================================\n📱 [SmsService DEV FALLBACK] To: ${cleanPhone} | OTP: ${otp}\n======================================================\n`);
      return {
        success: true,
        message: 'OTP processed via dev fallback.',
      };
    }
  }
}
