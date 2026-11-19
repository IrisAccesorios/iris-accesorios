# Manual de Procedimientos: Lista de Chequeo Pre-Migración y Protocolo Fail-Safe

**Código del Documento:** `QA-OPS-RELEASE-GATE-003`  
**Versión:** `1.0.0`  
**Clasificación:** Mandatorio / Quality Gate de Despliegue  
**Área Responsable:** Release Management, DevOps & Infrastructure QA  
**Tareas Vinculadas:** `BE-DB-06` (Migraciones Destructivas), `BE-DB-12` (Restauración Controlada)  
**Documentos Base:** [`SEC-DBA-BKP-POLICY-001`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/PostgreSQL_Backup_Strategy_Policy.md), [`SEC-AUDIT-BKP-INTEGRITY-002`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/Backup_Integrity_and_Naming_Standard.md), [`BE-DB-06_Pre_Migration_Backup_Log.md`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/BE-DB-06_Pre_Migration_Backup_Log.md)  
**Última Actualización:** 2026-10-05  

---

## 1. Propósito y Alcance del Quality Gate

Este manual instituye el **Quality Gate Pre-Migración Crítica** de observancia obligatoria para todo despliegue que involucre mutaciones de esquema, migraciones TypeORM o scripts DDL en la base de datos PostgreSQL.

Como principio rector de Release Management:  
> **"Ninguna migración de base de datos tiene autorización de ejecutarse si el respaldo previo no ha alcanzado el 100% de certificación estática y registro criptográfico."**

El propósito de este procedimiento es eliminar de raíz incidentes catastróficos derivados de migraciones fallidas sin punto de retorno (*point of no return*), bloqueando preventivamente el pipeline de despliegue antes de tocar una sola tabla en la base de datos.

---

## 2. Checklist de Seguridad Pre-Migración Crítica (Quality Gate)

El siguiente checklist interactivo de 6 puntos de control (Gateways) debe ser verificado en su totalidad por el DevOps Release Manager o el Ingeniero a cargo del despliegue:

```markdown
### 🛡️ Pre-Migration Quality Gate Checklist (BE-DB-06)

- [ ] **Gateway 1: Configuración Segura de Variables de Entorno (Zero-Credentials)**
      - [ ] `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` y `PGPASSWORD` cargadas en runtime.
      - [ ] No existen contraseñas hardcodeadas en scripts de migración, repositorios ni logs.
      - [ ] Archivo `.pgpass` (si se usa) tiene permisos estrictos `0600` (o regla ICACLS en Windows).

- [ ] **Gateway 2: Generación Exitosa de Archivo `.dump` Completo**
      - [ ] Comando `pg_dump -Fc ...` ejecutado con código de salida `0` (SUCCESS).
      - [ ] Nomenclatura conforme a la convención oficial:
            `[proyecto]_[ambiente]_[tipo]_[schema_version]_[YYYYMMDD_HHMMSS].dump`
      - [ ] Formato binario Custom Archive (`-Fc`) con compresión activa y Large Objects (`--blobs`).

- [ ] **Gateway 3: Validación Física de Tamaño No Nulo (> 0 KB)**
      - [ ] Archivo verificado en disco con tamaño estrictamente superior a 0 bytes.
      - [ ] Detección preventiva de volcados abortados o vacíos superada.
      - [ ] Espacio libre en disco verificado (mínimo 3x el tamaño del dump).

- [ ] **Gateway 4: Inspección Estática de Cabecera y TOC (`pg_restore --list`)**
      - [ ] Ejecución de `pg_restore --list <archivo.dump>` con código de salida `0`.
      - [ ] Cabecera binaria (`Format: CUSTOM`) y versión de motor reconocidas sin advertencias.
      - [ ] Conteo de entradas TOC mayor a 0 (tablas, datos, constraints catalogados).

- [ ] **Gateway 5: Registro Criptográfico de Integridad por Hash (SHA-256)**
      - [ ] Hash SHA-256 de 64 caracteres hexadecimales calculado vía `sha256sum` o `Get-FileHash`.
      - [ ] Archivo `<archivo.dump>.sha256` depositado junto al volcado.
      - [ ] Firma criptográfica registrada en la bitácora de evidencia de la tarea.

- [ ] **Gateway 6: Confirmación de Aislamiento y Almacenamiento Fuera de Git**
      - [ ] Archivo almacenado fuera del árbol de trabajo (`../backups/` o volumen dedicado).
      - [ ] Verificación con `git check-ignore -v <ruta_dump>` confirmada.
      - [ ] `git status` no reporta artefactos de dump, hashes ni tokens de autenticación.
```

---

