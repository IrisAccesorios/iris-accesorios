# Estándar de Nomenclatura, Verificación e Integridad Criptográfica de Backups PostgreSQL

**Código del Documento:** `SEC-AUDIT-BKP-INTEGRITY-002`  
**Versión:** `1.0.0`  
**Clasificación:** Confidencial / Auditoría Técnica Obligatoria  
**Área Responsable:** Data Integrity, Auditoría de Infraestructura & DevSecOps  
**Documento Relacionado:** [`SEC-DBA-BKP-POLICY-001`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/PostgreSQL_Backup_Strategy_Policy.md)  
**Última Actualización:** 2026-10-05  

---

## 1. Propósito y Alcance de Auditoría

Este estándar define los controles de integridad física, gobernanza de nomenclatura y trazabilidad criptográfica obligatorios para cualquier archivo de respaldo (`pg_dump`) generado en el proyecto. 

Como principio fundamental de auditoría de bases de datos: **"Un respaldo cuya legibilidad y hash no han sido verificados de forma determinista, no existe para fines de recuperación ante desastres (DRP)"**.

Los controles aquí descritos garantizan:
1. **Detección Temprana de Volcados Truncados o Corruptos:** Evitar falsos positivos en pipelines CI/CD donde un proceso finaliza con código 0 pero genera un archivo vacío (0 bytes) o con la cabecera rota.
2. **Inmutabilidad y No Repudio:** Registro matemático del estado exacto de la base de datos previo a mutaciones o migraciones destructivas mediante sumas de verificación SHA-256.
3. **Gobierno de Nombres Unificado:** Identificación inequívoca del proyecto, entorno, tipología de dump, versión de esquema lógica (`schema_version`) y marca temporal precisa.

---

## 2. Convención Estricta de Nomenclatura de Archivos

### 2.1. Estructura Canónica

Todo archivo de respaldo generado bajo el formato Custom (`-Fc`) debe seguir estrictamente la siguiente estructura posicional separada por guiones bajos (`_`):

$$\mathbf{[proyecto]\_[ambiente]\_[tipo\_backup]\_[schema\_version]\_[YYYYMMDD\_HHMMSS].dump}$$

```
   ecom _ dev _ full _ v1.0.4 _ 20261005_194500 .dump
    │      │      │      │            │           │
    │      │      │      │            │           └── Extensión obligatoria (.dump)
    │      │      │      │            └────────────── Timestamp (AñoMesDía_HoraMinSeg)
    │      │      │      └─────────────────────────── Versión Canónica (SemVer)
    │      │      └────────────────────────────────── Modalidad (full | schema | data)
    │      └───────────────────────────────────────── Ambiente (prod | staging | qa | dev)
    └──────────────────────────────────────────────── Código Alfanumérico del Proyecto
```

### 2.2. Especificación de Parámetros

| Campo | Restricción / Formato | Valores Permitidos | Descripción / Justificación |
| :--- | :--- | :--- | :--- |
| `[proyecto]` | Alfanumérico en minúsculas `[a-z0-9]+` | `ecom`, `erp`, `auth`, `core` | Identificador del subsistema o repositorio fuente. |
| `[ambiente]` | Palabra clave normalizada | `prod`, `staging`, `qa`, `dev` | Entorno de origen donde se ejecutó el respaldo. |
| `[tipo_backup]` | Enumeración estricta | `full`, `schema`, `data` | **full:** Esquema + Datos.<br>**schema:** Solo DDL (`--schema-only`).<br>**data:** Solo DML (`--data-only`). |
| `[schema_version]` | SemVer con prefijo `v` (`v[0-9]+\.[0-9]+\.[0-9]+`) | `v1.0.0`, `v1.0.4`, `v1.1.0` | Versión lógica auditada registrada en la tabla `schema_version`. |
| `[YYYYMMDD_HHMMSS]` | Numérico ISO-8601 compacto | Ejemplo: `20261005_194500` | Marca temporal con ceros a la izquierda (Año, Mes, Día, Hora, Minuto, Segundo). |
| Extensión | Sufijo fijo | `.dump` *(o `.dump.gpg` / `.dump.enc` si está cifrado)* | Identificador del archivo binario Custom Archive de PostgreSQL. |

