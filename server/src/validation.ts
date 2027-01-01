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
// mediaUrl accepts an absolute URL (pasted) OR a server-relative "/uploads/.." path
// (from a local upload). A question needs EITHER a prompt or media.
const mediaUrlSchema = z
  .string()
  .refine((v) => /^https?:\/\//i.test(v) || v.startsWith("/"), {
    message: "mediaUrl must be a URL or an uploaded path",
  });

export const createQuestionSchema = z
  .object({
    categoryId: z.string().min(1),
    type: questionTypeSchema,
    prompt: z.string().optional(),
    mediaUrl: mediaUrlSchema.optional(),
    answer: z.string().min(1),
    defaultValue: z.number().int().positive().optional(),
  })
  .refine((q) => (q.prompt && q.prompt.trim().length > 0) || !!q.mediaUrl, {
    message: "Add question text or attach media",
    path: ["prompt"],
  });

export const updateQuestionSchema = z.object({
  categoryId: z.string().min(1).optional(),
  type: questionTypeSchema.optional(),
  prompt: z.string().optional(),
  mediaUrl: mediaUrlSchema.optional(),
  answer: z.string().min(1).optional(),
  defaultValue: z.number().int().positive().optional(),
});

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

// ---- RuLEEtte positions (host-authored wheel content) ----
export const rouletteInnerTypeSchema = z.enum(["prompt", "modifier", "gamechanger"]);
export const gameChangingModifierIdSchema = z.enum([
  "left",
  "clone",
  "flip",
  "swap",
  "australia",
  "freakyFriday",
]);
export const createRoulettePositionSchema = z.object({
  rule: z.string().min(1).max(280),
  flipText: z.string().max(280).optional().nullable(),
  innerType: rouletteInnerTypeSchema,
  // For gamechanger inners the text is optional (the modifier id carries the meaning).
  innerText: z.string().max(280).optional().default(""),
  modifierId: gameChangingModifierIdSchema.optional().nullable(),
  order: z.number().int().min(0).optional(),
});
export const updateRoulettePositionSchema = z.object({
  rule: z.string().min(1).max(280).optional(),
  flipText: z.string().max(280).optional().nullable(),
  innerType: rouletteInnerTypeSchema.optional(),
  innerText: z.string().max(280).optional(),
  modifierId: gameChangingModifierIdSchema.optional().nullable(),
  order: z.number().int().min(0).optional(),
});
