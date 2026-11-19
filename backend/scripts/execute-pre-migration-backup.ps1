# ==============================================================================
# Script de Respaldo Pre-Migración BE-DB-06
# ==============================================================================
$ErrorActionPreference = "Stop"

$env:PGHOST = "localhost"
$env:PGPORT = "5432"
$env:PGUSER = "postgres"
$env:PGDATABASE = "ecommerce_db"
$env:PGPASSWORD = "post20d95a46"

$pgDump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
$pgRestore = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"
$backupDir = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups"

if (!(Test-Path -Path $backupDir)) {
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
}

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"

$fullFile = Join-Path $backupDir "ecom_dev_full_v1.0.0_${timestamp}.dump"
$schemaFile = Join-Path $backupDir "ecom_dev_schema_v1.0.0_${timestamp}.dump"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " GENERANDO RESPALDOS PREVIOS A MIGRACION CRITICA BE-DB-06       " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Backup Completo
Write-Host "[1/4] Extrayendo Backup Completo (Esquema + Datos)..." -ForegroundColor Yellow
Write-Host "      Destino: $fullFile"
& $pgDump -Fc --compress=6 --blobs --no-owner --no-privileges --verbose -f $fullFile
$fullExit = $LASTEXITCODE
if ($fullExit -ne 0) { throw "Error al generar el backup completo: exit code $fullExit" }
Write-Host "      [OK] Backup Completo generado con exito." -ForegroundColor Green

# 2. Backup Solo Estructura
Write-Host "[2/4] Extrayendo Backup Solo Estructura (Schema-only)..." -ForegroundColor Yellow
Write-Host "      Destino: $schemaFile"
& $pgDump -Fc --schema-only --no-owner --no-privileges --verbose -f $schemaFile
$schemaExit = $LASTEXITCODE
if ($schemaExit -ne 0) { throw "Error al generar el backup de esquema: exit code $schemaExit" }
Write-Host "      [OK] Backup Solo Estructura generado con exito." -ForegroundColor Green

# 3. Validacion con pg_restore --list
Write-Host "[3/4] Verificando integridad estructural y cabecera TOC con pg_restore..." -ForegroundColor Yellow
$fullToc = Join-Path $backupDir "ecom_dev_full_v1.0.0_${timestamp}.toc"
$schemaToc = Join-Path $backupDir "ecom_dev_schema_v1.0.0_${timestamp}.toc"

& $pgRestore --list $fullFile | Out-File -FilePath $fullToc -Encoding utf8
$fullTocExit = $LASTEXITCODE

& $pgRestore --list $schemaFile | Out-File -FilePath $schemaToc -Encoding utf8
$schemaTocExit = $LASTEXITCODE

if ($fullTocExit -ne 0 -or $schemaTocExit -ne 0) {
    throw "Error en pg_restore --list: FullTocExit=$fullTocExit, SchemaTocExit=$schemaTocExit"
}
Write-Host "      [OK] pg_restore --list exitoso para ambos archivos (Exit Code 0)." -ForegroundColor Green

# 4. Calculo Criptografico SHA-256
Write-Host "[4/4] Calculando Hashes SHA-256..." -ForegroundColor Yellow
$fullHash = (Get-FileHash -Path $fullFile -Algorithm SHA256).Hash.ToLower()
$schemaHash = (Get-FileHash -Path $schemaFile -Algorithm SHA256).Hash.ToLower()

"$fullHash  $([System.IO.Path]::GetFileName($fullFile))" | Set-Content -Path "$fullFile.sha256" -Encoding Ascii
"$schemaHash  $([System.IO.Path]::GetFileName($schemaFile))" | Set-Content -Path "$schemaFile.sha256" -Encoding Ascii

Write-Host "      [OK] Hashes generados y registrados." -ForegroundColor Green

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " RESUMEN DE ARTEFACTOS GENERADOS                                " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

$fullItem = Get-Item $fullFile
$schemaItem = Get-Item $schemaFile

$fullKb = [Math]::Round($fullItem.Length / 1024, 2)
$schemaKb = [Math]::Round($schemaItem.Length / 1024, 2)

$fullTocCount = (Get-Content $fullToc | Where-Object { $_ -notmatch '^;' }).Count
$schemaTocCount = (Get-Content $schemaToc | Where-Object { $_ -notmatch '^;' }).Count

Write-Host "FULL DUMP:" -ForegroundColor Green
Write-Host "  Nombre: $($fullItem.Name)"
Write-Host "  Tamano: $($fullItem.Length) bytes ($fullKb KB)"
Write-Host "  SHA256: $fullHash"
Write-Host "  TOC Objetos: $fullTocCount"

Write-Host "`nSCHEMA DUMP:" -ForegroundColor Green
Write-Host "  Nombre: $($schemaItem.Name)"
Write-Host "  Tamano: $($schemaItem.Length) bytes ($schemaKb KB)"
Write-Host "  SHA256: $schemaHash"
Write-Host "  TOC Objetos: $schemaTocCount"