### 2.3. Expresión Regular Formal (Regex)

Para su validación automatizada en scripts de auditoría y hooks pre-commit/CI:

```regex
^([a-z0-9]+)_(prod|staging|qa|dev)_(full|schema|data)_(v[0-9]+\.[0-9]+\.[0-9]+)_([0-9]{8}_[0-9]{6})\.dump(\.(gpg|enc))?$
```

### 2.4. Matriz de Ejemplos Válidos vs Inválidos

| Ejemplo | Estado | Motivo del Veredicto |
| :--- | :---: | :--- |
| `ecom_dev_full_v1.0.4_20261005_194500.dump` | ✅ **VÁLIDO** | Cumple todos los segmentos y sintaxis estandarizada. |
| `erp_prod_schema_v1.0.0_20261005_020000.dump` | ✅ **VÁLIDO** | Modalidad `schema` en producción con timestamp correcto. |
| `auth_qa_data_v1.2.1_20261005_143015.dump.gpg` | ✅ **VÁLIDO** | Respaldo cifrado con GPG preservando la convención base. |
| `backup_20261005.dump` | ❌ **INVÁLIDO** | Falta proyecto, ambiente, tipo y versión de esquema. |
| `ecom-dev-full-1.0.4.sql` | ❌ **INVÁLIDO** | Uso de guiones simples `-`, formato SQL plano y versión sin prefijo `v`. |
| `ecom_prod_completo_v1.0.4_20261005_194500.dump` | ❌ **INVÁLIDO** | Tipo de backup no estándar (`completo` en vez de `full`). |
| `ecom_dev_full_v1.0.4_2026-10-05.dump` | ❌ **INVÁLIDO** | Timestamp incompleto; carece de hora/minuto/segundo (`_HHMMSS`). |

---

## 3. Protocolo de Verificación Estática y Lectura con `pg_restore`

La verificación debe realizarse en tres capas sucesivas antes de almacenar o catalogar el respaldo:

```
[ Archivo .dump ] 
       │
       ▼
 [ Capa 1: Verificación de Tamaño ] ──── (Size == 0 bytes) ───► ❌ RECHAZO INMEDIATO (Archivo Truncado)
       │ (Size > 0)
       ▼
 [ Capa 2: Inspección de Cabecera ] ──── (Magic Header Inválido) ► ❌ RECHAZO (Corrupción Física)
       │ (Magic Byte OK)
       ▼
 [ Capa 3: Validación TOC con pg_restore ] ── (Error de TOC) ──► ❌ RECHAZO (Tabla de Contenidos Rota)
       │ (TOC Entries > 0 y Exit Code == 0)
       ▼
 ✅ ARTEFACTO CERTIFICADO PARA CATALOGACIÓN
```

### 3.1. Capa 1: Comprobación de Existencia y Tamaño No Nulo
Se comprueba que el archivo exista en el sistema de archivos y posea un tamaño estrictamente mayor a 0 bytes. En PostgreSQL, un volcado Custom de una base de datos vacía pesa como mínimo **~30 bytes a 1 KB** debido a las cabeceras de compresión y metadatos del catálogo. Cualquier archivo de 0 bytes representa una ejecución interrumpida o fallida.

### 3.2. Capas 2 y 3: Lectura Estática con `pg_restore --list`
El comando `pg_restore --list <archivo.dump>` (o su alias `pg_restore -l`) lee la cabecera binaria (*magic number `PGDMP`*), descomprime el bloque de metadatos y examina la Tabla de Contenidos (TOC) sin conectarse a ningún servidor PostgreSQL y sin alterar el estado de la base de datos.

Si el archivo sufrió pérdida de paquetes, corrupción de sectores en disco o terminación abrupta:
- `pg_restore --list` retornará un **código de salida diferente de 0** (`exit code != 0`).
- Emitirá mensajes de error explícitos en `stderr` (e.g., `archiver (db) input file is not a valid archive`, `corrupt tar header` o `unexpected end of file`).

---

## 4. Trazabilidad e Integridad Criptográfica por Hash (SHA-256)

