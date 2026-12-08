/**
 * Finmatrix News Intelligence — Local AES-256-GCM Credentials Vault
 * Encrypts API keys and CMS/GSC secrets at rest inside SQLite using a local-only
 * 256-bit key stored in config/.vault-key (gitignored & FTP-excluded).
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_KEY_PATH = path.resolve(__dirname, '..', '..', 'config', '.vault-key');

export function getOrCreateVaultKey(keyPath = DEFAULT_KEY_PATH) {
  const dir = path.dirname(keyPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(keyPath)) {
    const hex = fs.readFileSync(keyPath, 'utf8').trim();
    const buf = Buffer.from(hex, 'hex');
    if (buf.length === 32) return buf;
  }

  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return key;
}

export function encryptSecret(plaintext, keyPath = DEFAULT_KEY_PATH) {
  const value = String(plaintext || '').trim();
  if (!value) throw new Error('Cannot encrypt empty secret value.');

  const key = getOrCreateVaultKey(keyPath);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64')
  };
}

export function decryptSecret(record, keyPath = DEFAULT_KEY_PATH) {
  const authTag = record?.authTag ?? record?.auth_tag;
  if (!record || !record.ciphertext || !record.iv || !authTag) {
    throw new Error('Malformed encrypted credential record.');
  }
  const key = getOrCreateVaultKey(keyPath);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(record.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.ciphertext, 'base64')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

export function maskSecret(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}
