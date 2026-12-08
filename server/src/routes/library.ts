/**
 * The flat, reusable content library: categories and questions.
 * All routes require the host (mounted behind requireHost).
 *
 * Routes:
 *   GET    /api/categories                 list categories (with their questions)
 *   POST   /api/categories                 create category
 *   PUT    /api/categories/:id             rename category
 *   DELETE /api/categories/:id             delete category (cascades to its questions)
 *   GET    /api/questions                  list questions (optional ?categoryId=)
 *   POST   /api/questions                  create question
 *   PUT    /api/questions/:id              update question
 *   DELETE /api/questions/:id              delete question (blocked if used on a board)
 */
import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import {
  createCategorySchema,
  updateCategorySchema,
  createQuestionSchema,
  updateQuestionSchema,
} from "../validation.js";

export const libraryRouter = Router();

// ---- Categories ----

libraryRouter.get("/categories", async (_req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: { questions: { orderBy: { createdAt: "asc" } } },
  });
  res.json(categories);
});

libraryRouter.post("/categories", async (req, res) => {
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid category", details: parsed.error.issues });
    return;
  }
  const category = await prisma.category.create({ data: { name: parsed.data.name } });
  res.status(201).json(category);
});

libraryRouter.put("/categories/:id", async (req, res) => {
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid category", details: parsed.error.issues });
    return;
  }
  try {
    const category = await prisma.category.update({
      where: { id: req.params.id },
      data: { name: parsed.data.name },
    });
    res.json(category);
  } catch {
    res.status(404).json({ error: "Category not found" });
  }
});

libraryRouter.delete("/categories/:id", async (req, res) => {
  try {
    await prisma.category.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: "Category not found" });
  }
});

// ---- Questions ----

libraryRouter.get("/questions", async (req, res) => {
  const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
  const questions = await prisma.question.findMany({
    where: categoryId ? { categoryId } : undefined,
    orderBy: { createdAt: "asc" },
  });
  res.json(questions);
});

libraryRouter.post("/questions", async (req, res) => {
  const parsed = createQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid question", details: parsed.error.issues });
    return;
  }
  const category = await prisma.category.findUnique({ where: { id: parsed.data.categoryId } });
  if (!category) {
    res.status(400).json({ error: "categoryId does not exist" });
    return;
  }
  const question = await prisma.question.create({
    data: {
      categoryId: parsed.data.categoryId,
      type: parsed.data.type,
      prompt: parsed.data.prompt,
      mediaUrl: parsed.data.mediaUrl,
      answer: parsed.data.answer,
      defaultValue: parsed.data.defaultValue ?? 100,
    },
  });
  res.status(201).json(question);
});

libraryRouter.put("/questions/:id", async (req, res) => {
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

libraryRouter.delete("/questions/:id", async (req, res) => {
  try {
    await prisma.question.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) {
    // onDelete: Restrict throws P2003 when the question is still used by a board slot.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      res.status(409).json({
        error: "Question is in use on one or more boards. Remove it from those boards first.",
      });
      return;
    }
    res.status(404).json({ error: "Question not found" });
  }
});