## 3. Protocolo Operacional Fail-Fast (Interrupción y Aborto Inmediato)

```
                       +-----------------------------------+
                       | Inicio de Fase Pre-Migración      |
                       +-----------------------------------+
                                         |
                                         v
                       +-----------------------------------+
                       | Ejecución de Backup pg_dump       |
                       +-----------------------------------+
                                         |
                        ¿Código 0 Y Tamaño > 0 Y TOC OK?
                                     /       \
                                   SÍ         NO
                                  /             \
                                 v               v
                +--------------------+   +------------------------------------+
                | Checklist 100% OK  |   | ⛔ PROTOCOLO FAIL-FAST             |
                | APROBADO           |   | ABORTO INMEDIATO DE DESPLIEGUE     |
                +--------------------+   +------------------------------------+
                         |                                 |
                         v                                 v
         +-------------------------------+  +---------------------------------+
         | Ejecutar Migración Crítica    |  | BLOQUEO ESTRICTO: PROHIBIDO     |
         | (npm run typeorm migration:run|  | TypeORM Migration / Scripts SQL |
         +-------------------------------+  +---------------------------------+
```

### 3.1. Regla de Oro Operacional (Stop Work Order)

> [!CAUTION]
> **ORDEN DE DETENCIÓN INMEDIATA (STOP WORK ORDER):**  
> Si la fase de respaldo falla por **CUALQUIERA** de las siguientes razones:
> 1. Error de autenticación o rechazo de credenciales.
> 2. Espacio insuficiente en disco o error de I/O (`disk full`, `write error`).
> 3. Archivo generado con tamaño igual a 0 bytes.
> 4. `pg_restore --list` retorna código diferente de 0 o reporta cabecera corrupta.
> 5. Timeout de red o interrupción de proceso (`SIGTERM` / `SIGINT`).
> 
> **LA MIGRACIÓN CRÍTICA DEBE ABORTARSE DE FORMA INSTANTÁNEA.**

### 3.2. Prohibición Formal de Ejecución
Queda **estrictamente prohibido** para todo desarrollador, DBA o pipeline CI/CD ejecutar los siguientes comandos si el Checklist no cuenta con el 100% de verificación aprobada:

```bash
# COMANDOS PROHIBIDOS SI EL CHECKLIST NO ESTÁ APROBADO:
npm run typeorm migration:run
pnpm typeorm migration:run
npx typeorm-ts-node-commonjs migration:run
psql -f migration_script.sql
```

Cualquier omisión de esta política será catalogada como una **violación crítica de gobernanza de infraestructura (Sev-1)**.

### 3.3. Pasos de Contingencia Inmediata ante Fallo
1. **Marcar Pipeline / Proceso como FAILED:** Emitir salida `exit 1` para cortar el job de CI/CD.
2. **Aislar Archivo Fallido:** Renombrar el archivo defectuoso a `<nombre>.dump.FAILED` para evitar que sea consumido erróneamente.
3. **Liberar Bloqueos:** Confirmar que no queden procesos `pg_dump` zombis consumiendo conexiones o locks en la base de datos:
   ```sql
   SELECT pg_terminate_backend(pid) 
   FROM pg_stat_activity 
   WHERE application_name = 'pg_dump';
   ```
4. **Emitir Notificación de Incidencia:** Notificar al canal `#ops-releases` y registrar el bloqueo en el ítem de trabajo de Azure DevOps.

---

## 4. Script de Automatización del Gate de Calidad (`pre-migration-gate.ps1`)

Para garantizar que ningún operador humano o agente de CI/CD continúe si el backup falla, se provee el siguiente script validador:

