/**
 * ============================================================================
 * Herramienta de Gobernanza y Auditoría de Baseline DB (Node.js / TypeScript)
 * Estándar: EST-DBA-AUDIT-BASELINE-PG-001 / BE-DB-05
 * ============================================================================
 * 
 * Uso:
 *   ts-node -r tsconfig-paths/register scripts/db-baseline.ts --dry-run
 *   ts-node -r tsconfig-paths/register scripts/db-baseline.ts --dry-run --format markdown --output audit-report.md
 *   ts-node -r tsconfig-paths/register scripts/db-baseline.ts --apply --target-version v1.0.0
 *   ts-node -r tsconfig-paths/register scripts/db-baseline.ts --apply --target-version v1.0.0 --reconcile-typeorm
 */

import { DataSource, QueryRunner } from 'typeorm';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import dataSource from '../src/database/data-source';

// ============================================================================
// TIPOS E INTERFACES FORMALES
// ============================================================================

export type AuditStatus = 'ACCEPTED' | 'PROVISIONAL' | 'REJECTED';

export type AnomalyType = 'VALID_EXTENSION' | 'HISTORICAL_DEBT' | 'BLOCKING_INCOMPATIBILITY';

export interface AnomalyItem {
  type: AnomalyType;
  entity: string;
  description: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

export interface InvariantResult {
  invariantId: string;
  name: string;
  passed: boolean;
  details: string;
  error?: string;
}

export interface TypeOrmMigrationRecord {
  id: number;
  timestamp: number | string;
  name: string;
}

export interface SchemaVersionRecord {
  id?: number;
  version: string;
  status: string;
  checksum: string;
  executed_by: string;
  applied_at: string | Date;
  is_current: boolean;
  diagnostics: Record<string, any>;
  applied_by?: string;
  execution_mode?: string;
  audit_summary?: Record<string, any>;
}

export interface AuditReport {
  timestamp: string;
  candidateVersion: string;
  status: AuditStatus;
  canonicalChecksum: string;
  databaseName: string;
  totalTablesFound: number;
  coreTablesChecked: string[];
  missingCoreTables: string[];
  invariants: InvariantResult[];
  anomalies: AnomalyItem[];
  typeOrmMigrationsExecuted: TypeOrmMigrationRecord[];
  typeOrmMigrationsPending: string[];
  schemaVersionHistory: SchemaVersionRecord[];
  currentActiveVersion?: SchemaVersionRecord;
  antiAssumptionValidationPassed: boolean;
  recommendation: string;
}

export interface CliOptions {
  dryRun: boolean;
  apply: boolean;
  targetVersion: string;
  format: 'console' | 'json' | 'markdown';
  output?: string;
  reconcileTypeorm: boolean;
}

// ============================================================================
// CATÁLOGO CANÓNICO BASELINE v1.0.0
// ============================================================================

const CANONICAL_CORE_TABLES = [
  'departments',
  'districts',
  'users',
  'customers',
  'guest_customers',
  'products',
  'inventories',
  'inventory_details',
  'orders',
  'order_items',
  'order_deliveries',
  'payments',
  'suppliers',
  'supplier_purchases',
];

const EQUIVALENT_MIGRATIONS_MAP: Record<string, string> = {
  'InitialSchema1790873923138': '1790873923138-InitialSchema',
  'AlignSchemaAndRelations1790900000000': '1790900000000-AlignSchemaAndRelations',
};

// ============================================================================
// MOTOR DE AUDITORÍA FÍSICA
// ============================================================================

export class DatabaseBaselineEngine {
  private qr: QueryRunner;

  constructor(private ds: DataSource) {
    this.qr = this.ds.createQueryRunner();
  }

  public async connect(): Promise<void> {
    if (!this.ds.isInitialized) {
      await this.ds.initialize();
    }
  }

  public async disconnect(): Promise<void> {
    if (!this.qr.isReleased) {
      await this.qr.release();
    }
    if (this.ds.isInitialized) {
      await this.ds.destroy();
    }
  }

