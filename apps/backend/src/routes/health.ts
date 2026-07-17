import type { FastifyInstance } from "fastify";
import type { HealthResponse } from "@wcl/shared";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/health", async (): Promise<HealthResponse> => {
    return { status: "ok", time: new Date().toISOString() };
  });
}
