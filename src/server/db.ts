// Bazaar's own database. Imported by route handlers only.
import "server-only";
import { Pool } from "pg";

export interface Db {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
}

let pool: Pool | null = null;
function open(): Pool {
  if (!process.env.DATABASE_URL) throw new Error("No database is configured.");
  if (!pool) {
    // Many short-lived functions share the database: few connections each, given back quickly.
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 8000, statement_timeout: 15_000 });
    pool.on("error", (e) => console.error("Database connection:", e.message)); // an idle connection dropped: the next query opens another
  }
  return pool;
}

export const db: Db = { query: (text, values) => open().query(text, values) as never };

/** Everything in `run` is saved, or none of it. */
export async function transaction<T>(run: (tx: Db) => Promise<T>): Promise<T> {
  const client = await open().connect();
  try {
    await client.query("begin");
    const out = await run({ query: (text, values) => client.query(text, values) as never });
    await client.query("commit");
    client.release();
    return out;
  } catch (e) {
    await client.query("rollback").then(
      () => client.release(),
      (broken: Error) => client.release(broken),
    );
    throw e;
  }
}
