import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export const SESSION_COOKIE_NAME = 'emp_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 */
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

/**
 * Verify a plaintext password against a stored scrypt hash.
 */
export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) {
    return false;
  }
  const expectedBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = await scrypt(password, salt, expectedBuffer.length);
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(derivedBuffer, expectedBuffer);
}

/**
 * Hash a password reset token using SHA-256 before database storage.
 */
export function hashResetToken(rawToken) {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generate a cryptographically random reset token, 6-digit OTP, and their SHA-256 hashes.
 */
export function hashOtpCode(userId, otpCode) {
  return createHash('sha256')
    .update(`${userId}:${String(otpCode).trim()}`)
    .digest('hex');
}

export function generateResetToken(userId) {
  const rawToken = randomBytes(32).toString('hex');
  const otpCode = String(randomInt(100000, 1000000));
  return {
    rawToken,
    tokenHash: hashResetToken(rawToken),
    otpCode,
    otpHash: hashOtpCode(userId, otpCode),
  };
}

/**
 * Sign a short-lived HMAC-SHA256 session token.
 */
export function signSessionToken({ userId, role }, secret) {
  const payload = {
    sub: userId,
    role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verify and decode an HMAC-SHA256 session token.
 */
export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) {
    return null;
  }
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuffer = Buffer.from(sig);
  const expectedBuffer = Buffer.from(expectedSig);
  if (
    sigBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(sigBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || !payload.role || typeof payload.exp !== 'number') {
      return null;
    }
    if (payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Parse Cookie header into key-value pairs.
 */
export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function buildSessionCookie(token) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    token
  )}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function buildClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}
