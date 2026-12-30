import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

// === Shared Corporate Auth (Correo @meta.com.ar + Rol) ===
const ADMIN_EMAILS = new Set(['ttheisen@meta.com.ar', 'licitaciones@meta.com.ar']);
const CORPORATE_EMAIL_REGEX = /^[^@\s]+@meta\.com\.ar$/;
const ALLOWED_ROLES = new Set(['Ejecutivo', 'Licitaciones', 'Ventas', 'Comercial']);
const SESSION_COOKIE_NAME = 'meta_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface ServerSession {
  email: string;
  role: 'Ejecutivo' | 'Licitaciones' | 'Ventas' | 'Comercial';
  isAdmin: boolean;
  loginAt: string;
  exp: number;
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function signSession(session: ServerSession): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined | null): ServerSession | null {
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
    ) as ServerSession;
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      !CORPORATE_EMAIL_REGEX.test(parsed.email) ||
      typeof parsed.role !== 'string' ||
      !ALLOWED_ROLES.has(parsed.role) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {
      ...parsed,
      isAdmin: ADMIN_EMAILS.has(parsed.email),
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

function extractSessionFromRequest(req: Request): ServerSession | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifySessionToken(bearer);
    if (verified) return verified;
  }
  const cookieToken = readCookie(req, SESSION_COOKIE_NAME);
  return verifySessionToken(cookieToken);
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'meta-app') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function requireSession(req: Request, res: Response, next: NextFunction): void {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Iniciá sesión con tu correo y rol para continuar.' });
    return;
  }
  (req as Request & { userSession: ServerSession }).userSession = session;
  next();
}

function requireCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (!isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Origen de solicitud no permitido.' });
    return;
  }
  next();
}

// === Shared File-Backed Server Store (Cross-Device Sync + SSE) ===
const DATA_DIR = path.resolve(__dirname, '.data');
const BASES_DIR = path.resolve(DATA_DIR, 'bases');
const CONFIG_DIR = path.resolve(DATA_DIR, 'config');

const OPERATIONAL_BASE_IDS = new Set(['compartida', 'listaPrecios', 'resumenSaldos']);
const ADMIN_BASE_IDS = new Set(['osfa', 'osfaV2', 'dadse', 'cotizador', 'marcas']);
const ALL_BASE_IDS = new Set([...OPERATIONAL_BASE_IDS, ...ADMIN_BASE_IDS]);
const ALL_CONFIG_IDS = new Set(['equivalences', 'rentaMinima', 'rentaMinimaRules']);

interface StoredEnvelope {
  id: string;
  version: number;
  updatedByEmail: string;
  updatedAt: string;
  data: unknown;
}

function ensureDataDirs(): void {
  fs.mkdirSync(BASES_DIR, { recursive: true });
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

function resolveSafeJsonPath(baseDir: string, id: string): string | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) return null;
  const resolved = path.resolve(baseDir, `${id}.json`);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function readEnvelope(baseDir: string, id: string): StoredEnvelope | null {
  const filePath = resolveSafeJsonPath(baseDir, id);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as StoredEnvelope;
  } catch (err) {
    console.error(`[store] Error leyendo ${id}:`, err);
    return null;
  }
}

