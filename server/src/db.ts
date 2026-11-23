/**
 * Single shared PrismaClient instance for the whole server process.
 * Importing this everywhere avoids opening multiple DB connection pools.
 */
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