  /**
   * 1. Inspección no destructiva de tablas de control existentes
   */
  public async inspectControlTables(): Promise<{
    typeOrmMigrations: TypeOrmMigrationRecord[];
    typeOrmMigrationsPending: string[];
    schemaVersions: SchemaVersionRecord[];
  }> {
    const typeOrmMigrations: TypeOrmMigrationRecord[] = [];
    const typeOrmMigrationsPending: string[] = [];
    const schemaVersions: SchemaVersionRecord[] = [];

    // Inspección de tabla "migrations" (TypeORM)
    const migrationsTableExists = await this.tableExists('migrations');
    if (migrationsTableExists) {
      const rows = await this.qr.query(
        `SELECT id, "timestamp", name FROM "migrations" ORDER BY id ASC;`
      );
      typeOrmMigrations.push(
        ...rows.map((r: any) => ({
          id: Number(r.id),
          timestamp: r.timestamp,
          name: String(r.name),
        }))
      );
    }

    // Inspección de migraciones pendientes de TypeORM en código
    if (this.ds.migrations && this.ds.migrations.length > 0) {
      const executedNames = new Set(typeOrmMigrations.map((m) => m.name));
      for (const m of this.ds.migrations) {
        const migrationName = (m as any).name || (m as any).constructor?.name || '';
        if (migrationName && !executedNames.has(migrationName)) {
          typeOrmMigrationsPending.push(migrationName);
        }
      }
    }

    // Inspección de tabla "schema_version"
    const schemaVersionTableExists = await this.tableExists('schema_version');
    if (schemaVersionTableExists) {
      const rows = await this.qr.query(
        `SELECT id, version, status, COALESCE(checksum, '') as checksum, 
                COALESCE(executed_by, 'system') as executed_by, 
                applied_at, COALESCE(is_current, false) as is_current, 
                COALESCE(diagnostics, '{}'::jsonb) as diagnostics 
         FROM "schema_version" 
         ORDER BY applied_at DESC, id DESC;`
      );
      schemaVersions.push(
        ...rows.map((r: any) => ({
          id: Number(r.id),
          version: r.version ? String(r.version) : 'N/A',
          status: String(r.status),
          checksum: String(r.checksum),
          executed_by: String(r.executed_by),
          applied_at: r.applied_at,
          is_current: Boolean(r.is_current),
          diagnostics: r.diagnostics || {},
          applied_by: String(r.executed_by),
          execution_mode: 'GOVERNANCE',
          audit_summary: r.diagnostics || {},
        }))
      );
    }

    return { typeOrmMigrations, typeOrmMigrationsPending, schemaVersions };
  }

