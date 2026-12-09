import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config/env.js';
import { query } from '../db/pool.js';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  const expected = Buffer.from(keyHex ?? '', 'hex');
  if (scheme !== 'scrypt' || !saltHex || expected.length !== KEY_LENGTH) {
    return false;
  }
  return timingSafeEqual(await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LENGTH), expected);
}

export interface OwnerCredentials {
  id: string;
  email: string;
  passwordHash: string;
}

export async function loadOwner(): Promise<OwnerCredentials | null> {
  const [row] = await query(
    'SELECT id, email, password_hash FROM owner_profile ORDER BY created_at LIMIT 1'
  );
  return row ? { id: row.id, email: row.email, passwordHash: row.password_hash } : null;
}

/**
 * One owner, defined by OWNER_EMAIL / OWNER_PASSWORD. The email is only re-applied when the
 * .env value itself changed, so an email edited in the dashboard survives restarts.
 */
export async function ensureOwner(): Promise<void> {
  if (!config.ownerPassword) {
    console.warn('[auth] OWNER_PASSWORD is not set: the stored password stays as it is (a new database cannot be logged in to).');
  }
  const owner = await loadOwner();
  if (!owner) {
    await query(
      `INSERT INTO owner_profile (email, bootstrap_email, password_hash, full_name, phone)
       VALUES ($1, $1, $2, 'Owner', NULLIF($3, ''))`,
      [config.ownerEmail, config.ownerPassword ? await hashPassword(config.ownerPassword) : '!', config.ownerPhone]
    );
    return;
  }
  await query(
    `UPDATE owner_profile
     SET email = $2, phone = COALESCE(NULLIF($3, ''), phone), bootstrap_email = $2, updated_at = NOW()
     WHERE id = $1 AND bootstrap_email IS DISTINCT FROM $2`,
    [owner.id, config.ownerEmail, config.ownerPhone]
  );
  // Keep the same hash while the password is unchanged: existing sessions stay valid.
  if (config.ownerPassword && !(await verifyPassword(config.ownerPassword, owner.passwordHash))) {
    await query('UPDATE owner_profile SET password_hash = $2, updated_at = NOW() WHERE id = $1', [
      owner.id,
      await hashPassword(config.ownerPassword),
    ]);
  }
}