function writeEnvelopeAtomic(baseDir: string, id: string, envelope: StoredEnvelope): void {
  const filePath = resolveSafeJsonPath(baseDir, id);
  if (!filePath) throw new Error('Identificador de base inválido.');
  ensureDataDirs();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(envelope), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

const sseClients = new Set<Response>();

function broadcastStoreEvent(event: {
  type: 'base' | 'config';
  id: string;
  version: number;
  updatedByEmail: string;
  updatedAt: string;
}): void {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(line);
    } catch {
      sseClients.delete(client);
    }
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    fApertura: {
      type: 'string',
      description: 'Fecha de apertura en formato ISO yyyy-mm-dd, o cadena vacía si no figura.',
    },
    nombreCliente: {
      type: 'string',
      description: 'Nombre del organismo, hospital, ministerio o cliente licitante.',
    },
    proceso: {
      type: 'string',
      description: 'Código o número del proceso / licitación / concurso / compulsa.',
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          r: { type: 'string', description: 'Número o etiqueta del renglón (ej: "1", "32 ALT.").' },
          codigo: { type: 'string', description: 'Código del producto si figura.' },
          detalle: { type: 'string', description: 'Descripción / detalle del medicamento o insumo.' },
          monodroga: { type: 'string', description: 'Monodroga / principio activo si figura.' },
          laboratorio: { type: 'string', description: 'Laboratorio fabricante del producto cotizado.' },
          cEnv: { type: 'number', description: 'Cantidad de envases o cantidad solicitada.' },
          unidadesPorEnvase: {
            type: 'number',
            description:
              'Unidades por envase cuando el renglón se evalúa en unidad ("unidad"); 1 cuando se evalúa en "caja".',
          },
          unitMode: {
            type: 'string',
            enum: ['caja', 'unidad'],
            description:
              '"unidad" si META cotizó por unidad (C.UNIT) y todos los precios fueron convertidos a unitario; "caja" si META cotizó por caja entera (C. ENV) y todos los precios fueron convertidos a caja entera.',
          },
          costoMeta: { type: 'number', description: 'Costo META si figura en el documento; si no, omitir o 0.' },
          pcioVenta: {
            type: 'number',
            description: 'Precio ofertado por Droguería META en la misma unidad de medida indicada por unitMode.',
          },
          ganador: {
            type: 'string',
            description:
              'Oferente con el menor precio válido entre quienes cotizaron ESE MISMO renglón (ya unificados a la misma unidad). Si META tiene el menor precio, devolver "META".',
          },
          lab1: {
            type: 'string',
            description:
              'Laboratorio ganador (LAB 1). Si el documento contiene el texto literal "LAB 1", conservar exactamente "LAB 1". Si viene vacío, guion o N/A, devolver "N/A".',
          },
          pcio1: {
            type: 'number',
            description:
              'Menor precio válido (ganador) de ese mismo renglón, ya convertido y unificado a la misma unidad de medida indicada por unitMode.',
          },
        },
        required: ['detalle', 'unitMode'],
      },
    },
  },
  required: ['items'],
};

const SYSTEM_INSTRUCTION = `Sos un asistente experto en extracción y comparación de licitaciones farmacéuticas en Argentina para Droguería META.
Reglas estrictas:
1. FILTRO OBLIGATORIO: Incluí en "items" ÚNICAMENTE los renglones donde Droguería META ("META" / "DROGUERIA META") haya presentado cotización. Ignorá por completo todos los demás renglones aunque la imagen o acta tenga 20 oferentes y decenas de ítems.
2. COMPARACIÓN POR MISMO RENGLÓN: Para cada renglón cotizado por META, compará únicamente entre los oferentes que efectivamente cotizaron ESE mismo renglón/producto (ej.: si solo 4 de 20 oferentes cotizaron ese ítem, compará solo entre esos 4).
3. UNIFICACIÓN OBLIGATORIA DE UNIDAD DE MEDIDA antes de elegir ganador y PCIO 1:
   - Si META cotizó por unidad (C.UNIT): convertí todos los precios de los demás oferentes a precio unitario (dividiendo el precio de caja/envase por la cantidad de unidades por envase) y devolvé unitMode: "unidad" junto con unidadesPorEnvase.
   - Si META cotizó por caja entera (C. ENV): convertí todos los precios de los demás oferentes a precio por caja entera (multiplicando el precio unitario por las unidades por envase) y devolvé unitMode: "caja" y unidadesPorEnvase: 1.
   - Tanto "pcioVenta" (META) como "pcio1" (mejor precio ganador) deben quedar expresados en esa misma unidad unificada.
4. GANADOR Y PCIO 1: Determiná "ganador" como el oferente con el precio válido más bajo en la unidad unificada y "pcio1" como ese menor precio. Si el ganador es META, devolvé ganador: "META".
5. Extraé únicamente datos realmente presentes en el documento; NO inventes precios ni cantidades.
6. Convertí montos argentinos (ej: "$ 1.234.567,89") a números decimales estándar (ej: 1234567.89).
7. Si la fecha viene como dd/mm/aaaa, convertila a yyyy-mm-dd.
8. Si en la columna de laboratorio ganador (LAB 1) aparece el texto literal "LAB 1", devolvelo EXACTAMENTE como "LAB 1" (es un oferente real independiente). Únicamente si LAB 1 está vacío, con guion ("-") o dice "N/A", devolvé "N/A".
9. No uses ni recalcules R[%]. Respondé únicamente con JSON válido acorde al esquema.`;

