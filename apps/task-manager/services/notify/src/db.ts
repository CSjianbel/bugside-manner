import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "./generated/prisma/client.js";

/**
 * Prisma 7 talks to MySQL through a driver adapter. The MariaDB driver works
 * with MySQL 8; `allowPublicKeyRetrieval` lets it use MySQL 8's default
 * password auth on the private Compose network without TLS.
 */
export function createPrisma(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    allowPublicKeyRetrieval: true,
    connectionLimit: 5,
  });
  return new PrismaClient({ adapter });
}

export type { PrismaClient };