### 4.1. Justificación Técnica del Algoritmo SHA-256
- **Resistencia a Colisiones:** Cumple con el estándar federal FIPS PUB 180-4 y las directrices NIST. A diferencia de MD5 y SHA-1 (ambos criptográficamente rotos), SHA-256 garantiza que ninguna mutación accidental o intencionada de un solo bit pase inadvertida.
- **Evidencia Forense:** Permite auditar en cualquier momento posterior que el archivo restaurado en Staging o Producción es matemáticamente idéntico al generado por el agente o DBA en el momento de la captura.

### 4.2. Generación del Archivo de Control (`.sha256`)
Junto a cada archivo `.dump`, el sistema debe generar su correspondiente archivo `.sha256` en el mismo directorio:

```bash
# Formato estándar de un archivo .sha256:
<hash_hexadecimal_64_caracteres>  <nombre_archivo_relativo>
```

#### En Linux / Bash:
```bash
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"

# Comprobación automatizada de no-corrupción:
sha256sum -c "${BACKUP_FILE}.sha256"
```

#### En Windows / PowerShell:
```powershell
$hashResult = Get-FileHash -Path $BackupFile -Algorithm SHA256
"$($hashResult.Hash.ToLower())  $((Get-Item $BackupFile).Name)" | Out-File -FilePath "$BackupFile.sha256" -Encoding ascii
```

---

## 5. Scripts Automatizables de Verificación e Integridad

### 5.1. Script de Auditoría e Integridad en Bash (`verify-backup-integrity.sh`)

Este script implementa las 3 capas de verificación, comprueba la nomenclatura por Regex, valida el TOC con `pg_restore` y calcula el hash SHA-256 emitiendo un veredicto formal.

