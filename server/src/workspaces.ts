import { getDatabasePool } from "./db.js";

type Workspace = {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
};

type Query = (sql: string, values: string[]) => Promise<{ rows: Workspace[] }>;
const fields = 'id, name, created_at AS "createdAt", updated_at AS "updatedAt"';

export function workspaceStore(
  query: Query = (sql, values) =>
    getDatabasePool().query<Workspace>(sql, values),
) {
  return {
    async create(ownerId: string, name: string) {
      const { rows } = await query(
        `INSERT INTO public.workspaces (owner_user_id, name)
         VALUES ($1, $2) RETURNING ${fields}`,
        [ownerId, name],
      );
      return rows[0];
    },
    async listOwned(ownerId: string) {
      const { rows } = await query(
        `SELECT ${fields} FROM public.workspaces
         WHERE owner_user_id = $1 ORDER BY created_at, id`,
        [ownerId],
      );
      return rows;
    },
    // Shared ownership check: both missing and inaccessible IDs yield null.
    async findOwned(workspaceId: string, ownerId: string) {
      const { rows } = await query(
        `SELECT ${fields} FROM public.workspaces
         WHERE id = $1 AND owner_user_id = $2`,
        [workspaceId, ownerId],
      );
      return rows[0] ?? null;
    },
  };
}