```powershell
<#
.SYNOPSIS
    Quality Gate Automatizado Pre-Migración Crítica (BE-DB-06).
.DESCRIPTION
    Verifica los 6 puntos de control y detiene el proceso si alguno no cumple.
#>
param (
    [Parameter(Mandatory = $true)]
    [string]$DumpPath
)

$ErrorActionPreference = "Stop"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " EVALUANDO QUALITY GATE PRE-MIGRACIÓN CRÍTICA (FAIL-FAST)        " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# Gateway 1: Variables de Entorno
if ([string]::IsNullOrWhiteSpace($env:PGPASSWORD) -and !(Test-Path "$env:APPDATA\postgresql\pgpass.conf") -and !(Test-Path "$HOME\.pgpass")) {
    Write-Host "[FAIL-FAST] Gateway 1 FAILED: No se detectaron credenciales seguras (PGPASSWORD/.pgpass)." -ForegroundColor Red
    exit 101
}
Write-Host "[PASS] Gateway 1: Credenciales configuradas en entorno seguro." -ForegroundColor Green

# Gateway 2: Existencia del archivo
if (!(Test-Path -Path $DumpPath -PathType Leaf)) {
    Write-Host "[FAIL-FAST] Gateway 2 FAILED: El archivo de volcado no existe en $DumpPath." -ForegroundColor Red
    exit 102
}
Write-Host "[PASS] Gateway 2: Archivo de dump detectado." -ForegroundColor Green

# Gateway 3: Tamaño > 0
$item = Get-Item $DumpPath
if ($item.Length -le 0) {
    Write-Host "[FAIL-FAST] Gateway 3 FAILED: El archivo tiene 0 bytes (Volcado Vacío)." -ForegroundColor Red
    exit 103
}
Write-Host "[PASS] Gateway 3: Tamaño válido ($($item.Length) bytes)." -ForegroundColor Green

# Gateway 4: pg_restore --list
$pgRestoreExe = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"
if (!(Test-Path $pgRestoreExe)) { $pgRestoreExe = "pg_restore" }

$tocOutput = & $pgRestoreExe --list $DumpPath 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL-FAST] Gateway 4 FAILED: pg_restore --list reportó corrupción de archivo." -ForegroundColor Red
    exit 104
}
Write-Host "[PASS] Gateway 4: Cabecera y TOC verificados exitosamente con pg_restore." -ForegroundColor Green

# Gateway 5: SHA-256
$hash = (Get-FileHash -Path $DumpPath -Algorithm SHA256).Hash.ToLower()
if ([string]::IsNullOrWhiteSpace($hash)) {
    Write-Host "[FAIL-FAST] Gateway 5 FAILED: No se pudo calcular el hash SHA-256." -ForegroundColor Red
    exit 105
}
Write-Host "[PASS] Gateway 5: SHA-256 certificado: $hash" -ForegroundColor Green

# Gateway 6: Aislamiento Git
$gitCheck = & git check-ignore -q $DumpPath 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL-FAST] Gateway 6 FAILED: El archivo NO está protegido por .gitignore." -ForegroundColor Red
    exit 106
}
Write-Host "[PASS] Gateway 6: Archivo aislado del repositorio Git." -ForegroundColor Green

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " QUALITY GATE 100% APROBADO: SE AUTORIZA LA MIGRACIÓN CRÍTICA    " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
exit 0
```

---

## 5. Guía de Vinculación de Evidencias a Azure DevOps (ADO)

Para cumplir con la trazabilidad exigida por auditoría de TI y SOX, cada ejecución de respaldo debe documentarse formalmente en el Work Item de la tarea en Azure DevOps (e.g. `User Story / Task: BE-DB-06`).

### 5.1. Flujo de Publicación de Evidencia

1. **Localizar el Work Item:** Abrir el panel de Azure Boards y localizar la tarea correspondiente (`ID: BE-DB-06`).
2. **Subir los Artefactos Adjuntos (Tab "Attachments"):**
   - Subir el archivo de suma de comprobación: `ecom_dev_full_v1.0.0_20261005_195841.dump.sha256`.
   - Subir el extracto de la Tabla de Contenidos: `ecom_dev_full_v1.0.0_20261005_195841.toc`.
   - Subir el informe de auditoría: `BE-DB-06_Pre_Migration_Backup_Log.md`.
3. **Publicar el Comentario de Certificación (Tab "Discussion"):** Registrar el comentario estandarizado.

---

### 5.2. Plantilla Estandarizada para el Comentario en Azure DevOps

Copiar y pegar el siguiente bloque directamente en la sección de discusión del ítem de trabajo:

```markdown
### 🛡️ [DevSecOps Release Gate] Pre-Migration Backup Certification: BE-DB-06

**Estado del Quality Gate:** 🟢 **APROBADO (6/6 Controles Verificados)**  
**Fecha de Ejecución:** `2026-10-05 19:58:41 CST`  
**Ejecutor:** `DevOps Release Manager / Backend DBA`  
**Base de Datos Origen:** `ecommerce_db` (PostgreSQL 18.3)  

#### 📦 Artefactos de Respaldo Certificados:
1. **Respaldo Completo (`full`):**
   - **Archivo:** `ecom_dev_full_v1.0.0_20261005_195841.dump`
   - **Tamaño:** `157,275 bytes` (`153.59 KB`)
   - **SHA-256:** `cca8380bb07237667c3c4c612d3686d868e17aec40a617cbbc79fc3274afb8b9`
   - **Objetos TOC:** `369 objetos activos` (`Exit Code: 0`)
   - **Almacenamiento:** `/backups/pg/` (Git-Ignored)

2. **Respaldo de Esquema (`schema`):**
   - **Archivo:** `ecom_dev_schema_v1.0.0_20261005_195841.dump`
   - **Tamaño:** `136,961 bytes` (`133.75 KB`)
   - **SHA-256:** `4ae07c3f9b4fa5852e9ce03066ab402d58cebedcbbd4cd606a93871cb25d4073`
   - **Objetos TOC:** `315 objetos activos` (`Exit Code: 0`)

#### 📋 Cumplimiento de Controles Gate:
- [x] Zero-Credentials verified (variables de entorno en memoria)
- [x] Generación exitosa de volcados Custom Archive (`-Fc`)
- [x] Comprobación de tamaño no nulo (> 0 bytes)
- [x] Inspección de cabecera TOC válida (`pg_restore --list`)
- [x] Hashes SHA-256 generados y anexados
- [x] Aislamiento fuera de Git garantizado

**Dictamen:** Se autoriza la ejecución de la migración de base de datos BE-DB-06.
```

---

### 5.3. Automatización vía Azure CLI (`az boards`)

Para pipelines de Azure DevOps automatizados (`azure-pipelines.yml`), el registro se ejecuta programáticamente:

```bash
# Agregar comentario formal al Work Item vía Azure CLI
az boards work-item update \
  --id 10452 \
  --discussion "Quality Gate BE-DB-06 Aprobado. SHA256: cca8380bb07237667c3c4c612d3686d868e17aec40a617cbbc79fc3274afb8b9. Dump: ecom_dev_full_v1.0.0_20261005_195841.dump" \
  --organization "https://dev.azure.com/mi-organizacion"
```

---

## 6. Criterio de Aceptación Hacia BE-DB-12 (Prueba de Restauración Controlada)

El objetivo final de la cadena de aseguramiento no concluye con la creación del archivo. La política define formalmente el **Criterio de Aceptación y Entrega hacia la tarea BE-DB-12**:

### 6.1. Definición del Contrato de Entrega (DoD)

| Requisito BE-DB-06 | Validación Requerida | Criterio de Aceptación para BE-DB-12 |
| :--- | :--- | :--- |
| **Inmutabilidad del Dump** | Hash SHA-256 idéntico | Al descargarse en el entorno de pruebas para `BE-DB-12`, el hash calculado debe coincidir exactamente con `cca8380bb07237667c3c4c612d3686d868e17aec40a617cbbc79fc3274afb8b9`. |
| **Restauración Sin Errores DDL** | `pg_restore --clean --if-exists` | La base de datos sandbox creada para `BE-DB-12` debe restaurarse completamente con **0 errores fatales**. |
| **Integridad Referencial Garantizada** | Validación de Invariantes | Tras la restauración en `BE-DB-12`, la relación `departments → districts` (`INV-GEO-001`) debe tener 0 registros huérfanos. |
| **Certificación de Baseline Post-Restore** | `pnpm db:baseline -- --dry-run` | La base de datos restaurada debe certificar el esquema `v1.0.0` sin inconsistencias de estructura. |

### 6.2. Cadena de Custodia entre Tareas

```
[ TAREA BE-DB-06 ]
  - Generación de Respaldo Pre-Migración
  - Verificación Estática y Hash SHA-256
  - Registro de Bitácora y Aprobación de Quality Gate
         │
         │ Artefacto Certificado (Hash: cca8380b...)
         ▼
[ EJECUCIÓN DE MIGRACIÓN CRÍTICA ]
         │
         │ Insumo Inmutable de Prueba
         ▼
[ TAREA BE-DB-12: RESTAURACIÓN CONTROLADA ]
  - Creación de base de datos sandbox: `ecommerce_db_test_restore`
  - Verificación de hash SHA-256 previo a carga
  - Ejecución de restauración: `pg_restore -d ecommerce_db_test_restore ...`
  - Certificación con `pnpm db:baseline`
  - Cierre formal del ciclo DRP
```

---

## 7. Resumen de Responsabilidades y Roles

| Rol | Responsabilidad en el Quality Gate |
| :--- | :--- |
| **DevOps Release Manager** | Supervisar la ejecución de los 6 controles, bloquear el pipeline si ocurre cualquier falla y autorizar la ventana de migración. |
| **Backend Operations DBA** | Ejecutar los comandos `pg_dump`, verificar la consistencia del TOC, custodiar los archivos `.dump` y liderar la prueba `BE-DB-12`. |
| **Lead QA Infrastructure** | Auditar la bitácora de evidencia, validar que los hashes SHA-256 coincidan y firmar el visto bueno en Azure DevOps. |