  /**
   * 2. Ejecutar auditoría física completa
   */
  public async runAudit(candidateVersion: string): Promise<AuditReport> {
    const dbName = (this.ds.options as any).database || 'postgres';
    const anomalies: AnomalyItem[] = [];
    const invariants: InvariantResult[] = [];

    // A. Inspeccionar tablas de control (solo lectura)
    const { typeOrmMigrations, typeOrmMigrationsPending, schemaVersions } = await this.inspectControlTables();
    const currentActiveVersion = schemaVersions.find((sv) => sv.is_current);

    if (typeOrmMigrationsPending.length > 0) {
      anomalies.push({
        type: 'BLOCKING_INCOMPATIBILITY',
        entity: 'typeorm:pending_migrations',
        description: `Se detectaron ${typeOrmMigrationsPending.length} migración(es) de TypeORM pendientes: [${typeOrmMigrationsPending.join(', ')}]. No se puede certificar como UP_TO_DATE sin antes aplicarlas.`,
        severity: 'CRITICAL',
      });
    }

    // B. Obtener todas las tablas del esquema público
    const physicalTablesRows = await this.qr.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC;
    `);
    const physicalTables: string[] = physicalTablesRows.map((r: any) => r.table_name);

    // C. Validar tablas Core
    const missingCoreTables: string[] = [];
    for (const coreTable of CANONICAL_CORE_TABLES) {
      if (!physicalTables.includes(coreTable)) {
        missingCoreTables.push(coreTable);
        anomalies.push({
          type: 'BLOCKING_INCOMPATIBILITY',
          entity: `table:${coreTable}`,
          description: `Tabla canónica obligatoria '${coreTable}' ausente en esquema físico.`,
          severity: 'CRITICAL',
        });
      }
    }

    // D. Clasificación de tablas no canónicas
    for (const table of physicalTables) {
      if (
        !CANONICAL_CORE_TABLES.includes(table) &&
        !['migrations', 'schema_version', 'typeorm_metadata'].includes(table)
      ) {
        if (/^(bak_|old_|tmp_|temp_|legacy_)/i.test(table)) {
          anomalies.push({
            type: 'HISTORICAL_DEBT',
            entity: `table:${table}`,
            description: `Tabla de respaldo o residuo histórico encontrada: '${table}'.`,
            severity: 'WARNING',
          });
        } else {
          anomalies.push({
            type: 'VALID_EXTENSION',
            entity: `table:${table}`,
            description: `Tabla no core detectada como extensión no registrada: '${table}'.`,
            severity: 'INFO',
          });
        }
      }
    }

    // E. Invariante Crítica: Department -> District (INV-GEO-001)
    const geoInvariant = await this.validateDepartmentDistrictInvariant(physicalTables);
    invariants.push(geoInvariant);
    if (!geoInvariant.passed) {
      anomalies.push({
        type: 'BLOCKING_INCOMPATIBILITY',
        entity: 'relation:districts->departments',
        description: geoInvariant.error || 'Violación de invariante Department -> District.',
        severity: 'CRITICAL',
      });
    }

    // F. Validaciones de Claves Primarias y Tipos
    await this.validatePrimaryKeys(physicalTables, anomalies);

    // G. Invariantes de Integridad Referencial de Compras y Pedidos
    await this.validateCoreRelationships(physicalTables, anomalies, invariants);

    // H. Cálculo del Checksum / Huella Canónica del Esquema Físico
    const canonicalChecksum = await this.computeCanonicalChecksum(physicalTables);

    // H.2 Verificación de coherencia con schema_version existente
    let alreadySynced = false;
    if (currentActiveVersion && currentActiveVersion.version && currentActiveVersion.version !== 'N/A') {
      const normalizedActive = currentActiveVersion.version.replace(/^v/, '');
      const normalizedCandidate = candidateVersion.replace(/^v/, '');
      if (normalizedActive === normalizedCandidate && currentActiveVersion.checksum === canonicalChecksum) {
        alreadySynced = true;
        invariants.push({
          invariantId: 'INV-REG-001',
          name: 'Schema Version Registry Coherence',
          passed: true,
          details: `Versión activa coincidente detectada en schema_version para '${candidateVersion}' con checksum '${canonicalChecksum.substring(0, 16)}...'. Esquema sincronizado e idempotente.`,
        });
      } else if (normalizedActive === normalizedCandidate && currentActiveVersion.checksum !== canonicalChecksum) {
        anomalies.push({
          type: 'BLOCKING_INCOMPATIBILITY',
          entity: 'schema_version:drift',
          description: `Deriva de esquema (drift): Versión activa '${candidateVersion}' registrada previamente pero el hash físico actual difiere del registrado ('${currentActiveVersion.checksum.substring(0, 16)}...' vs '${canonicalChecksum.substring(0, 16)}...').`,
          severity: 'CRITICAL',
        });
      }
    }

    // I. Regla de Anti-Asunción:
    // Nunca certificar una BD como v1.0.0 solo por tener tablas.
    const antiAssumptionPassed =
      physicalTables.length > 0 &&
      missingCoreTables.length === 0 &&
      geoInvariant.passed &&
      !anomalies.some((a) => a.type === 'BLOCKING_INCOMPATIBILITY');

    // J. Determinar Estado de Baseline
    let status: AuditStatus = 'REJECTED';
    let recommendation = '';

    if (antiAssumptionPassed) {
      const hasHistoricalDebt = anomalies.some((a) => a.type === 'HISTORICAL_DEBT');
      if (alreadySynced) {
        status = 'ACCEPTED';
        recommendation = `La base de datos se encuentra sincronizada y coherente con '${candidateVersion}'. No requiere escrituras redundantes (Idempotente).`;
      } else if (hasHistoricalDebt) {
        status = 'PROVISIONAL';
        recommendation = `La base de datos califica como '${candidateVersion}-PROVISIONAL'. Requiere remediación de deuda histórica.`;
      } else {
        status = 'ACCEPTED';
        recommendation = `La base de datos califica plenamente como '${candidateVersion}' y es apta para baseline/versión formal.`;
      }
    } else {
      status = 'REJECTED';
      recommendation = `Rechazo de baseline/certificación. Se detectaron anomalías bloqueantes que impiden certificar '${candidateVersion}'.`;
    }

    return {
      timestamp: new Date().toISOString(),
      candidateVersion,
      status,
      canonicalChecksum,
      databaseName: dbName,
      totalTablesFound: physicalTables.length,
      coreTablesChecked: CANONICAL_CORE_TABLES,
      missingCoreTables,
      invariants,
      anomalies,
      typeOrmMigrationsExecuted: typeOrmMigrations,
      typeOrmMigrationsPending,
      schemaVersionHistory: schemaVersions,
      currentActiveVersion,
      antiAssumptionValidationPassed: antiAssumptionPassed,
      recommendation,
    };
  }

  /**
   * 3. Registro formal de Baseline en schema_version
   */
  public async applyBaseline(
    report: AuditReport,
    reconcileTypeorm: boolean
  ): Promise<{ schemaVersionId: number; reconciledMigrations: number; isRedundant?: boolean }> {
    if (report.status === 'REJECTED') {
      throw new Error(
        `Imposible registrar baseline: El esquema fue clasificado como REJECTED. Corrija las inconsistencias críticas.`
      );
    }

    const currentActive = report.currentActiveVersion;
    const normalizedCandidate = report.candidateVersion.replace(/^v/, '');

    // Idempotencia: Si ya está activa la misma versión con el mismo checksum y en estado válido, evitar mutación redundante
    if (
      currentActive &&
      currentActive.version.replace(/^v/, '') === normalizedCandidate &&
      currentActive.checksum === report.canonicalChecksum &&
      (currentActive.status === 'UP_TO_DATE' || currentActive.status === 'BASELINED' || currentActive.status === 'ACCEPTED')
    ) {
      return { schemaVersionId: Number(currentActive.id), reconciledMigrations: 0, isRedundant: true };
    }

    // Transacción Atómica de Transición
    await this.qr.startTransaction();
    try {
      // 1. Desmarcar cualquier versión activa previa respetando el índice único parcial
      await this.qr.query(`
        UPDATE "schema_version" 
        SET "is_current" = FALSE, 
            "status" = CASE WHEN "status" IN ('ACCEPTED', 'UP_TO_DATE', 'BASELINED') THEN 'SUPERSEDED' ELSE "status" END 
        WHERE "is_current" = TRUE;
      `);

      // 2. Determinar status formal
      const targetStatus = (normalizedCandidate === '1.0.0' && (!currentActive || currentActive.status === 'UNVERSIONED'))
        ? 'BASELINED'
        : (report.typeOrmMigrationsPending.length === 0 ? 'UP_TO_DATE' : 'ACCEPTED');

      const executedBy = `${process.env.USER || process.env.USERNAME || 'system'}@${os.hostname()}`;

      const insertResult = await this.qr.query(
        `
        INSERT INTO "schema_version" 
          ("version", "status", "checksum", "executed_by", "applied_at", "is_current", "diagnostics")
        VALUES 
          ($1, $2, $3, $4, CURRENT_TIMESTAMP, TRUE, $5)
        RETURNING id;
        `,
        [
          normalizedCandidate,
          targetStatus,
          report.canonicalChecksum,
          executedBy,
          JSON.stringify({
            missingCoreTables: report.missingCoreTables,
            invariants: report.invariants,
            anomaliesCount: report.anomalies.length,
            typeOrmMigrationsCount: report.typeOrmMigrationsExecuted.length,
            typeOrmPendingMigrationsCount: report.typeOrmMigrationsPending.length,
            timestamp: report.timestamp,
            previousVersion: currentActive ? currentActive.version : null,
          }),
        ]
      );

      const schemaVersionId = insertResult[0]?.id || 0;
      let reconciledCount = 0;

      // Reconciliación controlada de TypeORM según estrategia BE-DB-05
      if (reconcileTypeorm) {
        reconciledCount = await this.reconcileTypeOrmMigrations(report);
      }

      await this.qr.commitTransaction();
      return { schemaVersionId: Number(schemaVersionId), reconciledMigrations: reconciledCount };
    } catch (err: any) {
      await this.qr.rollbackTransaction();
      // Registrar estado ERROR en caso de fallo, conservando versión previa intacta
      try {
        await this.qr.query(
          `
          INSERT INTO "schema_version"
            ("version", "status", "checksum", "executed_by", "applied_at", "is_current", "diagnostics")
          VALUES
            ($1, 'ERROR', $2, $3, CURRENT_TIMESTAMP, FALSE, $4);
          `,
          [
            normalizedCandidate,
            report.canonicalChecksum,
            `${process.env.USER || process.env.USERNAME || 'system'}@${os.hostname()}`,
            JSON.stringify({
              error_type: 'BASELINE_APPLICATION_FAILURE',
              error_message: err.message,
              stack_trace: err.stack,
              previous_stable_version: currentActive ? currentActive.version : null,
              timestamp: new Date().toISOString(),
            }),
          ]
        );
      } catch {
        // Silencio en logging de falla
      }
      throw err;
    }
  }

  // ==========================================================================
  // MÉTODOS DE VALIDACIÓN ESPECÍFICOS E INVARIANTES
  // ==========================================================================

  private async tableExists(tableName: string): Promise<boolean> {
    const res = await this.qr.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1;`,
      [tableName]
    );
    return res.length > 0;
  }

