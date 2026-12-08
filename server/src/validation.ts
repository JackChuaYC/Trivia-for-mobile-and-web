/**
 * Request-body validation with zod. Validating at the trust boundary (the API edge)
 * means the rest of the code can assume inputs are well-formed.
 */
import { z } from "zod";

export const questionTypeSchema = z.enum(["text", "image", "audio", "video"]);

export const loginSchema = z.object({
  password: z.string().min(1),
});

// ---- Library: categories ----
export const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
});
export const updateCategorySchema = z.object({
  name: z.string().min(1).max(100),
});

// ---- Library: questions ----
export const createQuestionSchema = z.object({
  categoryId: z.string().min(1),
  type: questionTypeSchema,
  prompt: z.string().min(1),
  mediaUrl: z.string().url().optional(),
  answer: z.string().min(1),
  defaultValue: z.number().int().positive().optional(),
});
export const updateQuestionSchema = createQuestionSchema.partial();

// ---- Boards ----
export const createBoardSchema = z.object({
  name: z.string().min(1).max(100),
});
export const updateBoardSchema = z.object({
  name: z.string().min(1).max(100),
});

// ---- Board slots (placing a library question on a board) ----
export const createSlotSchema = z.object({
  questionId: z.string().min(1),
  columnLabel: z.string().min(1).max(100),
  column: z.number().int().min(0),
  row: z.number().int().min(0),
  value: z.number().int().positive(),
  isDailyDouble: z.boolean().optional(),
});
export const updateSlotSchema = z.object({
  columnLabel: z.string().min(1).max(100).optional(),
  column: z.number().int().min(0).optional(),
  row: z.number().int().min(0).optional(),
  value: z.number().int().positive().optional(),
  isDailyDouble: z.boolean().optional(),
});
