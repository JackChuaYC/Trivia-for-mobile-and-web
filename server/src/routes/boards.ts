/**
 * Question-bank CRUD. All routes require the host (mounted behind requireHost).
 *
 * Resource shape:
 *   Board  ──has many──▶ Category ──has many──▶ Question
 *
 * Routes:
 *   GET    /api/boards                      list board summaries
 *   POST   /api/boards                      create board
 *   GET    /api/boards/:id                  full board (categories + questions)
 *   PUT    /api/boards/:id                  rename board
 *   DELETE /api/boards/:id                  delete board (cascades)
 *   POST   /api/boards/:id/categories       add category
 *   PUT    /api/categories/:id              update category
 *   DELETE /api/categories/:id              delete category (cascades)
 *   POST   /api/categories/:id/questions    add question
 *   PUT    /api/questions/:id               update question
 *   DELETE /api/questions/:id               delete question
 */
import { Router } from "express";
import { prisma } from "../db.js";
import {
  createBoardSchema,
  updateBoardSchema,
  createCategorySchema,
  updateCategorySchema,
  createQuestionSchema,
  updateQuestionSchema,
} from "../validation.js";

export const boardsRouter = Router();

// ---- Boards -------------------------------------------------------------

boardsRouter.get("/boards", async (_req, res) => {
  const boards = await prisma.board.findMany({
    orderBy: { updatedAt: "desc" },
    include: { categories: { include: { _count: { select: { questions: true } } } } },
  });
  const summaries = boards.map((b) => ({
    id: b.id,
    name: b.name,
    categoryCount: b.categories.length,
    questionCount: b.categories.reduce((sum, c) => sum + c._count.questions, 0),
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
  const board = await prisma.board.create({ data: { name: parsed.data.name } });
  res.status(201).json(board);
});

boardsRouter.get("/boards/:id", async (req, res) => {
  const board = await prisma.board.findUnique({
    where: { id: req.params.id },
    include: {
      categories: {
        orderBy: { order: "asc" },
        include: { questions: { orderBy: { order: "asc" } } },
      },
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
    const board = await prisma.board.update({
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
    await prisma.board.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Board not found" });
  }
});

// ---- Categories ---------------------------------------------------------

boardsRouter.post("/boards/:id/categories", async (req, res) => {
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid category", details: parsed.error.issues });
    return;
  }
  const board = await prisma.board.findUnique({ where: { id: req.params.id } });
  if (!board) {
    res.status(404).json({ error: "Board not found" });
    return;
  }
  const category = await prisma.category.create({
    data: {
      boardId: req.params.id,
      name: parsed.data.name,
      order: parsed.data.order ?? 0,
    },
  });
  res.status(201).json(category);
});

boardsRouter.put("/categories/:id", async (req, res) => {
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid category", details: parsed.error.issues });
    return;
  }
  try {
    const category = await prisma.category.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json(category);
  } catch {
    res.status(404).json({ error: "Category not found" });
  }
});

boardsRouter.delete("/categories/:id", async (req, res) => {
  try {
    await prisma.category.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Category not found" });
  }
});

// ---- Questions ----------------------------------------------------------

boardsRouter.post("/categories/:id/questions", async (req, res) => {
  const parsed = createQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid question", details: parsed.error.issues });
    return;
  }
  const category = await prisma.category.findUnique({ where: { id: req.params.id } });
  if (!category) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  const question = await prisma.question.create({
    data: {
      categoryId: req.params.id,
      type: parsed.data.type,
      prompt: parsed.data.prompt,
      mediaUrl: parsed.data.mediaUrl,
      answer: parsed.data.answer,
      value: parsed.data.value,
      isDailyDouble: parsed.data.isDailyDouble ?? false,
      order: parsed.data.order ?? 0,
    },
  });
  res.status(201).json(question);
});

boardsRouter.put("/questions/:id", async (req, res) => {
  const parsed = updateQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid question", details: parsed.error.issues });
    return;
  }
  try {
    const question = await prisma.question.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json(question);
  } catch {
    res.status(404).json({ error: "Question not found" });
  }
});

boardsRouter.delete("/questions/:id", async (req, res) => {
  try {
    await prisma.question.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Question not found" });
  }
});