  /**
   * Invariante Crítica INV-GEO-001 (Department -> District)
   */
  private async validateDepartmentDistrictInvariant(
    physicalTables: string[]
  ): Promise<InvariantResult> {
    const invariantId = 'INV-GEO-001';
    const name = 'Department -> District Referential Integrity';

    if (!physicalTables.includes('departments') || !physicalTables.includes('districts')) {
      return {
        invariantId,
        name,
        passed: false,
        details: 'No coexisten ambas tablas departments y districts.',
        error: 'Tablas geográficas core incompletas.',
      };
    }

    // Validar constraint de FK
    const fkQuery = `
      SELECT 
        con.conname,
        con.convalidated,
        con.confdeltype,
        format_type(src_col.atttypid, src_col.atttypmod) AS src_type,
        format_type(dst_col.atttypid, dst_col.atttypmod) AS dst_type
      FROM pg_constraint con
      JOIN pg_class src_tbl ON src_tbl.oid = con.conrelid
      JOIN pg_class dst_tbl ON dst_tbl.oid = con.confrelid
      JOIN pg_namespace nsp ON nsp.oid = src_tbl.relnamespace
      JOIN pg_attribute src_col ON src_col.attrelid = con.conrelid AND src_col.attnum = ANY(con.conkey)
      JOIN pg_attribute dst_col ON dst_col.attrelid = con.confrelid AND dst_col.attnum = ANY(con.confkey)
      WHERE nsp.nspname = 'public'
        AND src_tbl.relname = 'districts'
        AND dst_tbl.relname = 'departments'
        AND src_col.attname = 'department_id'
        AND dst_col.attname = 'id'
        AND con.contype = 'f';
    `;

    const fks = await this.qr.query(fkQuery);
    if (fks.length === 0) {
      return {
        invariantId,
        name,
        passed: false,
        details: 'No existe constraint FOREIGN KEY entre districts.department_id y departments.id.',
        error: 'FK faltante en districts(department_id) -> departments(id).',
      };
    }

    const fk = fks[0];
    if (!fk.convalidated) {
      return {
        invariantId,
        name,
        passed: false,
        details: `FK '${fk.conname}' existe pero está marcada como NOT VALID en catálogo.`,
        error: 'Constraint FK deshabilitado o no validado.',
      };
    }

    if (fk.src_type !== fk.dst_type) {
      return {
        invariantId,
        name,
        passed: false,
        details: `Mismatch de tipos: districts.department_id (${fk.src_type}) vs departments.id (${fk.dst_type}).`,
        error: 'Disparidad de tipos físicos en identificador de relación.',
      };
    }

    // Verificar ausencia de registros huérfanos
    const orphanRows = await this.qr.query(`
      SELECT COUNT(*)::int AS count 
      FROM public.districts d
      LEFT JOIN public.departments dep ON d.department_id = dep.id
      WHERE dep.id IS NULL AND d.department_id IS NOT NULL;
    `);
    const orphanCount = orphanRows[0]?.count || 0;

    if (orphanCount > 0) {
      return {
        invariantId,
        name,
        passed: false,
        details: `Se encontraron ${orphanCount} distritos huérfanos con department_id inexistente.`,
        error: 'Corrupción referencial: registros huérfanos presentes.',
      };
    }

    const actionText = fk.confdeltype === 'c' ? 'CASCADE' : fk.confdeltype === 'r' ? 'RESTRICT' : 'NO ACTION';

    return {
      invariantId,
      name,
      passed: true,
      details: `FK '${fk.conname}' verificada y válida. Tipos: [${fk.src_type}]. ON DELETE ${actionText}. Huérfanos: 0.`,
    };
  }

