import { z } from "zod";

const iso = z.string().datetime();
const count = z.number().int().nonnegative();

export const bucketSchema = z.object({
  hour: iso,
  model: z.string().min(1),
  speed: z.string().min(1),
  turns: count,
  inputTokens: count,
  outputTokens: count,
  cacheReadTokens: count,
  cacheWrite5mTokens: count,
  cacheWrite1hTokens: count,
  webSearchRequests: count,
});

export const runSchema = z.object({
  runKey: z.string().min(1),
  sessionKey: z.string().min(1),
  projectKey: z.string().min(1),
  agentType: z.string().min(1),
  startedAt: iso,
  endedAt: iso,
  toolCalls: count,
  imageReads: count,
  fixedWaitSeconds: z.number().nonnegative(),
  peakContextTokens: count,
  tools: z.array(z.object({ name: z.string().min(1), calls: count })),
  buckets: z.array(bucketSchema),
});

export const uploadSchema = z.object({
  schemaVersion: z.literal(1),
  cliVersion: z.string().min(1),
  generatedAt: iso,
  projects: z.array(z.object({ projectKey: z.string().min(1) })),
  runs: z.array(runSchema),
});

export type Bucket = z.infer<typeof bucketSchema>;
export type Run = z.infer<typeof runSchema>;
export type Upload = z.infer<typeof uploadSchema>;
