import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  AuthRequest,
  extractSessionFromRequest,
  requireAuth,
  requireCsrfGuard,
  RoleSessionPayload,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  signSessionToken,
  verifyRolePassword,
} from './src/middleware/auth.ts';
import { getRoleAccountSpec, upsertUser } from './src/db/users.ts';
import {
  getAllSharedSnapshot,
  getAllVersions,
  getRecentHistoryLog,
  getSharedBase,
  getSharedConfig,
  saveSharedBase,
  saveSharedConfig,
  StoredBaseEnvelope,
} from './src/db/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const OPERATIONAL_BASE_IDS = new Set(['compartida', 'listaPrecios', 'resumenSaldos']);
const ADMIN_BASE_IDS = new Set(['osfa', 'osfaV2', 'dadse', 'cotizador', 'marcas']);
const ALL_BASE_IDS = new Set([...OPERATIONAL_BASE_IDS, ...ADMIN_BASE_IDS]);
const ALL_CONFIG_IDS = new Set(['equivalences', 'rentaMinima', 'rentaMinimaRules']);

// Lightweight in-memory failed login rate limit per IP
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 20;
const failedLoginMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = failedLoginMap.get(ip);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < MAX_FAILED_ATTEMPTS;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = failedLoginMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    failedLoginMap.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogin(ip: string): void {
  failedLoginMap.delete(ip);
}

