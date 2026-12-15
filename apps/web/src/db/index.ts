import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const client = postgres(process.env.DATABASE_URL!, process.env.RENDER === "true" ? {
  max: 3,
  idle_timeout: 10,
  connect_timeout: 10,
} : {});
export const db = drizzle(client, { schema });
