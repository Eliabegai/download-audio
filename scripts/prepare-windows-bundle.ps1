# Monta o runtime portátil empacotado pelo instalador do Tauri:
# Python embeddable + yt-dlp, FFmpeg e Node.js, além dos scripts em src/.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Resources = Join-Path $RepoRoot "apps\desktop\src-tauri\resources"
$SrcOut = Join-Path $Resources "src"
$PythonDir = Join-Path $Resources "python"
$BinDir = Join-Path $Resources "bin"
$Cache = Join-Path $env:TEMP "downloader-pro-bundle"

$PythonZipUrl = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip"
$PythonZipHash = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"
$PipWheelUrl = "https://files.pythonhosted.org/packages/ef/7d/500c9ad20238fcfcb4cb9243eede163594d7020ce87bd9610c9e02771876/pip-24.3.1-py3-none-any.whl"
$PipWheelHash = "3790624780082365f47549d032f3770eeb2b1e8bd1f7b2e02dace1afa361b4ed"
$FfmpegZipUrl = "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-12-14-12-45/ffmpeg-N-129980-g60a52807d7-win64-gpl.zip"
$FfmpegZipHash = "c161229e3f27315f0749fb5e88ecf9f7773c713cf3c62a8228e56e57c75707c0"
$NodeZipUrl = "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip"
$NodeZipHash = "55b639295920b219bb2acbcfa00f90393a2789095b7323f79475c9f34795f217"

function Get-Sha256($Path) {
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $stream = $null
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        $hash = $sha256.ComputeHash($stream)
        return [System.BitConverter]::ToString($hash).Replace("-", "").ToLowerInvariant()
    } finally {
        if ($null -ne $stream) { $stream.Dispose() }
        $sha256.Dispose()
    }
}

function Get-File($Url, $Destination, $ExpectedHash) {
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        try {
            if (-not (Test-Path $Destination)) {
                Write-Host "Baixando $Url"
                $headers = @{ "User-Agent" = "Downloader-Pro" }
                Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing -Headers $headers -TimeoutSec 900
            }

            $actualHash = Get-Sha256 $Destination
            if ($actualHash -eq $ExpectedHash) { return }
        } catch {
            if ($attempt -eq 2) { throw }
        }
        Remove-Item -Force $Destination -ErrorAction SilentlyContinue
    }

    throw "Checksum SHA-256 inválido para $Destination"
}

New-Item -ItemType Directory -Force -Path $SrcOut, $PythonDir, $BinDir, $Cache | Out-Null

Write-Host "Copiando scripts Python"
Get-ChildItem (Join-Path $RepoRoot "src") -Filter "*.py" | Copy-Item -Destination $SrcOut -Force

$PythonExe = Join-Path $PythonDir "python.exe"
$Stamp = Join-Path $PythonDir ".bundle-stamp"
$RequirementsLock = Join-Path $RepoRoot "requirements.windows.lock"
$ReqHash = Get-Sha256 $RequirementsLock
$PinHash = "$PythonZipHash|$PipWheelHash|$FfmpegZipHash|$NodeZipHash"
$StampHash = "$ReqHash|$PinHash"
function Read-Stamp($Path) {
    if (-not (Test-Path $Path)) { return "" }
    $content = Get-Content $Path -Raw
    if ($null -eq $content) { return "" }
    return $content.Trim()
}

