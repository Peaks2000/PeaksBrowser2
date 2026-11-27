# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
param(
    [Parameter(Mandatory = $true)][string]$Destination,
    [Parameter(Mandatory = $true)][string]$Extractor
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Set-StrictMode -Version Latest

function Write-SetupLog([string]$Message) {
    if ($env:PEAKSBROWSER2_SETUP_LOG) {
        Add-Content -LiteralPath $env:PEAKSBROWSER2_SETUP_LOG -Value $Message
    }
}

try {
    $path = '/pub/firefox/releases/153.8.0esr/win64/en-US/Firefox%20Setup%20153.8.0esr.exe'
    $servers = @('https://archive.mozilla.org', 'https://ftp.mozilla.org')
    $expected = 'b553c5ef3e47ae11ebc4a088f3375d08377b8a1f44fa262bde9bcb6e2ff717919b976f624d3101385ae40a86c75b984e151bc4e33bca39b39b31767406bbca95'
    $archive = Join-Path $PSScriptRoot 'runtime-upstream.exe'
    $stage = Join-Path $PSScriptRoot 'expanded'
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (!(Test-Path -LiteralPath $curl)) {
        $curl = Join-Path $env:SystemRoot 'Sysnative\curl.exe'
    }
    $downloaded = $false
    foreach ($server in $servers) {
        Write-SetupLog "Downloading Gecko from $server"
        if (Test-Path -LiteralPath $curl) {
            & $curl --fail --location --silent --show-error --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 60 --output $archive "$server$path"
            if ($LASTEXITCODE -eq 0) {
                $downloaded = $true
                break
            }
            Write-SetupLog "Download failed with curl exit $LASTEXITCODE"
        } else {
            try {
                Invoke-WebRequest -UseBasicParsing -Uri "$server$path" -OutFile $archive -TimeoutSec 60
                $downloaded = $true
                break
            } catch {
                Write-SetupLog $_.Exception.Message
            }
        }
    }
    if (!$downloaded) {
        throw 'The runtime archive could not be downloaded from Mozilla.'
    }
    Write-SetupLog 'Verifying the Gecko runtime checksum'
    $sha512 = [System.Security.Cryptography.SHA512]::Create()
    $stream = [System.IO.File]::OpenRead($archive)
    try {
        $actual = [System.BitConverter]::ToString($sha512.ComputeHash($stream)).Replace('-', '')
    } finally {
        $stream.Dispose()
        $sha512.Dispose()
    }
    if ($actual -ne $expected) {
        throw 'The downloaded runtime did not match the release checksum.'
    }

    Write-SetupLog 'Extracting the Gecko runtime'
    & $Extractor x -y -bso0 -bsp0 "-o$stage" $archive 'core\*'
    if ($LASTEXITCODE -ne 0) {
        throw "The runtime could not be extracted (7-Zip exit $LASTEXITCODE)."
    }
    $core = Join-Path $stage 'core'
    foreach ($component in @('firefox.exe', 'xul.dll', 'omni.ja')) {
        if (!(Test-Path -LiteralPath (Join-Path $core $component) -PathType Leaf)) {
            throw "Missing runtime file $component."
        }
    }
    $excluded = @(
        'application.ini', 'browser', 'default-browser-agent.exe', 'desktop-launcher',
        'distribution', 'firefox.VisualElementsManifest.xml', 'maintenanceservice.exe',
        'maintenanceservice_installer.exe', 'precomplete', 'removed-files', 'uninstall',
        'updater.exe', 'updater.ini', 'update-settings.ini'
    )
    $renamed = @{ 'firefox.exe' = 'gecko-runtime.exe'; 'firefox.exe.sig' = 'gecko-runtime.exe.sig' }
    New-Item -Path $Destination -ItemType Directory | Out-Null
    Get-ChildItem -LiteralPath $core | Where-Object { $_.Name -notin $excluded } | ForEach-Object {
        $name = $_.Name
        if ($renamed.ContainsKey($name)) {
            $name = $renamed[$name]
        }
        Move-Item -LiteralPath $_.FullName -Destination (Join-Path $Destination $name)
    }
    Write-SetupLog 'The Gecko runtime is ready'
    exit 0
} catch {
    Write-SetupLog $_.Exception.Message
    [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot 'runtime-failure.txt'), $_.Exception.Message)
    exit 1
}