  private async validatePrimaryKeys(
    physicalTables: string[],
    anomalies: AnomalyItem[]
  ): Promise<void> {
    for (const table of CANONICAL_CORE_TABLES) {
      if (!physicalTables.includes(table)) continue;

      const pkRows = await this.qr.query(`
        SELECT kcu.column_name, c.data_type, c.udt_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu 
          ON tc.constraint_name = kcu.constraint_name 
         AND tc.table_schema = kcu.table_schema
        JOIN information_schema.columns c
          ON c.table_schema = kcu.table_schema 
         AND c.table_name = kcu.table_name 
         AND c.column_name = kcu.column_name
        WHERE tc.table_schema = 'public' 
          AND tc.table_name = $1 
          AND tc.constraint_type = 'PRIMARY KEY';
      `, [table]);

      if (pkRows.length === 0) {
        anomalies.push({
          type: 'BLOCKING_INCOMPATIBILITY',
          entity: `table:${table}`,
          description: `Tabla core '${table}' carece de PRIMARY KEY física.`,
          severity: 'CRITICAL',
        });
      } else {
        // En este dominio, los IDs principales de tablas core como supplier_purchases deben ser UUID
        const pk = pkRows[0];
        if (['supplier_purchases', 'orders', 'products', 'users'].includes(table)) {
          if (pk.udt_name !== 'uuid') {
            anomalies.push({
              type: 'BLOCKING_INCOMPATIBILITY',
              entity: `table:${table}.pk`,
              description: `PK de '${table}' es de tipo '${pk.udt_name}', pero la arquitectura canónica exige 'uuid'.`,
              severity: 'CRITICAL',
            });
          }
        }
      }
    }
  }

