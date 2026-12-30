import {
  bigint,
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('Comercial'),
  isAdmin: boolean('is_admin').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sharedBases = pgTable('shared_bases', {
  id: text('id').primaryKey(),
  activeCargaId: text('active_carga_id'),
  version: bigint('version', { mode: 'number' }).notNull().default(1),
  recordCount: integer('record_count').notNull().default(0),
  payloadGzB64: text('payload_gz_b64').notNull(),
  updatedByUid: text('updated_by_uid'),
  updatedByEmail: text('updated_by_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sharedConfigs = pgTable('shared_configs', {
  id: text('id').primaryKey(),
  version: bigint('version', { mode: 'number' }).notNull().default(1),
  payloadJson: text('payload_json').notNull(),
  updatedByUid: text('updated_by_uid'),
  updatedByEmail: text('updated_by_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const loadHistoryLog = pgTable('load_history_log', {
  id: serial('id').primaryKey(),
  cargaId: text('carga_id').notNull(),
  baseId: text('base_id').notNull(),
  action: text('action').notNull(),
  nombreArchivo: text('nombre_archivo'),
  recordCount: integer('record_count').notNull().default(0),
  userEmail: text('user_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