function sendJsonCompressed(req: Request, res: Response, payload: unknown): void {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');
  if (jsonBuf.length > 4096 && acceptEncoding.includes('gzip')) {
    const gz = zlib.gzipSync(jsonBuf, { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(gz.length));
    res.end(gz);
    return;
  }
  res.setHeader('Content-Length', String(jsonBuf.length));
  res.end(jsonBuf);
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
  const app = express();
  app.set('trust proxy', 1);

  const jsonAi = express.json({ limit: '20mb' });
  const jsonStore = express.json({ limit: '60mb' });
  const jsonAuth = express.json({ limit: '10kb' });
  const rawBackup = express.raw({
    type: ['application/gzip', 'application/x-gzip', 'application/octet-stream'],
    limit: '25mb',
  });

  // === Role + Generic Password Auth endpoints (no email required) ===
  app.post('/api/auth/login', requireCsrfGuard, jsonAuth, async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Esperá unos minutos e intentá nuevamente.',
      });
      return;
    }

    const rawRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const spec = getRoleAccountSpec(rawRole);

    if (!spec) {
      res.status(400).json({ error: 'Seleccioná un rol válido.' });
      return;
    }

    if (!verifyRolePassword(rawPassword)) {
      recordFailedLogin(clientIp);
      res.status(401).json({ error: 'Contraseña incorrecta.' });
      return;
    }

    clearFailedLogin(clientIp);

    try {
      await upsertUser(spec.uid, spec.role, spec.isAdmin, spec.role);
    } catch (error) {
      console.error('[api/auth/login] upsertUser failed:', error);
      // Continue issuing verified session even if audit row upsert had a transient error?
      // Fail closed if DB is unavailable:
      res.status(500).json({ error: 'No se pudo iniciar sesión en la base de datos.' });
      return;
    }

    const sessionPayload: RoleSessionPayload = {
      uid: spec.uid,
      role: spec.role,
      isAdmin: spec.isAdmin,
      loginAt: new Date().toISOString(),
      exp: Date.now() + SESSION_TTL_MS,
    };
    const token = signSessionToken(sessionPayload);

    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    );

    res.json({
      session: {
        email: sessionPayload.role,
        role: sessionPayload.role,
        isAdmin: sessionPayload.isAdmin,
        loginAt: sessionPayload.loginAt,
      },
      token,
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const session = extractSessionFromRequest(req);
    if (!session) {
      res.json({ session: null });
      return;
    }
    res.json({
      session: {
        email: session.role,
        role: session.role,
        isAdmin: session.isAdmin,
        loginAt: session.loginAt,
      },
      token: signSessionToken(session),
    });
  });

  app.post('/api/auth/logout', requireCsrfGuard, (_req: Request, res: Response) => {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    );
    res.json({ ok: true });
  });

  // === Shared Cloud SQL Store endpoints ===
  app.get('/api/store/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const snapshot = await getAllSharedSnapshot();
      sendJsonCompressed(req, res, snapshot);
    } catch (error) {
      console.error('[api/store/snapshot]', error);
      res.status(500).json({ error: 'No se pudo leer la base compartida.' });
    }
  });

  app.get('/api/store/versions', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const versions = await getAllVersions();
      res.json(versions);
    } catch (error) {
      console.error('[api/store/versions]', error);
      res.status(500).json({ error: 'No se pudieron consultar las versiones.' });
    }
  });

  app.get('/api/store/history', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const history = await getRecentHistoryLog(100);
      res.json({ history });
    } catch (error) {
      console.error('[api/store/history]', error);
      res.status(500).json({ error: 'No se pudo leer el historial de cargas.' });
    }
  });

  app.get('/api/store/bases/:baseId', requireAuth, async (req: AuthRequest, res: Response) => {
    const baseId = req.params.baseId;
    if (!ALL_BASE_IDS.has(baseId)) {
      res.status(400).json({ error: 'Base no válida.' });
      return;
    }
    try {
      const env = await getSharedBase(baseId);
      if (!env) {
        res.status(404).json({ error: 'Base no publicada aún.' });
        return;
      }
      sendJsonCompressed(req, res, env);
    } catch (error) {
      console.error(`[api/store/bases/${baseId}]`, error);
      res.status(500).json({ error: 'No se pudo leer la base solicitada.' });
    }
  });

  app.put(
    '/api/store/bases/:baseId',
    requireCsrfGuard,
    requireAuth,
    jsonStore,
    async (req: AuthRequest, res: Response) => {
      const baseId = req.params.baseId;
      if (!ALL_BASE_IDS.has(baseId)) {
        res.status(400).json({ error: 'Base no válida.' });
        return;
      }
      if (ADMIN_BASE_IDS.has(baseId) && !req.isAdmin) {
        res.status(403).json({ error: 'Solo el rol Administrador puede modificar esta base.' });
        return;
      }
      const payload = req.body?.data;
      if (payload === undefined || payload === null || typeof payload !== 'object') {
        res.status(400).json({ error: 'Datos de base inválidos.' });
        return;
      }
      const action =
        typeof req.body?.action === 'string' && req.body.action.trim()
          ? req.body.action.trim().slice(0, 40)
          : 'upload';

      try {
        const saved = await saveSharedBase(
          baseId,
          payload,
          req.user?.uid ?? null,
          req.userEmail || 'Usuario',
          action
        );
        res.json({ ok: true, ...saved });
      } catch (error) {
        console.error(`[api/store/bases/${baseId}] PUT`, error);
        res.status(500).json({ error: 'No se pudo guardar la base en el servidor.' });
      }
    }
  );

  app.get('/api/store/config/:configId', requireAuth, async (req: AuthRequest, res: Response) => {
    const configId = req.params.configId;
    if (!ALL_CONFIG_IDS.has(configId)) {
      res.status(400).json({ error: 'Configuración no válida.' });
      return;
    }
    try {
      const env = await getSharedConfig(configId);
      if (!env) {
        res.status(404).json({ error: 'Configuración no publicada aún.' });
        return;
      }
      res.json(env);
    } catch (error) {
      console.error(`[api/store/config/${configId}]`, error);
      res.status(500).json({ error: 'No se pudo leer la configuración.' });
    }
  });

  app.put(
    '/api/store/config/:configId',
    requireCsrfGuard,
    requireAuth,
    jsonStore,
    async (req: AuthRequest, res: Response) => {
      const configId = req.params.configId;
      if (!ALL_CONFIG_IDS.has(configId)) {
        res.status(400).json({ error: 'Configuración no válida.' });
        return;
      }
      if (!req.isAdmin) {
        res.status(403).json({
          error: 'Solo el rol Administrador puede modificar la configuración global.',
        });
        return;
      }
      const payload = req.body?.data;
      if (payload === undefined) {
        res.status(400).json({ error: 'Valor de configuración inválido.' });
        return;
      }
      try {
        const saved = await saveSharedConfig(
          configId,
          payload,
          req.user?.uid ?? null,
          req.userEmail || 'Administrador'
        );
        res.json({ ok: true, ...saved });
      } catch (error) {
        console.error(`[api/store/config/${configId}] PUT`, error);
        res.status(500).json({ error: 'No se pudo guardar la configuración.' });
      }
    }
  );

  // Admin-only compressed full backup download (.json.gz) from Cloud SQL
  app.get('/api/store/backup', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!req.isAdmin) {
      res.status(403).json({
        error: 'Solo el rol Administrador puede descargar respaldos completos.',
      });
      return;
    }
    try {
      const bases: Record<string, StoredBaseEnvelope> = {};
      for (const id of ALL_BASE_IDS) {
        const env = await getSharedBase(id);
        if (env) bases[id] = env;
      }
      const configs: Record<string, StoredBaseEnvelope> = {};
      for (const id of ALL_CONFIG_IDS) {
        const env = await getSharedConfig(id);
        if (env) configs[id] = env;
      }

      const exportedAt = new Date().toISOString();
      const archive = {
        format: 'meta-comparativas-backup-v1',
        exportedAt,
        exportedBy: req.userEmail,
        bases,
        configs,
      };
      const gz = zlib.gzipSync(Buffer.from(JSON.stringify(archive), 'utf8'), { level: 6 });
      const dateStamp = exportedAt.slice(0, 10);
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="meta-respaldo-bases-${dateStamp}.json.gz"`
      );
      res.setHeader('Content-Length', String(gz.length));
      res.end(gz);
    } catch (err) {
      console.error('[api/store/backup]', err);
      res.status(500).json({ error: 'No se pudo generar el respaldo.' });
    }
  });

  // Admin-only full backup restore (.json.gz or .json) into Cloud SQL (auth BEFORE body parsers)
  app.post(
    '/api/store/restore',
    requireCsrfGuard,
    requireAuth,
    rawBackup,
    jsonStore,
    async (req: AuthRequest, res: Response) => {
      if (!req.isAdmin) {
        res.status(403).json({ error: 'Solo el rol Administrador puede restaurar respaldos.' });
        return;
      }

      let parsed: {
        format?: string;
        bases?: Record<string, Partial<StoredBaseEnvelope>>;
        configs?: Record<string, Partial<StoredBaseEnvelope>>;
      };

      try {
        if (Buffer.isBuffer(req.body)) {
          const isGzip = req.body.length >= 2 && req.body[0] === 0x1f && req.body[1] === 0x8b;
          const rawBuf = isGzip
            ? zlib.gunzipSync(req.body, { maxOutputLength: 100 * 1024 * 1024 })
            : req.body;
          parsed = JSON.parse(rawBuf.toString('utf8'));
        } else {
          parsed = req.body;
        }
      } catch {
        res.status(400).json({ error: 'El archivo de respaldo está dañado o no es válido.' });
        return;
      }

      if (!parsed || typeof parsed !== 'object' || (!parsed.bases && !parsed.configs)) {
        res.status(400).json({ error: 'Formato de respaldo no reconocido.' });
        return;
      }

      const restoredBases: string[] = [];
      const restoredConfigs: string[] = [];
      const uid = req.user?.uid ?? null;
      const email = req.userEmail || 'Administrador';

      try {
        if (parsed.bases && typeof parsed.bases === 'object') {
          for (const [id, rawEnv] of Object.entries(parsed.bases)) {
            if (!ALL_BASE_IDS.has(id) || !rawEnv || rawEnv.data === undefined) continue;
            await saveSharedBase(id, rawEnv.data, uid, email, 'restore');
            restoredBases.push(id);
          }
        }
        if (parsed.configs && typeof parsed.configs === 'object') {
          for (const [id, rawEnv] of Object.entries(parsed.configs)) {
            if (!ALL_CONFIG_IDS.has(id) || !rawEnv || rawEnv.data === undefined) continue;
            await saveSharedConfig(id, rawEnv.data, uid, email);
            restoredConfigs.push(id);
          }
        }
        res.json({ ok: true, restoredBases, restoredConfigs });
      } catch (err) {
        console.error('[api/store/restore]', err);
        res.status(500).json({ error: 'Error restaurando el respaldo en el servidor.' });
      }
    }
  );

  // === AI Comparative Extraction endpoint ===
  app.post(
    '/api/ai/extract-comparativa',
    requireCsrfGuard,
    requireAuth,
    jsonAi,
    async (req: AuthRequest, res: Response) => {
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
    }
  );

  const isProd =
    process.env.NODE_ENV === 'production' ||
    (fs.existsSync(path.join(__dirname, 'dist', 'index.html')) &&
      process.env.USE_VITE_DEV !== 'true' &&
      process.env.npm_lifecycle_event !== 'dev');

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
