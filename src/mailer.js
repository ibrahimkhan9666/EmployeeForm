import { Resend } from 'resend';

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Create a Resend-backed email sender for password reset emails (OTP code + link).
 */
export function createEmailSender({ apiKey, fromEmail } = {}) {
  const resolvedKey = apiKey ?? process.env.RESEND_API_KEY;
  const resolvedFrom =
    fromEmail ??
    process.env.RESEND_FROM_EMAIL ??
    'Simple Invoicing <support@simpleinvoicing.in>';

  const resend = resolvedKey ? new Resend(resolvedKey) : null;

  return async function sendPasswordResetEmail({ to, name, portal, resetUrl, otpCode }) {
    if (!resend) {
      throw new Error('RESEND_API_KEY is not configured.');
    }

    const portalLabel = portal === 'admin' ? 'Admin Console' : 'Employee Portal';
    const safeName = escapeHtml(name || 'User');
    const safePortal = escapeHtml(portalLabel);
    const safeUrl = escapeHtml(resetUrl);
    const safeOtp = escapeHtml(otpCode || '');

    const { error } = await resend.emails.send({
      from: resolvedFrom,
      to: [to],
      subject: `${otpCode ? `${otpCode} is your ` : ''}Password Reset Code — ${portalLabel}`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
          <h2 style="margin: 0 0 12px;">Password Reset Request</h2>
          <p style="margin: 0 0 12px;">Hi ${safeName},</p>
          <p style="margin: 0 0 16px;">
            Use the 6-digit verification code below in your browser to reset your <strong>${safePortal}</strong> password. This code expires in 30 minutes.
          </p>
          ${
            safeOtp
              ? `<div style="margin: 0 0 20px; padding: 14px 18px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; text-align: center;">
                  <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8;">${safeOtp}</span>
                </div>`
              : ''
          }
          <p style="margin: 0 0 16px;">
            Or, if you opened this email on the same device running the app, click the button below:
          </p>
          <p style="margin: 0 0 20px;">
            <a href="${safeUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 8px;">
              Reset Password
            </a>
          </p>
          <p style="margin: 0; font-size: 13px; color: #64748b;">
            If you did not request a password reset, you can safely ignore this email.
          </p>
        </div>
      `,
    });

    if (error) {
      throw new Error(error.message || 'Failed to send password reset email via Resend.');
    }
  };
}
