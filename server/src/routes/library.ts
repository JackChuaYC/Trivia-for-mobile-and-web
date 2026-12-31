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
import path from "node:path";
import fs from "node:fs/promises";
import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { config } from "../config.js";
import {
  createCategorySchema,
  updateCategorySchema,
  createQuestionSchema,
  updateQuestionSchema,
} from "../validation.js";

export const libraryRouter = Router();

/**
 * Delete an uploaded media file for a removed question, if safe to do so:
 *  - only files served from our /uploads path (never an external URL or arbitrary path),
 *  - only if no OTHER question still references the same file (uploads can be reused).
 * Best-effort: failures are logged, not fatal (the DB row is already gone).
 */
async function deleteUploadedMediaIfUnused(mediaUrl: string | null): Promise<void> {
  if (!mediaUrl || !mediaUrl.startsWith("/uploads/")) return;

  const stillUsed = await prisma.question.count({ where: { mediaUrl } });
  if (stillUsed > 0) return; // another question points at the same file; keep it.

  // Resolve the filename inside the upload dir and guard against path traversal.
  const filename = path.basename(mediaUrl); // strips any directory components
  const target = path.join(config.uploadDir, filename);
  const resolvedDir = path.resolve(config.uploadDir);
  if (!path.resolve(target).startsWith(resolvedDir + path.sep)) return; // outside uploads

  try {
    await fs.unlink(target);
  } catch (err) {
    // File may already be gone; log and move on.
    console.warn(`[uploads] could not delete ${target}:`, (err as Error).message);
  }
}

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
  // Collect uploaded media of the questions that will cascade-delete, for cleanup.
  const doomed = await prisma.question.findMany({
    where: { categoryId: req.params.id, mediaUrl: { startsWith: "/uploads/" } },
    select: { mediaUrl: true },
  });
  try {
    await prisma.category.delete({ where: { id: req.params.id } });
    // Category (and its questions) gone — clean up each now-unreferenced upload.
    for (const q of doomed) await deleteUploadedMediaIfUnused(q.mediaUrl);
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
  // Read the media reference BEFORE deleting, so we can clean up the file after.
  const existing = await prisma.question.findUnique({
    where: { id: req.params.id },
    select: { mediaUrl: true },
  });
  try {
    await prisma.question.delete({ where: { id: req.params.id } });
    // Delete happened: remove the uploaded file if it's no longer referenced.
    await deleteUploadedMediaIfUnused(existing?.mediaUrl ?? null);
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
