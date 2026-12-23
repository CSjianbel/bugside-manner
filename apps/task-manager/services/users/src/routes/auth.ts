import { Router } from "express";
import {
  HttpError,
  LoginBody,
  RegisterBody,
  type AuthServiceResponse,
  type Logger,
  type ValidationErrorDetails,
} from "@task-manager/shared";
import type { PrismaClient } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";
import { hashPassword, verifyPassword } from "../password.js";
import { toUserResponse } from "../serializers.js";
import { createTokenSigner } from "../token.js";
import { parseInput } from "../validate.js";

export type AuthRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
  jwtSecret: string;
};

/** `POST /auth/register` and `POST /auth/login`. Neither needs `x-user-id`. */
export function authRoutes({ log, prisma, jwtSecret }: AuthRouteDeps): Router {
  const router = Router();
  const signToken = createTokenSigner(jwtSecret);

  router.post("/auth/register", async (req, res) => {
    const { email, name, password } = parseInput(RegisterBody, req.body);
    const passwordHash = await hashPassword(password);

    // The unique constraint detects duplicates: a read-then-write check would
    // let two concurrent registrations both pass.
    const user = await prisma.user
      .create({ data: { email, name, passwordHash } })
      .catch((err: unknown) => {
        if (isUniqueViolation(err)) throw emailTaken();
        throw err;
      });

    log.info({ userId: user.id }, "user registered");
    res.status(201).json({
      user: toUserResponse(user),
      token: await signToken(user.id),
    } satisfies AuthServiceResponse);
  });

  router.post("/auth/login", async (req, res) => {
    const { email, password } = parseInput(LoginBody, req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    const valid = await verifyPassword(password, user?.passwordHash);
    if (!user || !valid) {
      // For support only: the response must not reveal which emails exist.
      if (user) log.warn({ userId: user.id, reason: "wrong password" }, "login failed");
      else log.warn({ reason: "unknown email" }, "login failed");
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
    }

    log.info({ userId: user.id }, "login succeeded");
    res.json({
      user: toUserResponse(user),
      token: await signToken(user.id),
    } satisfies AuthServiceResponse);
  });

  return router;
}

/** Prisma's P2002. `email` is the only unique column a new user can collide on. */
function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

function emailTaken(): HttpError {
  const details: ValidationErrorDetails = {
    formErrors: [],
    fieldErrors: { email: ["An account with this email already exists"] },
  };
  return new HttpError(409, "CONFLICT", "An account with this email already exists", details);
}
