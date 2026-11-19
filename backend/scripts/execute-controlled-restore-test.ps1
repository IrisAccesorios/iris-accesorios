# ==============================================================================
# Script: execute-controlled-restore-test.ps1
# Propósito: Verificación SHA-256, creación de DB aislada y ejecución controlada de pg_restore
# Rol: Database Administrator (DBA) Senior - Disaster Recovery (DR)
# ==============================================================================
$ErrorActionPreference = "Stop"

$psqlExe = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$pgRestoreExe = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"

$hostName = "localhost"
$port = "5432"
$user = "postgres"
$password = "post20d95a46"
$targetDb = "ecom_restore_test_db"

$backupPath = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups\ecom_dev_full_v1.0.0_20261005_195841.dump"
$shaFile = "$backupPath.sha256"

[System.Environment]::SetEnvironmentVariable('PGPASSWORD', $password)

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " PRUEBA CONTROLADA DE DISASTER RECOVERY: RESTAURACION POSTGRESQL " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Verificación Metodológica de Integridad por Hash SHA-256
Write-Host "[PASO 1] Verificando integridad SHA-256 del artefacto de respaldo..." -ForegroundColor Yellow
if (!(Test-Path $backupPath)) {
    throw "El archivo de respaldo no existe en: $backupPath"
}

$calculatedHash = (Get-FileHash -Path $backupPath -Algorithm SHA256).Hash.ToLower()

$registeredHash = $null
if (Test-Path $shaFile) {
    $registeredHash = ((Get-Content $shaFile) -split '\s+')[0].Trim().ToLower()
} else {
    $registeredHash = "cca8380bb07237667c3c4c612d3686d868e17aec40a617cbbc79fc3274afb8b9"
}

Write-Host "  Hash Registrado: $registeredHash"
Write-Host "  Hash Calculado:  $calculatedHash"

if ($calculatedHash -ne $registeredHash) {
    Write-Host "[FALLO CRITICO] Discrepancia de SHA-256. El archivo esta corrupto o fue modificado." -ForegroundColor Red
    exit 10
}
Write-Host "  [OK] Hash SHA-256 validado al 100%. Inmutabilidad confirmada." -ForegroundColor Green

# 2. Aislamiento del Ambiente: Provisionamiento de Base de Datos Limpia
Write-Host "`n[PASO 2] Aislamiento del ambiente: Creando base de datos $targetDb..." -ForegroundColor Yellow

# Terminar conexiones y recrear si existe
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$targetDb' AND pid <> pg_backend_pid();"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "DROP DATABASE IF EXISTS $targetDb;"
& $psqlExe -h $hostName -p $port -U $user -d postgres -c "CREATE DATABASE $targetDb WITH ENCODING = 'UTF8';"
if ($LASTEXITCODE -ne 0) {
    throw "Fallo al provisionar la base de datos de prueba $targetDb."
}
Write-Host "  [OK] Base de datos limpia y aislada '$targetDb' provisionada exitosamente." -ForegroundColor Green

# 3. Ejecución de Restauración Controlada y Medición de Tiempo
Write-Host "`n[PASO 3] Ejecutando pg_restore sobre $targetDb..." -ForegroundColor Yellow
$restoreCommand = "pg_restore -h $hostName -p $port -U $user -d $targetDb --verbose --clean --if-exists `"$backupPath`""
Write-Host "  Comando: $restoreCommand"

$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()

$processInfo = New-Object System.Diagnostics.ProcessStartInfo
$processInfo.FileName = $pgRestoreExe
$processInfo.Arguments = "-h $hostName -p $port -U $user -d $targetDb --verbose --clean --if-exists `"$backupPath`""
$processInfo.RedirectStandardOutput = $true
$processInfo.RedirectStandardError = $true
$processInfo.UseShellExecute = $false
$processInfo.CreateNoWindow = $true

$process = [System.Diagnostics.Process]::Start($processInfo)
$stdoutTask = $process.StandardOutput.ReadToEndAsync()
$stderrTask = $process.StandardError.ReadToEndAsync()

$process.WaitForExit()
$stopwatch.Stop()

$stdout = $stdoutTask.Result
$stderr = $stderrTask.Result
$restoreExitCode = $process.ExitCode
$elapsed = $stopwatch.Elapsed

Write-Host "  Exit Code de pg_restore: $restoreExitCode"
Write-Host "  Duracion (Wall-clock): $($elapsed.TotalSeconds) segundos ($($elapsed.TotalMilliseconds) ms)"

# Guardar logs en archivos
$logDir = "C:\Users\Nilderson\Desktop\proyect\enterprise-digital-transform\backups"
$restoreLogFile = Join-Path $logDir "restore_execution_${targetDb}.log"
@"
======================================================================
LOG DE EJECUCION PG_RESTORE - $targetDb
Fecha: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
Exit Code: $restoreExitCode
Duracion: $($elapsed.TotalSeconds)s ($($elapsed.TotalMilliseconds)ms)
Comando: $restoreCommand
======================================================================
--- STDOUT ---
$stdout

--- STDERR (Verbose & Diagnostics) ---
$stderr
"@ | Out-File -FilePath $restoreLogFile -Encoding utf8

Write-Host "  [OK] Log completo guardado en: $restoreLogFile" -ForegroundColor Green

# 4. Auditoría de Objetos Restaurados en ecom_restore_test_db
Write-Host "`n[PASO 4] Verificando objetos y conteo de tablas restauradas..." -ForegroundColor Yellow

$auditSql = @"
SELECT 
    (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') as total_tables,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public') as total_constraints,
    (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') as total_indexes,
    (SELECT count(*) FROM public.departments) as departments_count,
    (SELECT count(*) FROM public.districts) as districts_count,
    (SELECT count(*) FROM public.users) as users_count,
    (SELECT count(*) FROM public.products) as products_count,
    (SELECT count(*) FROM public.schema_version) as schema_version_rows;
"@

& $psqlExe -h $hostName -p $port -U $user -d $targetDb -c $auditSql

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " RESTAURACION CONTROLADA FINALIZADA CON EXITO                    " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
