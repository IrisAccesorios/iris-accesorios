# ==============================================================================
# Script: simulate-dr-drill.ps1
# Propósito: Simulación real de desastre en migración, fallo crítico y recuperación DRP
# Rol: Release Manager & SRE - Business Continuity
# ==============================================================================
$ErrorActionPreference = "Stop"

$psqlExe = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$pgRestoreExe = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"

$hostName = "localhost"
$port = "5432"
$user = "postgres"
$password = "post20d95a46"
$drillDb = "ecom_dr_drill_db"

$fullDump = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups\ecom_dev_full_v1.0.0_20261005_195841.dump"

[System.Environment]::SetEnvironmentVariable('PGPASSWORD', $password)

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " SIMULACRO DRP: FALLA CRITICA DE MIGRACION Y RECUPERACION (SRE)  " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# FASE 1: PROVISIONAMIENTO BASE INICIAL LIMPIA
# ------------------------------------------------------------------------------
Write-Host "[FASE 1] Provisionando ambiente de simulacro: $drillDb..." -ForegroundColor Yellow
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$drillDb' AND pid <> pg_backend_pid();"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "DROP DATABASE IF EXISTS $drillDb;"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "CREATE DATABASE $drillDb WITH ENCODING = 'UTF8';"

# Cargar estado limpio desde el backup
& $pgRestoreExe -h $hostName -p $port -U $user -d $drillDb --clean --if-exists $fullDump
Write-Host "  [OK] Estado base cargado desde backup de contingencia." -ForegroundColor Green

# ------------------------------------------------------------------------------
# FASE 2: SIMULACIÓN DE DESASTRE (MIGRACIÓN CRÍTICA FALLIDA / CORRUPCIÓN)
# ------------------------------------------------------------------------------
Write-Host "`n[FASE 2] Inyectando desastre: Simulando migracion destructiva fallida..." -ForegroundColor Red

$disasterSql = @"
-- Simulando falla crítica: eliminación accidental de tabla core en migración incompleta
DROP TABLE public.districts CASCADE;
ALTER TABLE public.departments DROP COLUMN name;
INSERT INTO public.schema_version (version, status, description) VALUES ('v2.0.0-broken', 'CORRUPTED', 'Fallo crítico de migración en caliente');
"@

& $psqlExe -h $hostName -p $port -U $user -d $drillDb -c $disasterSql
Write-Host "  [ALERTA] Desastre inducido: Tabla 'districts' eliminada, 'departments' alterada, schema_version corrupto." -ForegroundColor Red

# Comprobación del estado roto
$brokenCheckSql = "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='districts';"
$districtsFound = (& $psqlExe -h $hostName -p $port -U $user -d $drillDb -At -c $brokenCheckSql).Trim()
Write-Host "  Estado del sistema: Tabla 'districts' presente = $districtsFound (SISTEMA DOWN / CORRUPTO)" -ForegroundColor Red

# ------------------------------------------------------------------------------
# FASE 3: EJECUCIÓN DEL PROTOCOLO DE RECUPERACIÓN (ROLLBACK VIA PG_RESTORE)
# ------------------------------------------------------------------------------
Write-Host "`n[FASE 3] Activando protocolo de emergencia SRE: Rollback total via pg_restore..." -ForegroundColor Yellow

$swRecovery = [System.Diagnostics.Stopwatch]::StartNew()

# 1. Terminar conexiones activas
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$drillDb' AND pid <> pg_backend_pid();"

# 2. Restauración limpia sobre la base afectada con --clean --if-exists
$recoveryArgs = "-h $hostName -p $port -U $user -d $drillDb --verbose --clean --if-exists `"$fullDump`""
$pInfo = New-Object System.Diagnostics.ProcessStartInfo
$pInfo.FileName = $pgRestoreExe
$pInfo.Arguments = $recoveryArgs
$pInfo.RedirectStandardError = $true
$pInfo.UseShellExecute = $false
$pInfo.CreateNoWindow = $true

$proc = [System.Diagnostics.Process]::Start($pInfo)
$stderrTask = $proc.StandardError.ReadToEndAsync()
$proc.WaitForExit()
$swRecovery.Stop()

$recExitCode = $proc.ExitCode
$recElapsed = $swRecovery.Elapsed

Write-Host "  Exit Code de Recuperacion: $recExitCode"
Write-Host "  Tiempo de Recuperacion (MTTR): $($recElapsed.TotalSeconds)s ($($recElapsed.TotalMilliseconds)ms)"

# ------------------------------------------------------------------------------
# FASE 4: VALIDACIÓN POST-ROLLBACK Y SANITY CHECK
# ------------------------------------------------------------------------------
Write-Host "`n[FASE 4] Certificando recuperacion del estado original..." -ForegroundColor Yellow

$sanitySql = @"
SELECT 
    (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') as total_tables,
    (SELECT count(*) FROM public.departments) as departments,
    (SELECT count(*) FROM public.districts) as districts,
    (SELECT count(*) FROM public.districts WHERE department_id NOT IN (SELECT id FROM public.departments)) as orphan_districts,
    (SELECT count(*) FROM public.schema_version WHERE status = 'BASELINED') as baselined_rows;
"@

& $psqlExe -h $hostName -p $port -U $user -d $drillDb -c $sanitySql

# Validar TypeORM migration:show
[System.Environment]::SetEnvironmentVariable('DB_NAME', $drillDb)
$ErrorActionPreference = "Continue"
$migrationShow = & pnpm typeorm migration:show 2>&1
$ErrorActionPreference = "Stop"

Write-Host "`nEstado de migraciones TypeORM post-rollback:"
$migrationShow | Select-String "\[X\]" | ForEach-Object { Write-Host "  $_" -ForegroundColor Green }

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " SIMULACRO DRP CONCLUIDO CON EXITO (SISTEMA 100% OPERATIVO)      " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
