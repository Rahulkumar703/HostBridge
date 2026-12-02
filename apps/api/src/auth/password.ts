import { hash, verify } from '@node-rs/argon2';

// Argon2id (the library's default algorithm) with the OWASP minimum profile: 19 MiB, 2 passes.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // a malformed stored hash never signs anyone in
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Sign-in for an unknown email still does one hash check against this, so the response time
 * does not reveal whether the account exists.
 */
export function verifyAgainstDummy(password: string): Promise<boolean> {
  dummyHash ??= hashPassword('hostbridge-dummy-password-not-used');
  return dummyHash.then((value) => verifyPassword(value, password));
}
