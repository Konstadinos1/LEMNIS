import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

// RFC 8410 ASN.1 SubjectPublicKeyInfo (SPKI) DER prefix for a raw 32-byte Ed25519 public key.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const ED25519_PUBKEY_BYTES = 32;
const ED25519_SIG_BYTES = 64;

/** Verify a raw 64-byte Ed25519 signature using a raw 32-byte Ed25519 public key. */
export function verifyEd25519Raw(pubKey: Buffer, signature: Buffer, message: Buffer): boolean {
  if (pubKey.length !== ED25519_PUBKEY_BYTES || signature.length !== ED25519_SIG_BYTES) {
    return false;
  }
  try {
    const keyObject = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, pubKey]),
      format: 'der',
      type: 'spki',
    });
    return verify(null, message, keyObject, signature);
  } catch {
    return false;
  }
}

/** Lowercase hex SHA-256 digest used for Conduit identity fingerprints. */
export function sha256Hex(bytes: Buffer | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Timing-safe comparison for UTF-8 strings (e.g. auth challenges). */
export function constantTimeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