```bash
#!/usr/bin/env bash
# ==============================================================================
# Nombre: verify-backup-integrity.sh
# Propósito: Verificación estática, validación de TOC y cálculo SHA-256 para dumps PostgreSQL
# Estándar: SEC-AUDIT-BKP-INTEGRITY-002
# ==============================================================================
set -euo pipefail

# Colores para salida de auditoría
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

if [ "$#" -lt 1 ]; then
    echo -e "${RED}[ERROR] Uso: $0 <ruta_al_archivo.dump>${NC}"
    exit 1
fi

TARGET_FILE="$1"
FILENAME=$(basename "${TARGET_FILE}")

echo -e "${BLUE}=================================================================${NC}"
echo -e "${BLUE} AUDITORÍA DE INTEGRIDAD DE RESPALDO POSTGRESQL                 ${NC}"
echo -e "${BLUE}=================================================================${NC}"
echo -e "Archivo Auditado: ${YELLOW}${FILENAME}${NC}"

# 1. Comprobación de Existencia Física
if [ ! -f "${TARGET_FILE}" ]; then
    echo -e "${RED}[FALLO] El archivo no existe en la ruta especificada.${NC}"
    exit 2
fi

# 2. Comprobación de Nomenclatura Estándar mediante Regex
REGEX='^([a-z0-9]+)_(prod|staging|qa|dev)_(full|schema|data)_(v[0-9]+\.[0-9]+\.[0-9]+)_([0-9]{8}_[0-9]{6})\.dump(\.(gpg|enc))?$'
if [[ ! "${FILENAME}" =~ ${REGEX} ]]; then
    echo -e "${YELLOW}[ADVERTENCIA] El nombre '${FILENAME}' no cumple la convención estricta:${NC}"
    echo -e "${YELLOW}  Esperado: [proyecto]_[ambiente]_[tipo]_[schema_version]_[YYYYMMDD_HHMMSS].dump${NC}"
else
    echo -e "${GREEN}[OK] Convención de nomenclatura válida.${NC}"
    echo -e "     Proyecto: ${BASH_REMATCH[1]} | Ambiente: ${BASH_REMATCH[2]} | Tipo: ${BASH_REMATCH[3]} | Versión: ${BASH_REMATCH[4]}"
fi

# 3. Comprobación de Tamaño de Archivo (No Nulo)
FILE_SIZE_BYTES=$(stat -c%s "${TARGET_FILE}" 2>/dev/null || stat -f%z "${TARGET_FILE}" 2>/dev/null || wc -c < "${TARGET_FILE}")
if [ "${FILE_SIZE_BYTES}" -le 0 ]; then
    echo -e "${RED}[FALLO CRÍTICO] El archivo tiene un tamaño de 0 bytes (Volcado Vacío o Fallido).${NC}"
    exit 3
fi
FILE_SIZE_MB=$(awk "BEGIN {printf \"%.2f\", ${FILE_SIZE_BYTES}/1048576}")
echo -e "${GREEN}[OK] Tamaño de archivo válido:${NC} ${FILE_SIZE_BYTES} bytes (${FILE_SIZE_MB} MB)"

# 4. Verificación Estática y Lectura de TOC con pg_restore
echo -e "${BLUE}[INFO] Verificando cabecera y consistencia TOC mediante pg_restore --list...${NC}"
if ! command -v pg_restore >/dev/null 2>&1; then
    echo -e "${RED}[FALLO] Binario 'pg_restore' no encontrado en el PATH del sistema.${NC}"
    exit 4
fi

TOC_OUTPUT=$(pg_restore --list "${TARGET_FILE}" 2>&1)
TOC_STATUS=$?

if [ ${TOC_STATUS} -ne 0 ]; then
    echo -e "${RED}[FALLO CRÍTICO] pg_restore rechazó el archivo. Estructura corrupta o incompatible.${NC}"
    echo -e "${RED}Detalle de error:${NC}"
    echo "${TOC_OUTPUT}" | head -n 10
    exit 5
fi

TOC_COUNT=$(echo "${TOC_OUTPUT}" | grep -c -v '^;' || true)
if [ "${TOC_COUNT}" -eq 0 ]; then
    echo -e "${YELLOW}[ADVERTENCIA] El archivo TOC no contiene objetos catalogados.${NC}"
else
    echo -e "${GREEN}[OK] Cabecera y TOC válidos.${NC} Total de entradas TOC catalogadas: ${TOC_COUNT}"
fi

# 5. Cálculo Criptográfico de Hash SHA-256
echo -e "${BLUE}[INFO] Calculando firma criptográfica SHA-256...${NC}"
if command -v sha256sum >/dev/null 2>&1; then
    SHA256_HASH=$(sha256sum "${TARGET_FILE}" | awk '{print $1}')
else
    SHA256_HASH=$(shasum -a 256 "${TARGET_FILE}" | awk '{print $1}')
fi

echo "${SHA256_HASH}  ${FILENAME}" > "${TARGET_FILE}.sha256"

echo -e "${GREEN}[OK] Hash SHA-256 calculado:${NC}"
echo -e "     ${YELLOW}${SHA256_HASH}${NC}"
echo -e "${GREEN}[OK] Archivo de verificación generado:${NC} ${TARGET_FILE}.sha256"

echo -e "${BLUE}=================================================================${NC}"
echo -e "${GREEN} VEREDICTO DE AUDITORÍA: APROBADO (INTEGRIDAD CERTIFICADA)      ${NC}"
echo -e "${BLUE}=================================================================${NC}"
exit 0
```

---

### 5.2. Script Equivalente en PowerShell (`Verify-BackupIntegrity.ps1`)

Diseñado para servidores Windows o entornos de desarrollo en Windows:

```powershell
<#
.SYNOPSIS
    Verificación estática, validación de TOC y cálculo SHA-256 para dumps PostgreSQL.
.DESCRIPTION
    Implementa el estándar SEC-AUDIT-BKP-INTEGRITY-002 en PowerShell.
.PARAMETER FilePath
    Ruta física completa o relativa al archivo .dump.
#>
param (
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$FilePath
)

$ErrorActionPreference = "Stop"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " AUDITORÍA DE INTEGRIDAD DE RESPALDO POSTGRESQL (POWERSHELL)     " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Comprobación de Existencia
if (!(Test-Path -Path $FilePath -PathType Leaf)) {
    Write-Host "[FALLO] El archivo no existe: $FilePath" -ForegroundColor Red
    exit 2
}

$Item = Get-Item -Path $FilePath
$FileName = $Item.Name
Write-Host "Archivo Auditado: $FileName" -ForegroundColor Yellow

# 2. Comprobación de Nomenclatura por Regex
$Pattern = '^([a-z0-9]+)_(prod|staging|qa|dev)_(full|schema|data)_(v[0-9]+\.[0-9]+\.[0-9]+)_([0-9]{8}_[0-9]{6})\.dump(\.(gpg|enc))?$'
if ($FileName -match $Pattern) {
    Write-Host "[OK] Nomenclatura conforme a estándar." -ForegroundColor Green
    Write-Host "     Proyecto: $($Matches[1]) | Entorno: $($Matches[2]) | Tipo: $($Matches[3]) | Versión: $($Matches[4])"
} else {
    Write-Host "[ADVERTENCIA] El nombre del archivo no cumple la convención estricta." -ForegroundColor Yellow
}

# 3. Comprobación de Tamaño
$SizeBytes = $Item.Length
if ($SizeBytes -le 0) {
    Write-Host "[FALLO CRÍTICO] El archivo tiene un tamaño de 0 bytes (Volcado vacío)." -ForegroundColor Red
    exit 3
}
$SizeMB = [Math]::Round($SizeBytes / 1MB, 2)
Write-Host "[OK] Tamaño de archivo válido: $SizeBytes bytes ($SizeMB MB)" -ForegroundColor Green

# 4. Validación de TOC con pg_restore
Write-Host "[INFO] Validando cabecera y tabla de contenidos (TOC) con pg_restore..." -ForegroundColor Cyan
$pgRestoreCmd = Get-Command "pg_restore" -ErrorAction SilentlyContinue
if (!$pgRestoreCmd) {
    Write-Host "[FALLO] 'pg_restore' no se encuentra en el PATH del sistema." -ForegroundColor Red
    exit 4
}

$tocOutput = & pg_restore --list "$($Item.FullName)" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FALLO CRÍTICO] pg_restore rechazó el archivo. Corrupción física o formato inválido." -ForegroundColor Red
    Write-Host ($tocOutput | Select-Object -First 10 | Out-String) -ForegroundColor Red
    exit 5
}

$tocEntries = ($tocOutput | Where-Object { $_ -notmatch '^;' }).Count
Write-Host "[OK] Cabecera y TOC válidos. Total de entradas TOC: $tocEntries" -ForegroundColor Green

# 5. Cálculo SHA-256
Write-Host "[INFO] Calculando hash SHA-256..." -ForegroundColor Cyan
$HashResult = Get-FileHash -Path $Item.FullName -Algorithm SHA256
$Sha256 = $HashResult.Hash.ToLower()

$ChecksumFile = "$($Item.FullName).sha256"
"$Sha256  $FileName" | Set-Content -Path $ChecksumFile -Encoding Ascii

Write-Host "[OK] Hash SHA-256 calculado: $Sha256" -ForegroundColor Green
Write-Host "[OK] Archivo checksum generado: $ChecksumFile" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " VEREDICTO DE AUDITORÍA: APROBADO (INTEGRIDAD CERTIFICADA)      " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
exit 0
```

---

## 6. Plantilla Estandarizada del Registro de Evidencia de Respaldo

Todo respaldo ejecutado previo a migraciones críticas, despliegues o ventanas de mantenimiento debe anexar su correspondiente ficha técnica de evidencia en el Pull Request o Ticket de Despliegue.

### 6.1. Plantilla en Formato Markdown (Auditoría Humana / PR / Ticket RFC)