  private async validateCoreRelationships(
    physicalTables: string[],
    anomalies: AnomalyItem[],
    invariants: InvariantResult[]
  ): Promise<void> {
    // Validar supplier_purchases -> suppliers
    if (physicalTables.includes('supplier_purchases') && physicalTables.includes('suppliers')) {
      const fkSupplier = await this.qr.query(`
        SELECT con.conname, con.convalidated
        FROM pg_constraint con
        JOIN pg_class src ON src.oid = con.conrelid
        JOIN pg_class dst ON dst.oid = con.confrelid
        WHERE src.relname = 'supplier_purchases' 
          AND dst.relname = 'suppliers' 
          AND con.contype = 'f';
      `);

      if (fkSupplier.length === 0) {
        anomalies.push({
          type: 'BLOCKING_INCOMPATIBILITY',
          entity: 'relation:supplier_purchases->suppliers',
          description: 'Falta FK supplier_purchases(supplier_id) -> suppliers(id).',
          severity: 'CRITICAL',
        });
      } else {
        invariants.push({
          invariantId: 'INV-PURCHASE-001',
          name: 'Supplier Purchase -> Supplier Referential Link',
          passed: true,
          details: `FK activa '${fkSupplier[0].conname}' validada.`,
        });
      }
    }
  }

  /**
   * Cálculo determinista del Hash SHA-256 del esquema
   * Excluye tablas de control/metadatos (schema_version, migrations, typeorm_metadata)
   * para garantizar idempotencia tras el registro del baseline.
   */
  private async computeCanonicalChecksum(physicalTables: string[]): Promise<string> {
    const domainTables = physicalTables.filter(
      (t) => !['schema_version', 'migrations', 'typeorm_metadata'].includes(t)
    );

    const columns = await this.qr.query(`
      SELECT table_name, column_name, data_type, udt_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name NOT IN ('schema_version', 'migrations', 'typeorm_metadata')
      ORDER BY table_name ASC, ordinal_position ASC;
    `);

    const constraints = await this.qr.query(`
      SELECT conname, contype, conrelid::regclass::text as src_table
      FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace
        AND conrelid::regclass::text NOT IN ('schema_version', 'migrations', 'typeorm_metadata', 'public.schema_version', 'public.migrations', 'public.typeorm_metadata')
      ORDER BY conname ASC;
    `);

    const hashPayload = {
      tables: domainTables.sort(),
      columns: columns.map((c: any) => `${c.table_name}.${c.column_name}:${c.udt_name}:${c.is_nullable}`),
      constraints: constraints.map((c: any) => `${c.src_table}.${c.conname}:${c.contype}`),
    };

    return crypto.createHash('sha256').update(JSON.stringify(hashPayload)).digest('hex');
  }

  /**
   * Reconciliación formal de migraciones TypeORM (Estrategia BE-DB-05)
   * Solo registra migraciones con equivalencia canónica comprobada
   */
  private async reconcileTypeOrmMigrations(report: AuditReport): Promise<number> {
    await this.qr.query(`
      CREATE TABLE IF NOT EXISTS "migrations" (
        "id" SERIAL PRIMARY KEY,
        "timestamp" BIGINT NOT NULL,
        "name" VARCHAR NOT NULL
      );
    `);

    const existingRows = await this.qr.query(`SELECT "name" FROM "migrations";`);
    const registeredNames = new Set(existingRows.map((r: any) => r.name));
    let reconciledCount = 0;

    for (const [className, filePrefix] of Object.entries(EQUIVALENT_MIGRATIONS_MAP)) {
      if (!registeredNames.has(className)) {
        const timestampMatch = filePrefix.match(/^(\d+)/);
        const timestampVal = timestampMatch ? timestampMatch[1] : Date.now().toString();

        await this.qr.query(
          `INSERT INTO "migrations" ("timestamp", "name") VALUES ($1, $2);`,
          [timestampVal, className]
        );
        reconciledCount++;
      }
    }

    return reconciledCount;
  }
}

// ============================================================================
// FORMATTEADORES DE SALIDA Y REPORTE
// ============================================================================