async function startServer() {
  ensureDataDirs();
  const app = express();
  app.set('trust proxy', 1);

  const jsonAi = express.json({ limit: '20mb' });
  const jsonStore = express.json({ limit: '60mb' });
  const jsonAuth = express.json({ limit: '10kb' });

  // === Auth endpoints (Correo @meta.com.ar + Rol) ===
  app.post('/api/auth/login', jsonAuth, requireCsrfGuard, (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const rawRole = typeof req.body?.role === 'string' ? req.body.role : '';
    const email = normalizeEmail(rawEmail);

    if (!email || !CORPORATE_EMAIL_REGEX.test(email)) {
      res.status(400).json({
        error: 'Ingresá un correo corporativo válido (@meta.com.ar).',
      });
      return;
    }
    if (!ALLOWED_ROLES.has(rawRole)) {
      res.status(400).json({ error: 'Seleccioná un rol válido.' });
      return;
    }

    const session: ServerSession = {
      email,
      role: rawRole as ServerSession['role'],
      isAdmin: ADMIN_EMAILS.has(email),
      loginAt: new Date().toISOString(),
      exp: Date.now() + SESSION_TTL_MS,
    };
    const token = signSession(session);

    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    );

    res.json({
      session: {
        email: session.email,
        role: session.role,
        isAdmin: session.isAdmin,
        loginAt: session.loginAt,
      },
      token,
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = extractSessionFromRequest(req);
    if (!session) {
      res.json({ session: null });
      return;
    }
    res.json({
      session: {
        email: session.email,
        role: session.role,
        isAdmin: session.isAdmin,
        loginAt: session.loginAt,
      },
      token: signSession(session),
    });
  });

  app.post('/api/auth/logout', requireCsrfGuard, (_req, res) => {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    );
    res.json({ ok: true });
  });

  // === Shared Server Store endpoints ===
  app.get('/api/store/snapshot', requireSession, (_req, res) => {
    const bases: Record<string, unknown> = {};
    const versions: Record<string, number> = {};
    const existingBaseIds: string[] = [];
    let latestIso: string | null = null;

    for (const id of ALL_BASE_IDS) {
      const env = readEnvelope(BASES_DIR, id);
      if (env) {
        existingBaseIds.push(id);
        bases[id] = env.data;
        versions[`base:${id}`] = env.version;
        if (!latestIso || env.updatedAt > latestIso) latestIso = env.updatedAt;
      }
    }

    const configs: Record<string, unknown> = {};
    for (const id of ALL_CONFIG_IDS) {
      const env = readEnvelope(CONFIG_DIR, id);
      if (env) {
        configs[id] = env.data;
        versions[`config:${id}`] = env.version;
        if (!latestIso || env.updatedAt > latestIso) latestIso = env.updatedAt;
      }
    }

    res.json({ bases, configs, versions, existingBaseIds, lastUpdatedAtIso: latestIso });
  });

  app.get('/api/store/bases/:baseId', requireSession, (req, res) => {
    const baseId = req.params.baseId;
    if (!ALL_BASE_IDS.has(baseId)) {
      res.status(400).json({ error: 'Base no válida.' });
      return;
    }
    const env = readEnvelope(BASES_DIR, baseId);
    if (!env) {
      res.status(404).json({ error: 'Base no publicada aún.' });
      return;
    }
    res.json(env);
  });

  app.put('/api/store/bases/:baseId', jsonStore, requireCsrfGuard, requireSession, (req, res) => {
    const session = (req as Request & { userSession: ServerSession }).userSession;
    const baseId = req.params.baseId;
    if (!ALL_BASE_IDS.has(baseId)) {
      res.status(400).json({ error: 'Base no válida.' });
      return;
    }
    if (ADMIN_BASE_IDS.has(baseId) && !session.isAdmin) {
      res.status(403).json({
        error: 'Solo los administradores pueden modificar esta base.',
      });
      return;
    }

    const payload = req.body?.data;
    if (payload === undefined || payload === null || typeof payload !== 'object') {
      res.status(400).json({ error: 'Datos de base inválidos.' });
      return;
    }

    const prev = readEnvelope(BASES_DIR, baseId);
    const version = Math.max((prev?.version ?? 0) + 1, Date.now());
    const updatedAt = new Date().toISOString();
    const env: StoredEnvelope = {
      id: baseId,
      version,
      updatedByEmail: session.email,
      updatedAt,
      data: payload,
    };

    try {
      writeEnvelopeAtomic(BASES_DIR, baseId, env);
      broadcastStoreEvent({
        type: 'base',
        id: baseId,
        version,
        updatedByEmail: session.email,
        updatedAt,
      });
      res.json({ ok: true, version, updatedAt, updatedByEmail: session.email });
    } catch (err) {
      console.error(`[api/store/bases/${baseId}]`, err);
      res.status(500).json({ error: 'No se pudo guardar la base en el servidor.' });
    }
  });

  app.get('/api/store/config/:configId', requireSession, (req, res) => {
    const configId = req.params.configId;
    if (!ALL_CONFIG_IDS.has(configId)) {
      res.status(400).json({ error: 'Configuración no válida.' });
      return;
    }
    const env = readEnvelope(CONFIG_DIR, configId);
    if (!env) {
      res.status(404).json({ error: 'Configuración no publicada aún.' });
      return;
    }
    res.json(env);
  });

  app.put('/api/store/config/:configId', jsonStore, requireCsrfGuard, requireSession, (req, res) => {
    const session = (req as Request & { userSession: ServerSession }).userSession;
    const configId = req.params.configId;
    if (!ALL_CONFIG_IDS.has(configId)) {
      res.status(400).json({ error: 'Configuración no válida.' });
      return;
    }
    if (!session.isAdmin) {
      res.status(403).json({
        error: 'Solo los administradores pueden modificar la configuración global.',
      });
      return;
    }

    const payload = req.body?.data;
    if (payload === undefined) {
      res.status(400).json({ error: 'Valor de configuración inválido.' });
      return;
    }

    const prev = readEnvelope(CONFIG_DIR, configId);
    const version = Math.max((prev?.version ?? 0) + 1, Date.now());
    const updatedAt = new Date().toISOString();
    const env: StoredEnvelope = {
      id: configId,
      version,
      updatedByEmail: session.email,
      updatedAt,
      data: payload,
    };

    try {
      writeEnvelopeAtomic(CONFIG_DIR, configId, env);
      broadcastStoreEvent({
        type: 'config',
        id: configId,
        version,
        updatedByEmail: session.email,
        updatedAt,
      });
      res.json({ ok: true, version, updatedAt, updatedByEmail: session.email });
    } catch (err) {
      console.error(`[api/store/config/${configId}]`, err);
      res.status(500).json({ error: 'No se pudo guardar la configuración en el servidor.' });
    }
  });

  app.get('/api/store/events', requireSession, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.post('/api/ai/extract-comparativa', jsonAi, requireCsrfGuard, requireSession, async (req, res) => {
    try {
      const { fileName, mimeType, base64Data, textContent } = req.body ?? {};
      if (!base64Data && !textContent) {
        res.status(400).json({ error: 'Falta el contenido del archivo a analizar.' });
        return;
      }

      const inputBlocks: Array<Record<string, unknown>> = [];

      if (base64Data && mimeType) {
        if (!ALLOWED_MIME_TYPES.has(String(mimeType))) {
          res.status(400).json({
            error: `Tipo de archivo no soportado: ${mimeType}. Subí un PDF, imagen (PNG/JPG/WEBP) o planilla Excel/CSV.`,
          });
          return;
        }
        const blockType = mimeType === 'application/pdf' ? 'document' : 'image';
        inputBlocks.push({
          type: blockType,
          mime_type: String(mimeType),
          data: String(base64Data),
        });
      }

      if (textContent) {
        const trimmed = String(textContent).slice(0, 120000);
        inputBlocks.push({
          type: 'text',
          text: `Contenido tabular extraído del archivo "${fileName || 'comparativa'}":\n\n${trimmed}`,
        });
      }

      inputBlocks.push({
        type: 'text',
        text: `Extraé el encabezado común (fecha de apertura, cliente, proceso) y ÚNICAMENTE los renglones cotizados por Droguería META del archivo "${
          fileName || 'documento'
        }". Unificá los precios de cada renglón a la misma unidad de medida que cotizó META ("unidad" o "caja") antes de determinar el oferente ganador y PCIO 1. Ignorá los renglones donde META no cotizó. Devolvé JSON estructurado.`,
      });

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_INSTRUCTION,
        input: inputBlocks as never,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EXTRACTION_SCHEMA,
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({
          error: 'La IA no devolvió datos legibles para este archivo.',
        });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        const cleaned = rawJson.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
        parsed = JSON.parse(cleaned);
      }

      res.json(parsed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al analizar el archivo.';
      const status =
        /GEMINI_API_KEY|API_KEY_INVALID|403|PERMISSION_DENIED/i.test(msg)
          ? 500
          : /429|RESOURCE_EXHAUSTED/i.test(msg)
          ? 429
          : 500;
      console.error('[api/ai/extract-comparativa]', err);
      res.status(status).json({ error: msg });
    }
  });

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(__dirname, 'dist', 'index.html')) && process.env.USE_VITE_DEV !== 'true' && process.env.npm_lifecycle_event !== 'dev';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`META Comparativas server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