$RuntimeStamp = Join-Path $Resources ".runtime-pins"
$runtimeStampValue = Read-Stamp $RuntimeStamp
$bundleStampValue = Read-Stamp $Stamp
if ($runtimeStampValue -ne $PinHash -or $bundleStampValue -ne $StampHash) {
    Remove-Item -Recurse -Force $PythonDir, $BinDir -ErrorAction SilentlyContinue
    Remove-Item -Force $Stamp, $RuntimeStamp -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Force -Path $PythonDir, $BinDir | Out-Null

if (-not (Test-Path $PythonExe)) {
    $zip = Join-Path $Cache "python-embed-$PythonZipHash.zip"
    Get-File $PythonZipUrl $zip $PythonZipHash
    Write-Host "Extraindo Python"
    # O Expand-Archive falha nos ZIPs do runtime no runner Windows hospedado; use o tar incluído.
    tar -xf $zip -C $PythonDir
    if ($LASTEXITCODE -ne 0) { throw "Extração do Python falhou ($LASTEXITCODE)" }
}

$Pth = Get-ChildItem $PythonDir -Filter "python*._pth" | Select-Object -First 1
if (-not $Pth) { throw "python*._pth não encontrado em $PythonDir" }
$pthLines = @(Get-Content $Pth.FullName | ForEach-Object { $_ -replace '^\s*#\s*import site\s*$', 'import site' })
if ($pthLines -notcontains "Lib\site-packages") { $pthLines += "Lib\site-packages" }
if ($pthLines -notcontains "import site") { $pthLines += "import site" }
if ($pthLines -notcontains "..\src") { $pthLines += "..\src" }
Set-Content -Path $Pth.FullName -Value $pthLines -Encoding ascii

$NeedsPip = (Read-Stamp $Stamp) -ne $StampHash
if ($NeedsPip) {
    $pipWheel = Join-Path $Cache "pip-24.3.1-py3-none-any.whl"
    Get-File $PipWheelUrl $pipWheel $PipWheelHash
    Write-Host "Instalando pip e dependências"
    $env:PIP_BOOTSTRAP_WHEEL = $pipWheel
    & $PythonExe -c "import os, runpy, sys; sys.path.insert(0, os.environ['PIP_BOOTSTRAP_WHEEL']); runpy.run_module('pip', run_name='__main__')" install --no-index $pipWheel
    if ($LASTEXITCODE -ne 0) { throw "pip bootstrap falhou ($LASTEXITCODE)" }
    & $PythonExe -m pip install --require-hashes -r $RequirementsLock
    if ($LASTEXITCODE -ne 0) { throw "pip install falhou ($LASTEXITCODE)" }
    Set-Content -Path $Stamp -Value $StampHash -Encoding ascii
}

$Ffmpeg = Join-Path $BinDir "ffmpeg.exe"
$Ffprobe = Join-Path $BinDir "ffprobe.exe"
if (-not (Test-Path $Ffmpeg) -or -not (Test-Path $Ffprobe)) {
    $zip = Join-Path $Cache "ffmpeg-$FfmpegZipHash.zip"
    Get-File $FfmpegZipUrl $zip $FfmpegZipHash
    $extract = Join-Path $Cache "ffmpeg"
    if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
    New-Item -ItemType Directory -Force -Path $extract | Out-Null
    Write-Host "Extraindo FFmpeg"
    # Expand-Archive failed on the hosted Windows runner; use its bundled tar instead.
    tar -xf $zip -C $extract
    if ($LASTEXITCODE -ne 0) { throw "Extração do FFmpeg falhou ($LASTEXITCODE)" }
    Copy-Item (Get-ChildItem $extract -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1).FullName $Ffmpeg -Force
    Copy-Item (Get-ChildItem $extract -Recurse -Filter "ffprobe.exe" | Select-Object -First 1).FullName $Ffprobe -Force
}

$Node = Join-Path $BinDir "node.exe"
if (-not (Test-Path $Node)) {
    $zip = Join-Path $Cache "node-$NodeZipHash.zip"
    Get-File $NodeZipUrl $zip $NodeZipHash
    $extract = Join-Path $Cache "node"
    if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
    New-Item -ItemType Directory -Force -Path $extract | Out-Null
    Write-Host "Extraindo Node.js"
    tar -xf $zip -C $extract
    if ($LASTEXITCODE -ne 0) { throw "Extração do Node.js falhou ($LASTEXITCODE)" }
    Copy-Item (Get-ChildItem $extract -Recurse -Filter "node.exe" | Select-Object -First 1).FullName $Node -Force
}

& $PythonExe -c "import yt_dlp; print('yt-dlp', yt_dlp.version.__version__)"
if ($LASTEXITCODE -ne 0) { throw "yt-dlp não importou no Python portátil" }

Set-Content -Path $RuntimeStamp -Value $PinHash -Encoding ascii
Write-Host "Runtime portátil pronto em $Resources"
