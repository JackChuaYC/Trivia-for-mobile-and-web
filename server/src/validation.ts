/**
 * Request-body validation with zod. Validating at the trust boundary (the API edge)
 * means the rest of the code can assume inputs are well-formed.
 */
import { z } from "zod";

export const questionTypeSchema = z.enum(["text", "image", "audio", "video"]);

export const loginSchema = z.object({
  password: z.string().min(1),
});

export const createBoardSchema = z.object({
  name: z.string().min(1).max(100),
});

export const updateBoardSchema = z.object({
  name: z.string().min(1).max(100),
});

export const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  order: z.number().int().min(0).optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  order: z.number().int().min(0).optional(),
});

export const createQuestionSchema = z.object({
  type: questionTypeSchema,
  prompt: z.string().min(1),
  mediaUrl: z.string().url().optional(),
  answer: z.string().min(1),
  value: z.number().int().positive(),
  isDailyDouble: z.boolean().optional(),
  order: z.number().int().min(0).optional(),
});

export const updateQuestionSchema = createQuestionSchema.partial();
