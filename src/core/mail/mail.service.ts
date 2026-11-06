import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

export type OtpPurpose = 'REGISTER' | 'FORGOT_PASSWORD' | 'GOOGLE_ONBOARDING';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');
    if (!user?.trim() || !pass?.trim()) throw new Error('Cấu hình email chưa đầy đủ.');

    this.transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user,
        pass,
      },
    });
  }

  /**
   * Send a branded, professional HTML OTP email
   */
  async sendOtpEmail(to: string, otp: string, purpose: OtpPurpose): Promise<void> {
    const titleMap: Record<OtpPurpose, { title: string; subtitle: string; action: string }> = {
      REGISTER: {
        title: 'Xác thực tài khoản mới',
        subtitle: 'Chào mừng bạn đến với RouteShare — Nền tảng đi chung xe văn minh & tiết kiệm.',
        action: 'đăng ký tài khoản',
      },
      FORGOT_PASSWORD: {
        title: 'Khôi phục mật khẩu',
        subtitle: 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản RouteShare của bạn.',
        action: 'đặt lại mật khẩu',
      },
      GOOGLE_ONBOARDING: {
        title: 'Xác thực số điện thoại',
        subtitle: 'Hoàn tất liên kết số điện thoại cho tài khoản Google của bạn tại RouteShare.',
        action: 'kích hoạt tài khoản',
      },
    };

    const { title, subtitle, action } = titleMap[purpose];

    const htmlContent = `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} - RouteShare</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 520px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
          <!-- Header with Brand -->
          <tr>
            <td style="background: linear-gradient(135deg, #059669 0%, #10b981 100%); padding: 32px 32px 24px; text-align: center;">
              <table border="0" cellspacing="0" cellpadding="0" align="center">
                <tr>
                  <td style="background-color: rgba(255, 255, 255, 0.2); border-radius: 12px; padding: 8px 16px;">
                    <span style="color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">🚗 RouteShare</span>
                  </td>
                </tr>
              </table>
              <h1 style="color: #ffffff; font-size: 20px; font-weight: 700; margin: 16px 0 6px;">${title}</h1>
              <p style="color: #d1fae5; font-size: 13px; margin: 0; line-height: 1.5;">${subtitle}</p>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 14px; color: #334155; margin: 0 0 16px; line-height: 1.6;">
                Xin chào quý khách,
              </p>
              <p style="font-size: 14px; color: #475569; margin: 0 0 24px; line-height: 1.6;">
                Bạn vừa yêu cầu mã xác thực OTP để <strong>${action}</strong>. Vui lòng nhập mã gồm 6 chữ số dưới đây vào ứng dụng để tiếp tục:
              </p>

              <!-- OTP Code Box -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 24px 0;">
                <tr>
                  <td align="center">
                    <div style="display: inline-block; background-color: #f8fafc; border: 2px dashed #10b981; border-radius: 12px; padding: 16px 36px;">
                      <span style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #065f46; text-indent: 8px; display: inline-block;">
                        ${otp}
                      </span>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Notice Badge -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 0; background-color: #fef3c7; border-left: 4px solid #f59e0b; border-radius: 4px; padding: 12px 14px;">
                <tr>
                  <td>
                    <p style="margin: 0; font-size: 12px; color: #92400e; line-height: 1.5;">
                      ⏱️ Mã xác thực này có hiệu lực trong <strong>5 phút</strong>. Tuyệt đối không chia sẻ mã này cho bất kỳ ai, kể cả nhân viên hỗ trợ của RouteShare.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="font-size: 13px; color: #64748b; margin: 24px 0 0; line-height: 1.5;">
                Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này hoặc đổi mật khẩu ngay để bảo vệ tài khoản.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 32px; text-align: center;">
              <p style="font-size: 12px; color: #94a3b8; margin: 0 0 4px;">
                © 2026 RouteShare — Nền tảng chia sẻ chuyến đi thông minh.
              </p>
              <p style="font-size: 11px; color: #cbd5e1; margin: 0;">
                Email này được gửi tự động từ hệ thống RouteShare. Vui lòng không trả lời thư này.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    try {
      await this.transporter.sendMail({
        from: `"RouteShare Vietnam" <${this.configService.get<string>('SMTP_USER')}>`,
        to,
        subject: `[RouteShare] ${otp} là mã xác thực của bạn`,
        html: htmlContent,
      });
      this.logger.log(`📧 Sent OTP email successfully to ${to} (${purpose})`);
    } catch (err: any) {
      this.logger.error(`❌ Failed to send OTP email to ${to}: ${err.message}`, err.stack);
      throw new Error('Không thể gửi mã xác thực qua email. Vui lòng thử lại sau giây lát.');
    }
  }
}
