param(
    [ValidateSet('win-x64', 'win-arm64')]
    [string]$Runtime = 'win-x64',
    [switch]$SkipWebBuild
)

$ErrorActionPreference = 'Stop'

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$windowsDirectory = Split-Path -Parent $scriptDirectory
$projectDirectory = Split-Path -Parent $windowsDirectory
$buildDirectory = Join-Path $windowsDirectory 'build'
$publishDirectory = Join-Path $buildDirectory "GrafiX-$Runtime"
$archivePath = Join-Path $buildDirectory "GrafiX-$Runtime.zip"
# The asset name the in-app updater looks for on the GitHub release.
$releaseExecutableName = if ($Runtime -eq 'win-arm64') { 'GrafiX-arm64.exe' } else { 'GrafiX.exe' }
$releaseExecutable = Join-Path $buildDirectory $releaseExecutableName

# One version for every build: package.json. The release tag must be v<version>.
$version = (Get-Content -Raw -LiteralPath (Join-Path $projectDirectory 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw "package.json version '$version' must look like 1.2.3."
}

Push-Location $projectDirectory
try {
    if (-not $SkipWebBuild) {
        & npm run build:web
        if ($LASTEXITCODE -ne 0) {
            throw "Web build failed with exit code $LASTEXITCODE."
        }
    }

    if (Test-Path -LiteralPath $publishDirectory) {
        Remove-Item -LiteralPath $publishDirectory -Recurse -Force
    }
    & dotnet publish (Join-Path $windowsDirectory 'GrafiX.csproj') `
        --configuration Release `
        --runtime $Runtime `
        --self-contained true `
        --output $publishDirectory `
        "-p:Version=$version"
    if ($LASTEXITCODE -ne 0) {
        throw "Windows build failed with exit code $LASTEXITCODE."
    }

    # GrafiX.exe carries the interface inside and runs without the other files.
    Copy-Item -LiteralPath (Join-Path $publishDirectory 'GrafiX.exe') -Destination $releaseExecutable -Force

    if (Test-Path -LiteralPath $archivePath) {
        Remove-Item -LiteralPath $archivePath -Force
    }
    Compress-Archive -Path (Join-Path $publishDirectory '*') `
        -DestinationPath $archivePath `
        -CompressionLevel Optimal

    # Inno Setup installs per machine or, without administrator rights, per user.
    $innoSetupCandidates = @(
        'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
        'C:\Program Files\Inno Setup 6\ISCC.exe'
    )
    if ($env:LOCALAPPDATA) {
        $innoSetupCandidates += Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'
    }
    $isccOnPath = Get-Command 'ISCC.exe' -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($isccOnPath) {
        $innoSetupCandidates += $isccOnPath.Source
    }
    $innoSetup = $innoSetupCandidates |
        Where-Object { Test-Path -LiteralPath $_ } |
        Select-Object -First 1
    if ($innoSetup) {
        & $innoSetup "/DAppVersion=$version" (Join-Path $windowsDirectory 'installer\GrafiX.iss')
        if ($LASTEXITCODE -ne 0) {
            throw "Installer build failed with exit code $LASTEXITCODE."
        }
    }
}
finally {
    Pop-Location
}

Write-Output "Version: $version (release tag v$version)"
Write-Output "Program: $releaseExecutable"
Write-Output "Archive: $archivePath"
if (-not $innoSetup) {
    Write-Output "Inno Setup 6 was not found; portable ZIP was created without Setup.exe."
}
Write-Output "Upload $releaseExecutableName to the GitHub release so the in-app updater finds it."
