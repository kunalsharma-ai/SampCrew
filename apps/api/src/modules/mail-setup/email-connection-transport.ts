import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { decryptField } from '../../platform/auth/crypto';
import type { AppConfig } from '../../platform/config/config';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** The nodemailer settings of one saved connection (the password decrypted only here, for the sign-in). */
export function connectionTransport(row: Doc, config: Pick<AppConfig, 'fieldKeys'>): SMTPTransport.Options {
  const secrets = row.secrets_enc ? (JSON.parse(decryptField(row.secrets_enc as string, config.fieldKeys)) as { password?: string }) : {};
  const security = row.security as 'starttls' | 'tls' | 'none';
  return {
    host: row.host as string, port: row.port as number, secure: security === 'tls', requireTLS: security === 'starttls', ignoreTLS: security === 'none',
    auth: { user: row.username as string, pass: secrets.password ?? '' },
  };
}

/** Whether a mail server's refusal means the saved sign-in is wrong (not a passing network problem). */
export const isSignInRefusal = (e: { code?: string; responseCode?: number; message?: string }) =>
  e.code === 'EAUTH' || e.responseCode === 530 || e.responseCode === 534 || e.responseCode === 535 || /5\.7\.(3|8|9|139|60)\b|SendAsDenied|Invalid login/i.test(e.message ?? '');
