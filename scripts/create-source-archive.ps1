[CmdletBinding()]
param(
    [string]$ArchiveName
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$artifacts = Join-Path $repoRoot 'artifacts'
$repoRootUri = [System.Uri]::new(
    $repoRoot.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
)

function Get-RelativeProjectPath([string]$FullName) {
    $relativeUri = $repoRootUri.MakeRelativeUri([System.Uri]::new($FullName))
    return [System.Uri]::UnescapeDataString($relativeUri.ToString()).Replace('/', [System.IO.Path]::DirectorySeparatorChar)
}

if ([string]::IsNullOrWhiteSpace($ArchiveName)) {
    $ArchiveName = 'worksync-ai-phase-2-1-1-source-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip'
}

if ($ArchiveName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$') {
    throw 'ArchiveName must be a simple .zip filename without path segments.'
}

New-Item -ItemType Directory -Path $artifacts -Force | Out-Null
$archivePath = Join-Path $artifacts $ArchiveName
if (Test-Path -LiteralPath $archivePath) {
    throw 'The output archive already exists; choose another name to avoid overwriting it.'
}

$stageName = '.archive-stage-' + [Guid]::NewGuid().ToString('N')
$stage = Join-Path $artifacts $stageName
$stageResolved = [System.IO.Path]::GetFullPath($stage)
$artifactRootResolved = [System.IO.Path]::GetFullPath($artifacts).TrimEnd('\') + '\'
if (-not $stageResolved.StartsWith($artifactRootResolved, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'The archive staging path is outside the artifacts directory.'
}

$forbiddenSegments = @(
    '.git', 'node_modules', 'dist', 'build', 'coverage', '.nyc_output', '.vite', '.cache',
    '.turbo', 'logs', 'tmp', 'temp', 'artifacts', 'WorkSync_AI_Walkthrough'
)
$sourceRoots = @('client', 'server', 'scripts')
$rootFiles = @(
    '.gitignore', '.prettierignore', '.prettierrc.json', 'package.json', 'package-lock.json',
    'README.md'
)
$rootFiles += Get-ChildItem -LiteralPath $repoRoot -File -Filter 'PHASE_*.md' | ForEach-Object Name

try {
    New-Item -ItemType Directory -Path $stage | Out-Null
    $sourceFiles = [System.Collections.Generic.List[System.IO.FileInfo]]::new()
    foreach ($rootFile in $rootFiles | Select-Object -Unique) {
        $path = Join-Path $repoRoot $rootFile
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            $sourceFiles.Add((Get-Item -LiteralPath $path))
        }
    }

    foreach ($sourceRoot in $sourceRoots) {
        $rootPath = Join-Path $repoRoot $sourceRoot
        if (-not (Test-Path -LiteralPath $rootPath -PathType Container)) { continue }
        foreach ($file in Get-ChildItem -LiteralPath $rootPath -File -Recurse -Force) {
            $relativePath = (Get-RelativeProjectPath $file.FullName).Replace('\', '/')
            $segments = $relativePath.Split('/')
            if ($segments | Where-Object { $forbiddenSegments -contains $_ }) { continue }
            if ($file.Name -match '^\.env(?:\..*)?$' -and $file.Name -ne '.env.example') { continue }
            if ($file.Extension -match '^\.(zip|webm|log|tmp|temp|bak|orig)$') { continue }
            if ($relativePath -in @('record-walkthrough.mjs', 'Record-WorkSync.ps1')) { continue }
            $sourceFiles.Add($file)
        }
    }

    foreach ($file in $sourceFiles) {
        $relativePath = Get-RelativeProjectPath $file.FullName
        $destination = Join-Path $stage $relativePath
        $destinationDirectory = Split-Path -Parent $destination
        New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $destination
    }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $stageUri = [System.Uri]::new($stageResolved.TrimEnd('\') + '\')
    $zip = [System.IO.Compression.ZipFile]::Open(
        $archivePath,
        [System.IO.Compression.ZipArchiveMode]::Create
    )
    try {
        foreach ($file in Get-ChildItem -LiteralPath $stage -File -Recurse) {
            $entryUri = $stageUri.MakeRelativeUri([System.Uri]::new($file.FullName))
            $entryName = [System.Uri]::UnescapeDataString($entryUri.ToString()).Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,
                $file.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $zip.Dispose()
    }

    $zip = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        $entries = @($zip.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
        $forbiddenEntryPattern = '(^|/)(\.git|node_modules|dist|build|coverage|\.nyc_output|\.vite|\.cache|\.turbo|logs|tmp|temp|artifacts|WorkSync_AI_Walkthrough)(/|$)|(^|/)\.env($|\.(?!example$))|\.(zip|webm|log|tmp|temp|bak|orig)$|(^|/)(record-walkthrough\.mjs|Record-WorkSync\.ps1)$'
        $unsafeEntries = @($entries | Where-Object { $_ -match $forbiddenEntryPattern })
        if ($unsafeEntries.Count -gt 0) {
            throw 'Archive verification found a forbidden path or file type.'
        }
    } finally {
        $zip.Dispose()
    }

    $archiveInfo = Get-Item -LiteralPath $archivePath
    Write-Output "Created and verified source archive: artifacts/$ArchiveName ($($sourceFiles.Count) files, $($archiveInfo.Length) bytes)."
} catch {
    if (Test-Path -LiteralPath $archivePath) {
        $archiveResolved = [System.IO.Path]::GetFullPath($archivePath)
        if ($archiveResolved.StartsWith($artifactRootResolved, [System.StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $archiveResolved -Force
        }
    }
    throw
} finally {
    if (Test-Path -LiteralPath $stageResolved) {
        Remove-Item -LiteralPath $stageResolved -Recurse -Force
    }
}
