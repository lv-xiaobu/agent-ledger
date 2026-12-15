-- Anthropic 定价和发布日志（USD/百万 Token，按发布日 UTC 生效）。
-- https://platform.claude.com/docs/en/about-claude/pricing
-- https://platform.claude.com/docs/en/release-notes/overview
UPDATE "model_price"
SET "effective_from" = '2026-10-07T00:00:00Z'
WHERE "model" = 'claude-sonnet-5-5' AND "speed" = 'standard'
  AND "effective_from" = '2026-10-08T00:00:00Z'
  AND NOT EXISTS (
    SELECT 1 FROM "model_price"
    WHERE "model" = 'claude-sonnet-5-5' AND "speed" = 'standard'
      AND "effective_from" = '2026-10-07T00:00:00Z'
  );
--> statement-breakpoint
INSERT INTO "model_price" ("model", "speed", "effective_from", "input", "output", "cache_read", "cache_write_5m", "cache_write_1h")
VALUES
  ('claude-opus-5', 'standard', '2026-08-01T00:00:00Z', 5, 25, 0.5, 6.25, 10),
  ('claude-opus-5', 'fast', '2026-08-01T00:00:00Z', 10, 50, 1, 12.5, 20),
  ('claude-opus-5-5', 'standard', '2026-09-22T00:00:00Z', 4, 20, 0.2, 5, 8),
  ('claude-opus-5-5', 'fast', '2026-09-22T00:00:00Z', 8, 40, 0.4, 10, 16)
ON CONFLICT ("model", "speed", "effective_from") DO NOTHING;
