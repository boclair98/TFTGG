param([switch]$UseJar, [string]$JavaPath = 'java')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $projectRoot '.local/server.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw '먼저 npm run db:setup으로 개발 DB를 준비하세요.' }
$allowed = @('TFTGG_DB_URL','TFTGG_DB_USERNAME','TFTGG_DB_PASSWORD','TFTGG_INGEST_TOKEN','SERVER_PORT','SERVER_ADDRESS')
foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
    if ($line -match '^([A-Z_]+)=(.*)$' -and $allowed -contains $Matches[1]) {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
    }
}
Push-Location (Join-Path $projectRoot 'services/api')
try {
    if ($UseJar) {
        $jarPath = Join-Path $projectRoot 'services/api/build/libs/api-0.0.1-SNAPSHOT.jar'
        if (-not (Test-Path -LiteralPath $jarPath)) { throw '먼저 서버 bootJar 빌드를 실행하세요.' }
        & $JavaPath -jar $jarPath
    } else { & '.\gradlew.bat' bootRun --no-daemon }
    exit $LASTEXITCODE
} finally { Pop-Location }
