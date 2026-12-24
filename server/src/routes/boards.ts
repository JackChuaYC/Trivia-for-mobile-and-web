/**
 * Jackpardy boards and their slots. A board is an ARRANGEMENT: each slot places a
 * library question at a (column, row) with a per-board value. Slots reference
 * questions by id (reuse), they do not copy them.
 * All routes require the host (mounted behind requireHost).
 *
 * Routes:
 *   GET    /api/boards                   list board summaries
 *   POST   /api/boards                   create empty board
 *   GET    /api/boards/:id               full board (slots + referenced questions)
 *   PUT    /api/boards/:id               rename board
 *   DELETE /api/boards/:id               delete board (cascades its slots, not questions)
 *   POST   /api/boards/:id/slots         add a slot (place a question)
 *   PUT    /api/slots/:id                update a slot (move / revalue / daily-double)
 *   DELETE /api/slots/:id                remove a slot from its board
 */
import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import {
  createBoardSchema,
  updateBoardSchema,
  createSlotSchema,
  updateSlotSchema,
} from "../validation.js";

export const boardsRouter = Router();

// ---- Boards ----

boardsRouter.get("/boards", async (_req, res) => {
  const boards = await prisma.jackpardyBoard.findMany({
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { slots: true } } },
  });
  const summaries = boards.map((b) => ({
    id: b.id,
    name: b.name,
    slotCount: b._count.slots,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  }));
  res.json(summaries);
});

boardsRouter.post("/boards", async (req, res) => {
  const parsed = createBoardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid board", details: parsed.error.issues });
    return;
  }
  const board = await prisma.jackpardyBoard.create({ data: { name: parsed.data.name } });
  res.status(201).json(board);
});

boardsRouter.get("/boards/:id", async (req, res) => {
  const board = await prisma.jackpardyBoard.findUnique({
    where: { id: req.params.id },
    include: {
      slots: { orderBy: [{ column: "asc" }, { row: "asc" }], include: { question: true } },
    },
  });
  if (!board) {
    res.status(404).json({ error: "Board not found" });
    return;
  }
  res.json(board);
});

boardsRouter.put("/boards/:id", async (req, res) => {
  const parsed = updateBoardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid board", details: parsed.error.issues });
    return;
  }
  try {
    const board = await prisma.jackpardyBoard.update({
      where: { id: req.params.id },
      data: { name: parsed.data.name },
    });
    res.json(board);
  } catch {
    res.status(404).json({ error: "Board not found" });
  }
});

boardsRouter.delete("/boards/:id", async (req, res) => {
  try {
    await prisma.jackpardyBoard.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Board not found" });
  }
});

// ---- Slots ----

boardsRouter.post("/boards/:id/slots", async (req, res) => {
  const parsed = createSlotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid slot", details: parsed.error.issues });
    return;
  }
  const board = await prisma.jackpardyBoard.findUnique({ where: { id: req.params.id } });
  if (!board) {
    res.status(404).json({ error: "Board not found" });
    return;
  }
  const question = await prisma.question.findUnique({ where: { id: parsed.data.questionId } });
  if (!question) {
    res.status(400).json({ error: "questionId does not exist" });
    return;
  }
  try {
    const slot = await prisma.boardSlot.create({
      data: {
        boardId: req.params.id,
        questionId: parsed.data.questionId,
        columnLabel: parsed.data.columnLabel,
        column: parsed.data.column,
        row: parsed.data.row,
        value: parsed.data.value,
        isDailyDouble: parsed.data.isDailyDouble ?? false,
      },
      include: { question: true },
    });
    res.status(201).json(slot);
  } catch (err) {
    // @@unique([boardId, column, row]) violation -> P2002: position already taken.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({ error: "That board position is already occupied." });
      return;
    }
    throw err;
  }
});

boardsRouter.put("/slots/:id", async (req, res) => {
  const parsed = updateSlotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid slot", details: parsed.error.issues });
    return;
  }
  try {
    // Enforce AT MOST ONE Daily Double per board: when turning this slot into a DD,
    // clear the flag on every other slot of the same board first (one transaction).
    if (parsed.data.isDailyDouble === true) {
      const current = await prisma.boardSlot.findUnique({
        where: { id: req.params.id },
        select: { boardId: true },
      });
      if (!current) {
        res.status(404).json({ error: "Slot not found" });
        return;
      }
      const slot = await prisma.$transaction(async (tx) => {
        await tx.boardSlot.updateMany({
          where: { boardId: current.boardId, isDailyDouble: true, NOT: { id: req.params.id } },
          data: { isDailyDouble: false },
        });
        return tx.boardSlot.update({
          where: { id: req.params.id },
          data: parsed.data,
          include: { question: true },
        });
      });
      res.json(slot);
      return;
    }

    const slot = await prisma.boardSlot.update({
      where: { id: req.params.id },
      data: parsed.data,
      include: { question: true },
    });
    res.json(slot);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({ error: "That board position is already occupied." });
      return;
    }
    res.status(404).json({ error: "Slot not found" });
  }
});

boardsRouter.delete("/slots/:id", async (req, res) => {
  try {
    await prisma.boardSlot.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Slot not found" });
  }
});
