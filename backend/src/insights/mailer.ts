/**
 * The report e-mail. There was no e-mail sender in Zahzah before (owner alerts go through WhatsApp), so this is
 * the one sender: SMTP from .env (SMTP_URL, e.g. smtps://you%40gmail.com:app-password@smtp.gmail.com:465, any
 * free mailbox), from REPORT_EMAIL_FROM, to REPORT_EMAIL_TO (the inbox the owner chooses).
 * Without SMTP_URL or REPORT_EMAIL_TO nothing is sent and the report says so: it is never shown as delivered.
 */
import nodemailer from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailResult {
  sent: boolean;
  /** Provider receipt (SMTP message id) when sent. */
  messageId?: string;
  reasonAr?: string;
}

export interface Mailer {
  configured: boolean;
  to: string;
  send(message: MailMessage): Promise<MailResult>;
}

export function smtpMailer(env = process.env): Mailer {
  const url = env.SMTP_URL?.trim() ?? '';
  const to = env.REPORT_EMAIL_TO?.trim() ?? '';
  const from = env.REPORT_EMAIL_FROM?.trim() || to;
  const configured = Boolean(url && to);
  return {
    configured,
    to,
    async send(message) {
      if (!configured) return { sent: false, reasonAr: 'مفيش مرسل إيميل متظبط (SMTP_URL و REPORT_EMAIL_TO في .env)، فالتقرير محفوظ في زهزه بس ومتبعتش.' };
      try {
        const transport = nodemailer.createTransport(url);
        const info = await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text, html: message.html });
        return { sent: true, messageId: info.messageId };
      } catch (err) {
        // The SMTP error can hold the server's address: only its first line, never the URL with the password.
        return { sent: false, reasonAr: `الإيميل متبعتش: ${String((err as Error).message).split('\n')[0].slice(0, 160)}` };
      }
    },
  };
}

/** For the tests: keeps every message, never sends. */
export function memoryMailer(to = 'owner@example.test', fail = false): Mailer & { outbox: MailMessage[] } {
  const outbox: MailMessage[] = [];
  return {
    configured: Boolean(to),
    to,
    outbox,
    async send(message) {
      if (fail) return { sent: false, reasonAr: 'فشل تجريبي' };
      outbox.push(message);
      return { sent: true, messageId: `<mock-${outbox.length}@zahzah.test>` };
    },
  };
}