export class BaselineReporter {
  public static printConsole(report: AuditReport, options: CliOptions): void {
    const statusColor =
      report.status === 'ACCEPTED'
        ? '\x1b[32m' // Green
        : report.status === 'PROVISIONAL'
        ? '\x1b[33m' // Yellow
        : '\x1b[31m'; // Red
    const reset = '\x1b[0m';
    const bold = '\x1b[1m';

    console.log('\n' + '='.repeat(78));
    console.log(`${bold}🏛️  INFORME DE AUDITORÍA Y LÍNEA BASE DE ESQUEMA POSTGRESQL${reset}`);
    console.log('='.repeat(78));
    console.log(`Base de Datos Auditada : ${bold}${report.databaseName}${reset}`);
    console.log(`Versión Candidata      : ${bold}${report.candidateVersion}${reset}`);
    console.log(`Modo de Ejecución      : ${options.dryRun ? 'DRY-RUN (Sin escrituras)' : 'APPLY (Persistente)'}`);
    console.log(`Huella Criptográfica   : ${report.canonicalChecksum}`);
    console.log(`Estado Resultante      : ${statusColor}${bold}[ ${report.status} ]${reset}`);
    console.log(`Anti-Asunción Superada : ${report.antiAssumptionValidationPassed ? 'SÍ (Validación exhaustiva)' : 'NO'}`);
    console.log('-'.repeat(78));

    console.log(`\n${bold}📋 TABLAS DE CONTROL EXISTENTES:${reset}`);
    console.log(`  - Migraciones TypeORM registradas : ${report.typeOrmMigrationsExecuted.length}`);
    for (const m of report.typeOrmMigrationsExecuted) {
      console.log(`      * [ID ${m.id}] ${m.name} (${m.timestamp})`);
    }
    console.log(`  - Migraciones TypeORM pendientes  : ${report.typeOrmMigrationsPending.length}`);
    for (const p of report.typeOrmMigrationsPending) {
      console.log(`      * \x1b[33m[PENDIENTE]\x1b[0m ${p}`);
    }
    console.log(`  - Entradas en 'schema_version'   : ${report.schemaVersionHistory.length}`);
    for (const sv of report.schemaVersionHistory) {
      const activeBadge = sv.is_current ? ' \x1b[32m[VIGENTE]\x1b[0m' : '';
      console.log(`      * [${sv.version}] Status: ${sv.status}${activeBadge} | Aplicado: ${sv.applied_at}`);
    }

    console.log(`\n${bold}🛡️  INVARIANTES ESTRUCTURALES:${reset}`);
    for (const inv of report.invariants) {
      const invIcon = inv.passed ? '✅' : '❌';
      console.log(`  ${invIcon} [${inv.invariantId}] ${inv.name}: ${inv.details}`);
      if (inv.error) {
        console.log(`     \x1b[31mError: ${inv.error}\x1b[0m`);
      }
    }

    console.log(`\n${bold}⚠️  ANOMALÍAS Y TAXONOMÍA DE OBJETOS (${report.anomalies.length}):${reset}`);
    if (report.anomalies.length === 0) {
      console.log('  ✨ Cero anomalías detectadas. Esquema perfectamente alineado con canónico.');
    } else {
      for (const a of report.anomalies) {
        const badge =
          a.severity === 'CRITICAL'
            ? '\x1b[31m[BLOQUEANTE]\x1b[0m'
            : a.severity === 'WARNING'
            ? '\x1b[33m[DEUDA]\x1b[0m'
            : '\x1b[36m[EXTENSIÓN]\x1b[0m';
        console.log(`  ${badge} (${a.type}) en ${a.entity}: ${a.description}`);
      }
    }

    console.log('\n' + '-'.repeat(78));
    console.log(`${bold}💡 DICTAMEN ARQUITECTURAL:${reset}`);
    console.log(`  ${report.recommendation}`);
    console.log('='.repeat(78) + '\n');
  }

  public static toMarkdown(report: AuditReport): string {
    return `# Reporte Formal de Auditoría y Baseline de Base de Datos

- **Fecha de Auditoría:** \`${report.timestamp}\`
- **Base de Datos:** \`${report.databaseName}\`
- **Versión Candidata:** \`${report.candidateVersion}\`
- **Veredicto Final:** **\`${report.status}\`**
- **Huella Criptográfica SHA-256:** \`${report.canonicalChecksum}\`
- **Regla de Anti-Asunción:** ${report.antiAssumptionValidationPassed ? '✅ Cumplida (Validado catálogo completo)' : '❌ Fallida'}

---

## 1. Verificación de Invariantes Críticas

| ID Invariante | Nombre de Regla | Estado | Detalle Técnico |
| :--- | :--- | :---: | :--- |
${report.invariants.map((i) => `| \`${i.invariantId}\` | ${i.name} | ${i.passed ? '✅ PASS' : '❌ FAIL'} | ${i.details} |`).join('\n')}

---

## 2. Clasificación Taxonómica de Anomalías

${
  report.anomalies.length === 0
    ? '*No se registraron anomalías en el esquema auditado.*'
    : `| Severidad | Tipo | Entidad | Descripción |
| :--- | :--- | :--- | :--- |
${report.anomalies
  .map(
    (a) =>
      `| **${a.severity}** | \`${a.type}\` | \`${a.entity}\` | ${a.description} |`
  )
  .join('\n')}`
}

---

## 3. Estado de Tablas de Control

### Migraciones TypeORM Existentes (\`migrations\`)
${
  report.typeOrmMigrationsExecuted.length === 0
    ? '*Sin registros de migraciones previas en la tabla migrations.*'
    : report.typeOrmMigrationsExecuted
        .map((m) => `- **ID ${m.id}:** \`${m.name}\` (Timestamp: \`${m.timestamp}\`)`)
        .join('\n')
}

