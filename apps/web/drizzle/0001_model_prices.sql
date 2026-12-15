-- Anthropic 第一方 API 基础价，USD/百万 Token。
-- https://platform.claude.com/docs/en/about-claude/pricing
-- 生效日期按官方发布日 UTC 记录；Sonnet 5.5 的缓存降价见官方更新日志 2026-10-08。
-- 长上下文阶梯、地域、第三方渠道和订阅折扣没有记录在上传协议中。
INSERT INTO "model_price" ("model", "speed", "effective_from", "input", "output", "cache_read", "cache_write_5m", "cache_write_1h")
VALUES
  ('claude-sonnet-4-5-20250929', 'standard', '2025-09-29T00:00:00Z', 3, 15, 0.3, 3.75, 6),
  ('claude-haiku-4-5-20251001', 'standard', '2025-10-15T00:00:00Z', 1, 5, 0.1, 1.25, 2),
  ('claude-opus-4-5-20251101', 'standard', '2025-11-24T00:00:00Z', 5, 25, 0.5, 6.25, 10),
  ('claude-opus-4-6', 'standard', '2026-02-05T00:00:00Z', 5, 25, 0.5, 6.25, 10),
  ('claude-sonnet-4-6', 'standard', '2026-02-17T00:00:00Z', 3, 15, 0.3, 3.75, 6),
  ('claude-opus-4-7', 'standard', '2026-04-16T00:00:00Z', 5, 25, 0.5, 6.25, 10),
  ('claude-opus-4-8', 'standard', '2026-05-28T00:00:00Z', 5, 25, 0.5, 6.25, 10),
  ('claude-opus-4-8', 'fast', '2026-05-28T00:00:00Z', 10, 50, 1, 12.5, 20),
  ('claude-sonnet-5-5', 'standard', '2026-09-28T00:00:00Z', 2, 10, 0.2, 2.5, 4),
  ('claude-sonnet-5-5', 'standard', '2026-10-08T00:00:00Z', 2, 10, 0.1, 2.5, 4)
ON CONFLICT ("model", "speed", "effective_from") DO NOTHING;
