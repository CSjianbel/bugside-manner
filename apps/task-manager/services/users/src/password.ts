import { randomUUID } from "node:crypto";
import { compare, hash, hashSync, truncates } from "bcryptjs";

const BCRYPT_COST = 10;

/** Compared against when no user matches, so an unknown email takes as long as a wrong password. */
const DUMMY_HASH = hashSync(randomUUID(), BCRYPT_COST);

export function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_COST);
}

/**
 * True only if `password` matches `passwordHash`. Always costs one bcrypt
 * compare, even without a hash (unknown email).
 */
export async function verifyPassword(
  password: string,
  passwordHash: string | undefined,
): Promise<boolean> {
  const matches = await compare(password, passwordHash ?? DUMMY_HASH);
  // bcrypt ignores everything after byte 72, so a longer password must not count as a match.
  return passwordHash !== undefined && matches && !truncates(password);
}
