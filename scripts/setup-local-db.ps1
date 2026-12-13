param([int]$Port = 55432)
$ErrorActionPreference = 'Stop'
if ($Port -lt 1024 -or $Port -gt 65535) { throw '개발 DB 포트는 1024~65535 범위여야 합니다.' }
$projectRoot = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $projectRoot '.local'
$toolsRoot = Join-Path $localRoot 'tools'
$coreRoot = Join-Path $toolsRoot 'postgresql-core'
$pgRoot = Join-Path $coreRoot 'pgsql'
$pgBin = Join-Path $pgRoot 'bin'
$dataRoot = Join-Path $localRoot 'postgres-data'
$envPath = Join-Path $localRoot 'server.env'
New-Item -ItemType Directory -Force -Path $localRoot, $toolsRoot | Out-Null

# Version pinned to the EDB binary archive listed on PostgreSQL's official Windows download page.
$archiveName = 'postgresql-17.12-3-windows-x64-binaries.zip'
$archivePath = Join-Path $toolsRoot $archiveName
$archiveUrl = "https://get.enterprisedb.com/postgresql/$archiveName"
if (-not (Test-Path -LiteralPath (Join-Path $pgBin 'initdb.exe'))) {
    $checksum = (Invoke-WebRequest -UseBasicParsing -Uri "$archiveUrl.sha256").Content
    $expected = [regex]::Match([string]$checksum, '[A-Fa-f0-9]{64}').Value.ToLowerInvariant()
    if ($expected.Length -ne 64) { throw '공식 다운로드의 SHA-256을 확인할 수 없습니다.' }
    if (-not (Test-Path -LiteralPath $archivePath)) {
        Write-Host '공식 PostgreSQL 개발용 바이너리를 다운로드합니다.'
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -Uri $archiveUrl -OutFile $archivePath
    }
    if ((Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
        throw 'PostgreSQL 아카이브의 SHA-256이 다릅니다. 다운로드 파일을 확인하세요.'
    }
    # The archive also contains pgAdmin/StackBuilder. A local development server needs only these directories.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    New-Item -ItemType Directory -Force -Path $coreRoot | Out-Null
    $coreAbsolute = [System.IO.Path]::GetFullPath($coreRoot) + [System.IO.Path]::DirectorySeparatorChar
    $zip = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName -notmatch '^pgsql/(bin|lib|share)/' -or $entry.FullName.EndsWith('/')) { continue }
            $destination = [System.IO.Path]::GetFullPath((Join-Path $coreRoot $entry.FullName))
            if (-not $destination.StartsWith($coreAbsolute, [StringComparison]::OrdinalIgnoreCase)) { throw '아카이브 경로가 개발 도구 디렉터리를 벗어납니다.' }
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $true)
        }
    } finally { $zip.Dispose() }
}

if (-not (Test-Path -LiteralPath $envPath)) {
    if (Test-Path -LiteralPath (Join-Path $dataRoot 'PG_VERSION')) { throw '기존 DB의 server.env가 없습니다. 새 비밀번호로 덮어쓰지 않습니다.' }
    $passwordBytes = New-Object byte[] 32
    $tokenBytes = New-Object byte[] 32
    $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($passwordBytes); $random.GetBytes($tokenBytes) } finally { $random.Dispose() }
    $passwordValue = [BitConverter]::ToString($passwordBytes).Replace('-', '').ToLowerInvariant()
    $ingestValue = [BitConverter]::ToString($tokenBytes).Replace('-', '').ToLowerInvariant()
    $envLines = @(
        "TFTGG_DB_URL=jdbc:postgresql://127.0.0.1:$Port/tftgg",
        'TFTGG_DB_USERNAME=tftgg',
        "TFTGG_DB_PASSWORD=$passwordValue",
        "TFTGG_INGEST_TOKEN=$ingestValue",
        'SERVER_ADDRESS=127.0.0.1',
        'SERVER_PORT=8080'
    )
    [System.IO.File]::WriteAllLines($envPath, $envLines, [System.Text.UTF8Encoding]::new($false))
}
$config = @{}
foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
    if ($line -match '^([A-Z_]+)=(.*)$') { $config[$Matches[1]] = $Matches[2] }
}
if ($config.TFTGG_DB_URL -ne "jdbc:postgresql://127.0.0.1:$Port/tftgg") { throw '설정된 DB 주소와 포트가 다릅니다. server.env의 기존 설정을 확인하세요.' }
if (-not $config.TFTGG_DB_PASSWORD -or -not $config.TFTGG_DB_USERNAME) { throw '개발 DB 자격 증명 설정이 없습니다.' }

if (-not (Test-Path -LiteralPath (Join-Path $dataRoot 'PG_VERSION'))) {
    $pwPath = Join-Path $localRoot 'initdb-password.tmp'
    [System.IO.File]::WriteAllText($pwPath, $config.TFTGG_DB_PASSWORD, [System.Text.UTF8Encoding]::new($false))
    try {
        & (Join-Path $pgBin 'initdb.exe') -D $dataRoot --encoding=UTF8 --locale=C --username=$($config.TFTGG_DB_USERNAME) --pwfile=$pwPath --auth-host=scram-sha-256 --auth-local=scram-sha-256
        if ($LASTEXITCODE -ne 0) { throw '개발 DB 초기화에 실패했습니다.' }
    } finally {
        Remove-Item -LiteralPath $pwPath -Force -ErrorAction SilentlyContinue
    }
}
& (Join-Path $pgBin 'pg_ctl.exe') -D $dataRoot status *> $null
if ($LASTEXITCODE -ne 0) {
    & (Join-Path $pgBin 'pg_ctl.exe') -D $dataRoot -l (Join-Path $localRoot 'postgres.log') -o "-h 127.0.0.1 -p $Port" -w start
    if ($LASTEXITCODE -ne 0) { throw '개발 DB 시작에 실패했습니다. .local/postgres.log를 확인하세요.' }
}
$oldPgPassword = $env:PGPASSWORD
try {
    $env:PGPASSWORD = $config.TFTGG_DB_PASSWORD
    $dbExists = & (Join-Path $pgBin 'psql.exe') -h 127.0.0.1 -p $Port -U $config.TFTGG_DB_USERNAME -d postgres -w -tAc "SELECT 1 FROM pg_database WHERE datname='tftgg'"
    if ($LASTEXITCODE -ne 0) { throw '개발 DB 인증 확인에 실패했습니다.' }
    if ([string]$dbExists -notmatch '1') {
        & (Join-Path $pgBin 'createdb.exe') -h 127.0.0.1 -p $Port -U $config.TFTGG_DB_USERNAME -w tftgg
        if ($LASTEXITCODE -ne 0) { throw 'tftgg 데이터베이스 생성에 실패했습니다.' }
    }
} finally { $env:PGPASSWORD = $oldPgPassword }
Write-Host "PostgreSQL 개발 DB 준비 완료: 127.0.0.1:$Port/tftgg"
Write-Host '비밀 설정은 .local/server.env에 보관했습니다. 앱 설치 파일에는 포함하지 않습니다.'
