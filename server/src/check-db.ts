import { describeDatabaseError, getDatabasePool } from "./db.js";

async function checkDatabase(): Promise<void> {
  const pool = getDatabasePool();
  try {
    await pool.query("SELECT 1");
    console.log("PostgreSQL connection verified (SELECT 1).");
  } finally {
    await pool.end();
  }
}

checkDatabase().catch((error: unknown) => {
  console.error(describeDatabaseError(error));
  process.exitCode = 1;
});
