# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
param(
    [Parameter(Mandatory = $true)][string]$Destination,
    [Parameter(Mandatory = $true)][string]$Extractor
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

try {
    $url = 'https://archive.mozilla.org/pub/firefox/releases/153.8.0esr/win64/en-US/Firefox%20Setup%20153.8.0esr.exe'
    $expected = 'b553c5ef3e47ae11ebc4a088f3375d08377b8a1f44fa262bde9bcb6e2ff717919b976f624d3101385ae40a86c75b984e151bc4e33bca39b39b31767406bbca95'
    $archive = Join-Path $PSScriptRoot 'runtime-upstream.exe'
    $stage = Join-Path $PSScriptRoot 'expanded'
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 180
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA512).Hash -ne $expected) {
        throw 'The downloaded runtime did not match the release checksum.'
    }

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
    exit 0
} catch {
    [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot 'runtime-failure.txt'), $_.Exception.Message)
    exit 1
}
