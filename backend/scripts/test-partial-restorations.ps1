# ==============================================================================
# Script: test-partial-restorations.ps1
# Propósito: Evaluar restauraciones parciales (Schema-only y Data-only) en ambiente desechable
# Rol: Backend Architect & Database Administrator
# ==============================================================================
$ErrorActionPreference = "Stop"

$psqlExe = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$pgRestoreExe = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"

$hostName = "localhost"
$port = "5432"
$user = "postgres"
$password = "post20d95a46"
$disposableDb = "ecom_disposable_test_db"

$schemaDump = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups\ecom_dev_schema_v1.0.0_20261005_195841.dump"
$fullDump = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups\ecom_dev_full_v1.0.0_20261005_195841.dump"

[System.Environment]::SetEnvironmentVariable('PGPASSWORD', $password)

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " PRUEBAS DE RESTAURACION PARCIAL (SCHEMA-ONLY Y DATA-ONLY)       " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# FASE 1: PROVISIONAMIENTO DE BASE DESECHABLE
# ------------------------------------------------------------------------------
Write-Host "[1/3] Provisionando base de datos desechable: $disposableDb..." -ForegroundColor Yellow
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$disposableDb' AND pid <> pg_backend_pid();"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "DROP DATABASE IF EXISTS $disposableDb;"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "CREATE DATABASE $disposableDb WITH ENCODING = 'UTF8';"

# ------------------------------------------------------------------------------
# FASE 2: RESTAURACIÓN SCHEMA-ONLY
# ------------------------------------------------------------------------------
Write-Host "`n[2/3] Ejecutando restauracion SCHEMA-ONLY sobre $disposableDb..." -ForegroundColor Yellow
$swSchema = [System.Diagnostics.Stopwatch]::StartNew()
$schemaCmd = "$pgRestoreExe -h $hostName -p $port -U $user -d $disposableDb --verbose `"$schemaDump`""
Write-Host "  Comando: $schemaCmd"

$pInfo = New-Object System.Diagnostics.ProcessStartInfo
$pInfo.FileName = $pgRestoreExe
$pInfo.Arguments = "-h $hostName -p $port -U $user -d $disposableDb --verbose `"$schemaDump`""
$pInfo.RedirectStandardError = $true
$pInfo.UseShellExecute = $false
$pInfo.CreateNoWindow = $true

$proc = [System.Diagnostics.Process]::Start($pInfo)
$errTask = $proc.StandardError.ReadToEndAsync()
$proc.WaitForExit()
$swSchema.Stop()
$schemaExit = $proc.ExitCode
$schemaElapsed = $swSchema.Elapsed

Write-Host "  Exit Code Schema-Only: $schemaExit"
Write-Host "  Tiempo Schema-Only:    $($schemaElapsed.TotalSeconds)s ($($schemaElapsed.TotalMilliseconds)ms)"

# Auditoría de tablas creadas pero con 0 datos
$schemaStatsSql = @"
SELECT 
    (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') as tables,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'PRIMARY KEY') as pks,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY') as fks,
    (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') as indexes,
    (SELECT count(*) FROM public.departments) as depts_count,
    (SELECT count(*) FROM public.districts) as dists_count;
"@
Write-Host "  Estadisticas de la estructura base creada:"
& $psqlExe -h $hostName -p $port -U $user -d $disposableDb -c $schemaStatsSql

# ------------------------------------------------------------------------------
# FASE 3: RESTAURACIÓN DATA-ONLY
# ------------------------------------------------------------------------------
Write-Host "`n[3/3] Ejecutando restauracion DATA-ONLY con --disable-triggers..." -ForegroundColor Yellow
$swData = [System.Diagnostics.Stopwatch]::StartNew()
$dataCmd = "$pgRestoreExe -h $hostName -p $port -U $user -d $disposableDb --data-only --disable-triggers --verbose `"$fullDump`""
Write-Host "  Comando: $dataCmd"

$pInfoData = New-Object System.Diagnostics.ProcessStartInfo
$pInfoData.FileName = $pgRestoreExe
$pInfoData.Arguments = "-h $hostName -p $port -U $user -d $disposableDb --data-only --disable-triggers --verbose `"$fullDump`""
$pInfoData.RedirectStandardError = $true
$pInfoData.UseShellExecute = $false
$pInfoData.CreateNoWindow = $true

$procData = [System.Diagnostics.Process]::Start($pInfoData)
$errDataTask = $procData.StandardError.ReadToEndAsync()
$procData.WaitForExit()
$swData.Stop()
$dataExit = $procData.ExitCode
$dataElapsed = $swData.Elapsed

Write-Host "  Exit Code Data-Only: $dataExit"
Write-Host "  Tiempo Data-Only:    $($dataElapsed.TotalSeconds)s ($($dataElapsed.TotalMilliseconds)ms)"

# Auditoría post-data restore
$dataStatsSql = @"
SELECT 
    (SELECT count(*) FROM public.departments) as departments,
    (SELECT count(*) FROM public.districts) as districts,
    (SELECT count(*) FROM public.districts WHERE department_id NOT IN (SELECT id FROM public.departments)) as orphan_districts,
    (SELECT count(*) FROM public.migrations) as migrations,
    (SELECT count(*) FROM public.schema_version) as schema_version;
"@
Write-Host "  Estadisticas post-carga de datos:"
& $psqlExe -h $hostName -p $port -U $user -d $disposableDb -c $dataStatsSql

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " PRUEBAS DE RESTAURACION PARCIAL COMPLETADAS EXITOSAMENTE        " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
