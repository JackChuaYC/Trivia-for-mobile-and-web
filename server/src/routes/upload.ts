/**
 * Media upload for question content (host-only). Stores files on the server's disk
 * under config.uploadDir and serves them at /uploads/<file>. The returned URL path is
 * stored as a question's mediaUrl, so all existing display code works unchanged.
 *
 * Local-disk storage suits the LAN/offline use case — no external service needed.
 */
import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs";
import { Router } from "express";
import multer from "multer";
import { config } from "../config.js";

// Ensure the upload directory exists on startup.
fs.mkdirSync(config.uploadDir, { recursive: true });

// Only these media kinds are allowed (matches our QuestionType image/audio/video).
const ALLOWED_PREFIXES = ["image/", "audio/", "video/"];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    // Random name + the original extension (sanitized) to avoid collisions/traversal.
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "");
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_PREFIXES.some((p) => file.mimetype.startsWith(p))) cb(null, true);
    else cb(new Error("Only image, audio, or video files are allowed"));
  },
});

export const uploadRouter = Router();

// POST /api/upload  (multipart field name: "file") -> { url, type }
uploadRouter.post("/upload", (req, res) => {
  upload.single("file")(req, res, (err: unknown) => {
    if (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      // Multer size-limit errors surface here too.
      res.status(400).json({ error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No file provided" });
      return;
    }
    const kind = req.file.mimetype.split("/")[0]; // "image" | "audio" | "video"
    res.status(201).json({ url: `/uploads/${req.file.filename}`, type: kind });
  });
});
