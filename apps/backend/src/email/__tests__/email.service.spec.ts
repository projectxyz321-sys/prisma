import { vi } from 'vitest';
import { EmailService } from '../email.service.js';

const { mockSendTransacEmail, MockBrevoClient, MockBrevoError } = vi.hoisted(() => {
  const mockSendTransacEmail = vi.fn();

  class MockBrevoError extends Error {
    statusCode?: number;
    body?: unknown;
    constructor(opts: { message?: string; statusCode?: number; body?: unknown }) {
      super(opts?.message ?? 'Brevo error');
      this.name = 'BrevoError';
      this.statusCode = opts?.statusCode;
      this.body = opts?.body;
    }
  }

  const MockBrevoClient = vi.fn(function (this: any) {
    this.transactionalEmails = {
      sendTransacEmail: mockSendTransacEmail,
    };
  });

  return { mockSendTransacEmail, MockBrevoClient, MockBrevoError };
});

vi.mock('@getbrevo/brevo', () => ({
  BrevoClient: MockBrevoClient,
  BrevoError: MockBrevoError,
}));

function makeConfig(values: Record<string, string | undefined>) {
  return {
    get: vi.fn(<T>(key: string) => (values[key] as T) ?? undefined),
  } as any;
}

describe('EmailService (Brevo)', () => {
  const validConfig = {
    BREVO_API_KEY: 'xkeysib-test-key',
    BREVO_SENDER_EMAIL: 'noreply@chattingapp.com',
    BREVO_SENDER_NAME: 'Chatting App',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSendTransacEmail.mockReset();
  });

  it('should be configured and construct BrevoClient with the API key from env', async () => {
    mockSendTransacEmail.mockResolvedValueOnce({ messageId: 'msg-123' });

    const service = new EmailService(makeConfig(validConfig));

    expect(service.isConfigured()).toBe(true);
    expect(MockBrevoClient).toHaveBeenCalledWith({ apiKey: 'xkeysib-test-key' });

    const sent = await service.sendOtpEmail('user@example.com', '123456', 10);

    expect(sent).toBe(true);
    expect(mockSendTransacEmail).toHaveBeenCalledTimes(1);
  });

  it('should send a professional OTP email with OTP code and expiry in HTML and text', async () => {
    mockSendTransacEmail.mockResolvedValueOnce({ messageId: 'msg-456' });
    const service = new EmailService(makeConfig(validConfig));

    const sent = await service.sendOtpEmail('user@example.com', '654321', 10);

    expect(sent).toBe(true);
    const request = mockSendTransacEmail.mock.calls[0][0];
    expect(request.sender).toEqual({ email: 'noreply@chattingapp.com', name: 'Chatting App' });
    expect(request.to).toEqual([{ email: 'user@example.com' }]);
    expect(request.subject).toContain('Chatting App');
    expect(request.htmlContent).toContain('654321');
    expect(request.htmlContent).toContain('10');
    expect(request.textContent).toContain('654321');
    expect(request.textContent).toContain('10 minutes');
  });

  it('should not be configured when the API key is the placeholder, and should not attempt delivery', async () => {
    const service = new EmailService(
      makeConfig({ ...validConfig, BREVO_API_KEY: 'your-brevo-api-key' }),
    );

    expect(service.isConfigured()).toBe(false);

    const sent = await service.sendOtpEmail('user@example.com', '123456', 10);

    expect(sent).toBe(false);
    expect(mockSendTransacEmail).not.toHaveBeenCalled();
  });

  it('should not be configured when the API key is missing, and should not attempt delivery', async () => {
    const service = new EmailService(makeConfig({ ...validConfig, BREVO_API_KEY: undefined }));

    expect(service.isConfigured()).toBe(false);

    const sent = await service.sendOtpEmail('user@example.com', '123456', 10);

    expect(sent).toBe(false);
    expect(mockSendTransacEmail).not.toHaveBeenCalled();
  });

  it('should return false (not throw) on invalid-credentials API failure (401)', async () => {
    mockSendTransacEmail.mockRejectedValueOnce(
      new MockBrevoError({
        message: 'API Key is not found or invalid',
        statusCode: 401,
        body: { code: 'unauthorized' },
      }),
    );
    const service = new EmailService(makeConfig(validConfig));

    const sent = await service.sendOtpEmail('user@example.com', '123456', 10);

    expect(sent).toBe(false);
    expect(mockSendTransacEmail).toHaveBeenCalledTimes(1);
  });

  it('should return false (not throw) on generic email delivery failure', async () => {
    mockSendTransacEmail.mockRejectedValueOnce(new Error('Network error'));
    const service = new EmailService(makeConfig(validConfig));

    const sent = await service.sendOtpEmail('user@example.com', '123456', 10);

    expect(sent).toBe(false);
    expect(mockSendTransacEmail).toHaveBeenCalledTimes(1);
  });
});
