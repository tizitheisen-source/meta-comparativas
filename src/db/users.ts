import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export const ALLOWED_ROLES = new Set([
  'Administrador',
  'Ejecutivo',
  'Licitaciones',
  'Ventas',
  'Comercial',
]);

export interface RoleAccountSpec {
  uid: string;
  role: 'Administrador' | 'Ejecutivo' | 'Licitaciones' | 'Ventas' | 'Comercial';
  isAdmin: boolean;
}

export const ROLE_ACCOUNTS: readonly RoleAccountSpec[] = [
  { uid: 'role:administrador', role: 'Administrador', isAdmin: true },
  { uid: 'role:ejecutivo', role: 'Ejecutivo', isAdmin: false },
  { uid: 'role:licitaciones', role: 'Licitaciones', isAdmin: false },
  { uid: 'role:ventas', role: 'Ventas', isAdmin: false },
  { uid: 'role:comercial', role: 'Comercial', isAdmin: false },
];

export function getRoleAccountSpec(role: string): RoleAccountSpec | null {
  return ROLE_ACCOUNTS.find((a) => a.role === role) ?? null;
}

export async function ensureRoleUsers() {
  try {
    const saved = [];
    for (const acc of ROLE_ACCOUNTS) {
      const row = await upsertUser(acc.uid, acc.role, acc.isAdmin, acc.role);
      saved.push(row);
    }
    return saved;
  } catch (error) {
    console.error('Database role users seed failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertUser(
  uid: string,
  email: string,
  isAdmin: boolean,
  requestedRole?: string
) {
  try {
    const existing = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        isAdmin: users.isAdmin,
      })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    const safeRole =
      requestedRole && ALLOWED_ROLES.has(requestedRole)
        ? requestedRole
        : existing[0]?.role || 'Comercial';

    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        role: safeRole,
        isAdmin,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          role: safeRole,
          isAdmin,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        isAdmin: users.isAdmin,
      });

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        isAdmin: users.isAdmin,
      })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user read failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