### Historial de Versión Lógica (\`schema_version\`)
${
  report.schemaVersionHistory.length === 0
    ? '*Sin versiones lógicas registradas previamente.*'
    : report.schemaVersionHistory
        .map(
          (s) =>
            `- **Versión:** \`${s.version}\` | **Estado:** \`${s.status}\` | **Fecha:** \`${s.applied_at}\` | **Hash:** \`${s.checksum.substring(0, 16)}...\``
        )
        .join('\n')
}

---

## 4. Dictamen Final y Recomendaciones

> ${report.recommendation}
`;
  }
}

// ============================================================================
// PARSER CLI Y PUNTO DE ENTRADA PRINCIPAL
// ============================================================================

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  const options: CliOptions = {
    dryRun: false,
    apply: false,
    targetVersion: 'v1.0.0',
    format: 'console',
    reconcileTypeorm: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--apply') {
      options.apply = true;
    } else if (arg === '--reconcile-typeorm') {
      options.reconcileTypeorm = true;
    } else if (arg === '--target-version' && args[i + 1]) {
      options.targetVersion = args[++i];
    } else if (arg === '--format' && args[i + 1]) {
      options.format = args[++i] as any;
    } else if (arg === '--output' && args[i + 1]) {
      options.output = args[++i];
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
  }

  // Por defecto, si no se especifica --apply, asumimos --dry-run por seguridad
  if (!options.apply && !options.dryRun) {
    options.dryRun = true;
  }

  return options;
}

function printHelp(): void {
  console.log(`
Herramienta de Auditoría y Línea Base de Esquemas PostgreSQL
Uso:
  ts-node scripts/db-baseline.ts [opciones]

Opciones:
  --dry-run               Ejecuta la auditoría en modo de sólo lectura, sin alterar la base de datos (por defecto).
  --apply                 Registra la versión lógica en 'schema_version' tras superar la validación.
  --target-version <ver>  Versión lógica objetivo (default: 'v1.0.0').
  --format <tipo>         Formato de salida: 'console' | 'markdown' | 'json' (default: 'console').
  --output <ruta>         Guarda el reporte generado en el archivo indicado.
  --reconcile-typeorm     Alinea la tabla 'migrations' de TypeORM según estrategia BE-DB-05 con equivalencias canónicas.
  --help, -h              Muestra esta ayuda.
`);
}

async function main() {
  const options = parseArgs();
  const engine = new DatabaseBaselineEngine(dataSource);

  try {
    await engine.connect();
    const report = await engine.runAudit(options.targetVersion);

    // Generar y desplegar reporte
    if (options.format === 'json') {
      const jsonStr = JSON.stringify(report, null, 2);
      if (options.output) {
        fs.writeFileSync(options.output, jsonStr, 'utf-8');
      } else {
        console.log(jsonStr);
      }
    } else if (options.format === 'markdown') {
      const mdStr = BaselineReporter.toMarkdown(report);
      if (options.output) {
        fs.writeFileSync(options.output, mdStr, 'utf-8');
      } else {
        console.log(mdStr);
      }
    } else {
      BaselineReporter.printConsole(report, options);
      if (options.output) {
        fs.writeFileSync(options.output, BaselineReporter.toMarkdown(report), 'utf-8');
      }
    }

    // Flujo de Registro si se pasó --apply
    if (options.apply) {
      if (options.dryRun) {
        console.warn('\x1b[33m[AVISO]\x1b[0m Modo --dry-run activo. Omitiendo registro de baseline.');
      } else if (report.status === 'REJECTED') {
        console.error(
          '\x1b[31m[ERROR]\x1b[0m No se puede aplicar el baseline. El esquema no superó las invariantes críticas.'
        );
        process.exitCode = 1;
      } else {
        console.log(`\n💾 Registrando versión '${options.targetVersion}' en 'schema_version'...`);
        const result = await engine.applyBaseline(report, options.reconcileTypeorm);
        if (result.isRedundant) {
          console.log(
            `\x1b[36m✔ La versión '${options.targetVersion}' ya se encuentra registrada con el mismo checksum canónico (ID: ${result.schemaVersionId}). Sin cambios redundantes.\x1b[0m`
          );
        } else {
          console.log(
            `\x1b[32m✔ Baseline registrado con éxito.\x1b[0m (ID de registro: ${result.schemaVersionId})`
          );
          if (options.reconcileTypeorm) {
            console.log(`✔ Migraciones TypeORM reconciliadas: ${result.reconciledMigrations}`);
          }
        }
      }
    }
  } catch (err: any) {
    console.error(`\x1b[31m[ERROR CRÍTICO EN AUDITORÍA]\x1b[0m ${err.message}`);
    process.exitCode = 1;
  } finally {
    await engine.disconnect();
  }
}

if (require.main === module) {
  main();
}
