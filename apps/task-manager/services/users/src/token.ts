import { SESSION_MAX_AGE_SECONDS } from "@task-manager/shared";
import { SignJWT } from "jose";

/** Returns a function that signs a session JWT (HS256, `sub` = user id, 7 days). */
export function createTokenSigner(jwtSecret: string): (userId: string) => Promise<string> {
  const key = new TextEncoder().encode(jwtSecret);
  return (userId) =>
    new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
      .sign(key);
}
