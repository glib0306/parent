import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../utils/logger';

/**
 * Optional e-mail delivery (FR-169). Enabled only when SMTP_HOST is configured; otherwise every
 * send resolves to 'skipped' so callers can record it in notification_delivery_logs.
 */
let transporter: Transporter | null = null;

export const emailEnabled = () => Boolean(env.smtp.host);

function getTransporter(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.password } : undefined,
    });
  }
  return transporter;
}

export type DeliveryStatus = 'sent' | 'failed' | 'skipped';

export async function sendEmail(to: string, subject: string, text: string): Promise<DeliveryStatus> {
  if (!emailEnabled() || env.isTest) return 'skipped';
  try {
    await getTransporter().sendMail({ from: env.smtp.from, to, subject, text });
    return 'sent';
  } catch (err) {
    logger.warn('E-mail delivery failed', { subject, error: (err as Error).message });
    return 'failed';
  }
}
