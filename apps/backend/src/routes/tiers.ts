import type { FastifyInstance } from "fastify";
import type { TiersResponse } from "@wcl/shared";
import { prisma } from "../db.js";
import { toSharedTier } from "./helpers.js";

export async function tierRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/tiers — tracked tiers, newest first, with their boss encounters.
  app.get("/api/tiers", async (): Promise<TiersResponse> => {
    const tiers = await prisma.tier.findMany({
      where: { tracked: true },
      include: { encounters: true },
      orderBy: { sortOrder: "desc" },
    });
    return tiers.map(toSharedTier);
  });
}
