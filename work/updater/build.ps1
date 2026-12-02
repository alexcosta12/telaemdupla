$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$archive = Join-Path $project 'outputs/TelaEmDupla-Windows-x64.zip'
$program = Join-Path $project 'outputs/TelaEmDupla-Atualizador.exe'
$release = Join-Path $PSScriptRoot 'release.txt'
$metadata = Join-Path $PSScriptRoot 'version.cs'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    $lines = @()
    foreach ($entryName in 'TelaEmDuplaNative/TelaEmDuplaCapture.exe','TelaEmDupla.plugin.js') {
        $entry = $zip.GetEntry($entryName)
        if (!$entry) { throw "Arquivo ausente no pacote: $entryName" }
        $stream = $entry.Open()
        try { $lines += (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
        finally { $stream.Dispose() }
    }
    $reader = [IO.StreamReader]::new($zip.GetEntry('TelaEmDupla.plugin.js').Open())
    try { $versionMatch = [regex]::Match($reader.ReadToEnd(), '(?m)^\s*\*\s+@version\s+(\d+\.\d+\.\d+)\s*$') }
    finally { $reader.Dispose() }
    if (!$versionMatch.Success) { throw 'Versão do plugin ausente.' }
    $version = $versionMatch.Groups[1].Value
    [IO.File]::WriteAllLines($release, (@($version) + $lines),[Text.Encoding]::ASCII)
    [IO.File]::WriteAllText($metadata, ('[assembly:System.Reflection.AssemblyVersion("{0}.0")]' -f $version))
} finally { $zip.Dispose() }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$refs = @('/r:System.IO.Compression.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
$resources = @("/resource:$archive,release.zip","/resource:$release,release.txt")
& $compiler /nologo /optimize+ /platform:x64 /target:winexe /codepage:65001 "/out:$program" @refs @resources (Join-Path $PSScriptRoot 'Update.cs') (Join-Path $PSScriptRoot 'Window.cs') $metadata
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o atualizador.' }
