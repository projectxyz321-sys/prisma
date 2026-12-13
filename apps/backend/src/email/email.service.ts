import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BrevoClient, BrevoError } from '@getbrevo/brevo';

interface SendTransacEmailRequest {
  sender: { email: string; name: string };
  to: { email: string }[];
  subject: string;
  htmlContent: string;
  textContent: string;
}

interface SendTransacEmailResponse {
  messageId?: string;
  messageIds?: string[];
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly client: BrevoClient | null = null;
  private readonly senderEmail: string;
  private readonly senderName: string;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>('BREVO_API_KEY');
    const senderEmail = this.configService.get<string>('BREVO_SENDER_EMAIL');
    const senderName = this.configService.get<string>('BREVO_SENDER_NAME');

    if (!apiKey || apiKey === 'your-brevo-api-key') {
      this.logger.warn('Brevo API key not configured. Email sending will be disabled.');
      this.client = null;
    } else {
      this.client = new BrevoClient({ apiKey });
    }

    this.senderEmail = senderEmail ?? 'noreply@chattingapp.com';
    this.senderName = senderName ?? 'Chatting App';
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async sendOtpEmail(email: string, otp: string, expiryMinutes: number): Promise<boolean> {
    if (!this.isConfigured()) {
      this.logger.warn('Brevo not configured, skipping email send');
      return false;
    }

    const htmlContent = this.generateOtpEmailHtml(otp, expiryMinutes);
    const textContent = this.generateOtpEmailText(otp, expiryMinutes);

    const request: SendTransacEmailRequest = {
      sender: { email: this.senderEmail, name: this.senderName },
      to: [{ email }],
      subject: `Your verification code for ${this.senderName}`,
      htmlContent,
      textContent,
    };

    try {
      const response = await this.client!.transactionalEmails.sendTransacEmail(request as any);
      this.logger.log(`OTP email sent to ${email}, messageId: ${(response as SendTransacEmailResponse).messageId}`);
      return true;
    } catch (error) {
      const err = error as BrevoError;
      this.logger.error(`Failed to send OTP email to ${email}: ${err.message}`);
      if (err.body) {
        this.logger.error(`Brevo API error: ${JSON.stringify(err.body)}`);
      }
      return false;
    }
  }

  private generateOtpEmailHtml(otp: string, expiryMinutes: number): string {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verification Code</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <tr>
      <td style="background-color: #ffffff; border-radius: 12px; padding: 40px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
        <!-- Header -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="text-align: center; padding-bottom: 32px; border-bottom: 1px solid #eaeaea;">
              <h1 style="margin: 0; font-size: 28px; font-weight: 700; color: #1a1a2e; letter-spacing: -0.5px;">${this.senderName}</h1>
            </td>
          </tr>
        </table>

        <!-- Content -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding-top: 32px;">
          <tr>
            <td style="text-align: center; padding-bottom: 24px;">
              <h2 style="margin: 0 0 12px; font-size: 24px; font-weight: 600; color: #1a1a2e;">Verify your email</h2>
              <p style="margin: 0; font-size: 16px; line-height: 1.6; color: #666;">Enter the 6-digit code below to complete your sign-in</p>
            </td>
          </tr>
          
          <!-- OTP Code -->
          <tr>
            <td style="text-align: center; padding: 32px 0;">
              <div style="display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 12px; padding: 24px 48px; box-shadow: 0 4px 16px rgba(102, 126, 234, 0.4);">
                <span style="font-family: 'SF Mono', 'Fira Code', 'Fira Mono', Menlo, Consolas, monospace; font-size: 36px; font-weight: 700; color: #ffffff; letter-spacing: 8px; text-transform: uppercase;">${otp}</span>
              </div>
            </td>
          </tr>

          <!-- Expiry info -->
          <tr>
            <td style="text-align: center; padding-bottom: 24px;">
              <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #888;">This code expires in <strong>${expiryMinutes} minutes</strong>.</p>
            </td>
          </tr>

          <!-- Security notice -->
          <tr>
            <td style="text-align: center; padding-top: 16px; border-top: 1px solid #eaeaea;">
              <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #999;">If you didn't request this code, please ignore this email. Your account security is important to us.</p>
            </td>
          </tr>
        </table>

        <!-- Footer -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding-top: 32px; border-top: 1px solid #eaeaea;">
          <tr>
            <td style="text-align: center;">
              <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #aaa;">&copy; ${new Date().getFullYear()} ${this.senderName}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `.trim();
  }

  private generateOtpEmailText(otp: string, expiryMinutes: number): string {
    return `
${this.senderName} - Verification Code

Your verification code is: ${otp}

This code expires in ${expiryMinutes} minutes.

If you didn't request this code, please ignore this email.

&copy; ${new Date().getFullYear()} ${this.senderName}. All rights reserved.
    `.trim();
  }
}