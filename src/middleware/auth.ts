import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { ALLOWED_ROLES } from '../db/users.ts';

export const SESSION_COOKIE_NAME = 'meta_role_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// Salted scrypt hash of the requested generic role passcode (never stored in plaintext)
const DEFAULT_ROLE_PASSWORD_SALT = '44db317dd15add998770542933ff73c1';
const DEFAULT_ROLE_PASSWORD_HASH =
  '77c4d7fee7510533cd685395d6da29d050a4428682e2a539d67bde6f2a018f58ff85fb534be132e3f7f408325f2bc75f536f93561cc6a6912a1f758fecd29fac';

export interface RoleSessionPayload {
  uid: string;
  role: 'Administrador' | 'Ejecutivo' | 'Licitaciones' | 'Ventas' | 'Comercial';
  isAdmin: boolean;
  loginAt: string;
  exp: number;
}

export interface AuthRequest extends Request {
  user?: { uid: string };
  userEmail?: string;
  userRole?: RoleSessionPayload['role'];
  isAdmin?: boolean;
  roleSession?: RoleSessionPayload;
}

export function verifyRolePassword(candidateRaw: string): boolean {
  const candidate = candidateRaw.trim();
  if (!candidate) return false;

  const envPassword = process.env.APP_ROLE_PASSWORD?.trim();
  if (envPassword) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(envPassword, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  try {
    const derived = crypto.scryptSync(candidate, DEFAULT_ROLE_PASSWORD_SALT, 64);
    const expected = Buffer.from(DEFAULT_ROLE_PASSWORD_HASH, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(session: RoleSessionPayload): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): RoleSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as RoleSessionPayload;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.role !== 'string' ||
      !ALLOWED_ROLES.has(parsed.role) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {
      ...parsed,
      isAdmin: parsed.role === 'Administrador',
    };
  } catch {
    return null;
  }
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const pairs = header.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractSessionFromRequest(req: Request): RoleSessionPayload | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const verified = verifySessionToken(token);
    if (verified) return verified;
  }
  const cookieToken = readCookie(req, SESSION_COOKIE_NAME);
  return verifySessionToken(cookieToken);
}

export function requireCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.headers.authorization?.startsWith('Bearer ')) {
    next();
    return;
  }
  if (req.headers['x-requested-with'] === 'meta-app') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (origin && host) {
    try {
      if (new URL(origin).host === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
  }
  res.status(403).json({ error: 'Origen de solicitud no permitido.' });
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Iniciá sesión seleccionando tu rol para continuar.' });
    return;
  }
  req.user = { uid: session.uid };
  req.userEmail = session.role;
  req.userRole = session.role;
  req.isAdmin = session.isAdmin;
  req.roleSession = session;
  next();
}
