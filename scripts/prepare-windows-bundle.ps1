# Monta o runtime portátil empacotado pelo instalador do Tauri:
# Python embeddable + yt-dlp, FFmpeg e Node.js, além dos scripts em src/.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Resources = Join-Path $RepoRoot "apps\desktop\src-tauri\resources"
$SrcOut = Join-Path $Resources "src"
$PythonDir = Join-Path $Resources "python"
$BinDir = Join-Path $Resources "bin"
$Cache = Join-Path $env:TEMP "downloader-pro-bundle"

$PythonZipUrl = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip"
$PythonZipHash = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"
$GetPipUrl = "https://bootstrap.pypa.io/get-pip.py"
$GetPipHash = "5e94c07a6edd97b0253953e677990add4f01a9ae5a56ee3ff00fbfa17156985f"
$FfmpegZipUrl = "https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/assets/879905419"
$FfmpegZipHash = "d3dc4b2d14b7a84837a22316edf456ff47deb1e35338fe102df6a9af81b9a49d"
$NodeZipUrl = "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip"
$NodeZipHash = "55b639295920b219bb2acbcfa00f90393a2789095b7323f79475c9f34795f217"

function Get-File($Url, $Destination, $ExpectedHash) {
    if (-not (Test-Path $Destination)) {
        Write-Host "Baixando $Url"
        Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing -Headers @{ Accept = "application/octet-stream"; "User-Agent" = "Downloader-Pro" }
    }

    $actualHash = (Get-FileHash -Algorithm SHA256 $Destination).Hash.ToLowerInvariant()
    if ($actualHash -ne $ExpectedHash) {
        throw "Checksum SHA-256 inválido para $Destination: esperado $ExpectedHash, recebido $actualHash"
    }
}

New-Item -ItemType Directory -Force -Path $SrcOut, $PythonDir, $BinDir, $Cache | Out-Null

Write-Host "Copiando scripts Python"
Get-ChildItem (Join-Path $RepoRoot "src") -Filter "*.py" | Copy-Item -Destination $SrcOut -Force

$PythonExe = Join-Path $PythonDir "python.exe"
$Stamp = Join-Path $PythonDir ".bundle-stamp"
$Requirements = Join-Path $RepoRoot "requirements.txt"
$sha = [System.Security.Cryptography.SHA256]::Create()
$ReqHash = [System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($Requirements))).Replace("-", "")

if (-not (Test-Path $PythonExe)) {
    $zip = Join-Path $Cache "python-embed.zip"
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

$NeedsPip = -not (Test-Path $Stamp) -or ((Get-Content $Stamp -Raw).Trim() -ne $ReqHash)
if ($NeedsPip) {
    $getPip = Join-Path $Cache "get-pip.py"
    Get-File $GetPipUrl $getPip $GetPipHash
    Write-Host "Instalando pip e dependências"
    & $PythonExe $getPip
    if ($LASTEXITCODE -ne 0) { throw "get-pip falhou ($LASTEXITCODE)" }
    & $PythonExe -m pip install --upgrade -r $Requirements
    if ($LASTEXITCODE -ne 0) { throw "pip install falhou ($LASTEXITCODE)" }
    Set-Content -Path $Stamp -Value $ReqHash -Encoding ascii
}

$Ffmpeg = Join-Path $BinDir "ffmpeg.exe"
$Ffprobe = Join-Path $BinDir "ffprobe.exe"
if (-not (Test-Path $Ffmpeg) -or -not (Test-Path $Ffprobe)) {
    $zip = Join-Path $Cache "ffmpeg.zip"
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
    $zip = Join-Path $Cache "node.zip"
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

Write-Host "Runtime portátil pronto em $Resources"