```markdown
### 📋 Registro de Evidencia de Respaldo de Base de Datos

| Parámetro de Auditoría | Valor de Control |
| :--- | :--- |
| **Identificador del Documento** | `EVI-BKP-20261005-001` |
| **Nombre del Archivo** | `ecom_dev_full_v1.0.4_20261005_194500.dump` |
| **Entorno y Proyecto** | `dev` / `ecom-backend` |
| **Tipo de Backup** | `full` (Esquema + Datos) |
| **Versión Lógica de Esquema** | `v1.0.4` (auditado contra tabla `schema_version`) |
| **Base de Datos Origen** | `proyect_db` (Host: `127.0.0.1:5432`) |
| **Versión del Motor PostgreSQL**| `PostgreSQL 16.4 on x86_64-pc-linux-gnu` |
| **Versión del Cliente pg_dump** | `pg_dump (PostgreSQL) 16.4` |
| **Timestamp de Inicio/Fin** | `2026-10-05T19:45:00-06:00` / `2026-10-05T19:45:12-06:00` (12 seg) |
| **Tamaño Físico** | `48,512,896 bytes` (`46.26 MB`) |
| **Total de Entradas TOC** | `412 objetos` (Tablas: 38, Vistas: 4, Índices: 96, Constraints: 142) |
| **Hash Criptográfico SHA-256** | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| **Ubicación Física de Almacén** | `/backups/pg/ecom_dev_full_v1.0.4_20261005_194500.dump` |
| **Estado de Cifrado en Reposo** | `No requerido en dev` *(En prod: Cifrado con AES-256 GPG)* |
| **Comando de Generación** | `pg_dump -Fc --compress=6 --blobs --no-owner --no-privileges -f <file>` |
| **Comando de Verificación TOC** | `pg_restore --list <file> > <file>.toc` |
| **Agente / Operador Ejecutor** | `devsecops-pipeline-runner` / `nilderson.dba` |
| **Veredicto de Auditoría** | 🟢 **APROBADO PARA DESPLIEGUE** |
```

---

### 6.2. Plantilla en Formato JSON (Trazabilidad CI/CD & SIEM)

Esta estructura debe emitirse como artefacto JSON (`metadata.json`) junto al volcado para su ingesta automática en plataformas de observabilidad y auditoría de infraestructura:

```json
{
  "$schema": "https://json-schemas.internal.net/database/backup-evidence-v1.json",
  "evidenceId": "EVI-BKP-20261005-001",
  "metadata": {
    "project": "ecom",
    "environment": "dev",
    "backupType": "full",
    "schemaVersion": "v1.0.4",
    "createdAt": "2026-10-05T19:45:00-06:00",
    "completedAt": "2026-10-05T19:45:12-06:00",
    "durationSeconds": 12
  },
  "file": {
    "name": "ecom_dev_full_v1.0.4_20261005_194500.dump",
    "storagePath": "/backups/pg/ecom_dev_full_v1.0.4_20261005_194500.dump",
    "sizeBytes": 48512896,
    "sizeMB": 46.26,
    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "checksumFile": "/backups/pg/ecom_dev_full_v1.0.4_20261005_194500.dump.sha256"
  },
  "database": {
    "host": "127.0.0.1",
    "port": 5432,
    "databaseName": "proyect_db",
    "serverVersion": "16.4",
    "clientVersion": "16.4"
  },
  "verification": {
    "status": "PASSED",
    "isNonZero": true,
    "isTocValid": true,
    "tocEntriesCount": 412,
    "magicHeaderValid": true,
    "verifiedWith": "pg_restore --list"
  },
  "security": {
    "encrypted": false,
    "encryptionAlgorithm": null,
    "zeroCredentialsVerified": true,
    "gitExcluded": true
  },
  "execution": {
    "executedBy": "devsecops-pipeline-runner",
    "executionRole": "DBA_AUTOMATION",
    "command": "pg_dump -Fc --compress=6 --blobs --no-owner --no-privileges --verbose --file=/backups/pg/ecom_dev_full_v1.0.4_20261005_194500.dump"
  }
}
```

---

## 7. Procedimiento de Cuarentena ante Fallos de Integridad

Si cualquiera de las comprobaciones falla durante la ejecución del pipeline:

1. **Aborto Inmediato:** El proceso de despliegue o migración debe detenerse de inmediato (código de salida `EXIT_FAILURE != 0`).
2. **Aislamiento en Cuarentena:** El archivo corrupto no debe eliminarse inmediatamente si se requiere diagnóstico forense, pero debe renombrarse con la extensión `.QUARANTINE` para evitar cualquier intento accidental de restauración:
   ```bash
   mv "${BACKUP_FILE}" "${BACKUP_FILE}.corrupt_$(date +%s).QUARANTINE"
   ```
3. **Notificación de Alerta:** Emisión de alerta crítica a los canales de monitoreo del equipo de Infraestructura y DBA con el mensaje de error emitido por `pg_restore`.
4. **Reintento Controlado:** Comprobación de salud de disco (`df -h`, `iostat`) y reejecución completa del respaldo.
