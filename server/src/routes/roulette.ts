/**
 * RuLEEtte content library: host-authored wheel positions (the "onion" pairs).
 * All routes require the host (mounted behind requireHost), like the question bank.
 *
 * Routes:
 *   GET    /api/roulette/positions        list positions (wheel order)
 *   POST   /api/roulette/positions        create a position (rule + inner prompt/modifier)
 *   PUT    /api/roulette/positions/:id     update a position
 *   DELETE /api/roulette/positions/:id     delete a position
 */
import { Router } from "express";
import { prisma } from "../db.js";
import {
  createRoulettePositionSchema,
  updateRoulettePositionSchema,
} from "../validation.js";

export const rouletteRouter = Router();

rouletteRouter.get("/roulette/positions", async (_req, res) => {
  const positions = await prisma.roulettePosition.findMany({
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  });
  res.json(positions);
});

rouletteRouter.post("/roulette/positions", async (req, res) => {
  const parsed = createRoulettePositionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid position", details: parsed.error.issues });
    return;
  }
  const position = await prisma.roulettePosition.create({
    data: {
      rule: parsed.data.rule,
      flipText: parsed.data.flipText ?? null,
      innerType: parsed.data.innerType,
      innerText: parsed.data.innerText ?? "",
      modifierId: parsed.data.modifierId ?? null,
      order: parsed.data.order ?? 0,
    },
  });
  res.status(201).json(position);
});

rouletteRouter.put("/roulette/positions/:id", async (req, res) => {
  const parsed = updateRoulettePositionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid position", details: parsed.error.issues });
    return;
  }
  try {
    const position = await prisma.roulettePosition.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json(position);
  } catch {
    res.status(404).json({ error: "Position not found" });
  }
});

rouletteRouter.delete("/roulette/positions/:id", async (req, res) => {
  try {
    await prisma.roulettePosition.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Position not found" });
  }
});
