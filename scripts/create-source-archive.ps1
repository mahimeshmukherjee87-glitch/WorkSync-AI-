[CmdletBinding()]
param(
    [string]$ArchiveName
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$artifacts = Join-Path $repoRoot 'artifacts'

if ([string]::IsNullOrWhiteSpace($ArchiveName)) {
    $ArchiveName = 'worksync-ai-source-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip'
}
if ($ArchiveName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$') {
    throw 'ArchiveName must be a simple .zip filename without path segments.'
}

$gitArgs = @('-c', "safe.directory=$repoRoot", '-C', $repoRoot)
$trackedPaths = @(& git @gitArgs ls-tree -r --name-only HEAD)
if ($LASTEXITCODE -ne 0) {
    throw 'Could not inspect committed Git content. Commit the intended source before archiving.'
}
if ($trackedPaths.Count -eq 0) {
    throw 'HEAD has no committed source files to archive.'
}

$forbiddenSegments = @(
    '.git', 'node_modules', 'dist', 'build', 'coverage', '.nyc_output', '.vite', '.cache',
    '.turbo', 'logs', 'tmp', 'temp', 'artifacts', 'screenshots', 'playwright-report',
    'test-results', 'browser-profiles', 'browser-state', 'WorkSync_AI_Walkthrough'
)
$forbiddenExtensions = @(
    '.zip', '.webm', '.mp4', '.mov', '.mkv', '.avi', '.har', '.dump', '.bson', '.sqlite',
    '.sqlite3', '.db', '.pem', '.key', '.p8', '.p12', '.pfx', '.crt', '.cer', '.jks',
    '.keystore', '.log', '.tmp', '.temp', '.bak', '.orig'
)
$unsafePaths = @($trackedPaths | Where-Object {
        $segments = $_ -split '[\\/]'
        $fileName = $segments[-1]
        ($segments | Where-Object { $forbiddenSegments -contains $_ }).Count -gt 0 -or
        ($fileName -match '^\.env(?:\..*)?$' -and $fileName -ne '.env.example') -or
        ([System.IO.Path]::GetExtension($fileName) -in $forbiddenExtensions) -or
        $fileName -in @('credentials.json', 'auth.json', 'storageState.json') -or
        $fileName -match '^(?:storageState|auth-state|browser-state).*\.json$'
    })
if ($unsafePaths.Count -gt 0) {
    throw "HEAD contains prohibited tracked path(s): $($unsafePaths -join ', '). No archive was created."
}

$secretPatterns = @(
    @{ Name = 'MongoDB URI credential'; Pattern = 'mongodb(?:\+srv)?://[^\s/@:]+:[^\s/@]+@' },
    @{ Name = 'GitHub token'; Pattern = '\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b' },
    @{ Name = 'Cloud access key'; Pattern = '\bAKIA[0-9A-Z]{16}\b' },
    @{ Name = 'Private key'; Pattern = '-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----' },
    @{ Name = 'JWT token'; Pattern = '\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b' },
    @{ Name = 'Hardcoded application secret'; Pattern = '\b(?:SMTP_PASS|JWT_ACCESS_SECRET|JWT_REFRESH_SECRET|OTP_HASH_SECRET)\s*[:=]\s*["''](?!test-only[-_ ])[^"'']{8,}["'']' }
)

New-Item -ItemType Directory -Path $artifacts -Force | Out-Null
$archivePath = Join-Path $artifacts $ArchiveName
if (Test-Path -LiteralPath $archivePath) {
    throw 'The output archive already exists; choose another name to avoid overwriting it.'
}

$archiveResolved = [System.IO.Path]::GetFullPath($archivePath)
$artifactsResolved = [System.IO.Path]::GetFullPath($artifacts).TrimEnd('\') + '\'
if (-not $archiveResolved.StartsWith($artifactsResolved, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'The archive output path is outside the ignored artifacts directory.'
}

try {
    $head = (& git @gitArgs rev-parse --verify HEAD).Trim()
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not resolve HEAD.'
    }
    & git @gitArgs archive --format=zip "--output=$archivePath" HEAD
    if ($LASTEXITCODE -ne 0) {
        throw 'Git could not create an archive from HEAD.'
    }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    $findings = [System.Collections.Generic.List[string]]::new()
    $entryCount = $zip.Entries.Count
    try {
        foreach ($entry in $zip.Entries) {
            $entryPath = $entry.FullName.Replace('\\', '/')
            $segments = $entryPath -split '/'
            $fileName = $segments[-1]
            if (($segments | Where-Object { $forbiddenSegments -contains $_ }).Count -gt 0 -or
                ($fileName -match '^\.env(?:\..*)?$' -and $fileName -ne '.env.example') -or
                ([System.IO.Path]::GetExtension($fileName) -in $forbiddenExtensions) -or
                $fileName -in @('credentials.json', 'auth.json', 'storageState.json') -or
                $fileName -match '^(?:storageState|auth-state|browser-state).*\.json$') {
                $findings.Add("${entryPath}: prohibited path or file type")
                continue
            }

            if ($entryPath -notmatch '\.(?:js|jsx|ts|tsx|mjs|cjs|json|md|ya?ml|html|css|txt|ps1|example)$') {
                continue
            }
            $stream = $entry.Open()
            $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::UTF8, $true)
            try {
                $content = $reader.ReadToEnd()
            } finally {
                $reader.Dispose()
                $stream.Dispose()
            }
            foreach ($pattern in $secretPatterns) {
                if ([System.Text.RegularExpressions.Regex]::IsMatch($content, $pattern.Pattern)) {
                    $findings.Add("${entryPath}: $($pattern.Name)")
                }
            }
        }
    } finally {
        $zip.Dispose()
    }

    if ($findings.Count -gt 0) {
        throw "Source archive security scan failed. Paths and categories only:`n$($findings -join "`n")"
    }
    $archiveInfo = Get-Item -LiteralPath $archivePath
    Write-Output "Created and verified source archive from HEAD ${head}: artifacts/$ArchiveName ($entryCount committed files, $($archiveInfo.Length) bytes)."
} catch {
    if (Test-Path -LiteralPath $archiveResolved) {
        Remove-Item -LiteralPath $archiveResolved -Force
    }
    throw
}
