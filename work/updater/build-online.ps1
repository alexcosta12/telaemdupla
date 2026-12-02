param([switch]$SomenteLocal)
$ErrorActionPreference='Stop'
$cwdBefore=Get-Location
$project=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
try {
    Set-Location -LiteralPath $project
    $stage = 'work/TelaEmDupla-pacote/TelaEmDuplaNative'
    New-Item -ItemType Directory -Force -Path 'outputs',$stage | Out-Null
    $helper = 'work/native/TelaEmDuplaCapture.exe'
    Copy-Item -LiteralPath $helper -Destination $stage -Force
    $source = (Resolve-Path 'work/dupla-v2.js').Path
    $hash = (Get-FileHash -LiteralPath $helper).Hash.ToLowerInvariant()
    $original = [IO.File]::ReadAllText($source)
    $updated = $original -replace 'const nativeDigest = "[a-f0-9]{64}";',('const nativeDigest = "'+$hash+'";')
    if ($updated -cne $original) { [IO.File]::WriteAllText($source,$updated) }
    node work/build-dupla.cjs
    if ($LASTEXITCODE -ne 0) {throw 'Falha na montagem do plugin.'}
    node --check outputs/TelaEmDupla.plugin.js
    if ($LASTEXITCODE -ne 0) {throw 'Erro no JavaScript.'}
    Copy-Item -LiteralPath outputs/TelaEmDupla.plugin.js -Destination work/TelaEmDupla-pacote/TelaEmDupla.plugin.js -Force
    Compress-Archive -Path 'work/TelaEmDupla-pacote/*' -DestinationPath outputs/TelaEmDupla-Windows-x64.zip -Force
    & (Join-Path $PSScriptRoot 'build.ps1')
    $compiler=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    $out=Join-Path $project 'outputs/TelaEmDupla-PrepararRelease.exe'
    & $compiler /nologo /optimize+ /platform:x64 /target:winexe /codepage:65001 /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:Microsoft.VisualBasic.dll "/out:$out" (Join-Path $PSScriptRoot 'Publish.cs')
    if ($LASTEXITCODE -ne 0) {throw 'Falha ao compilar o publicador.'}
    if ($SomenteLocal) { return }
    $version=(Get-Content (Join-Path $PSScriptRoot 'release.txt') -TotalCount 1)
    $testVersion=([version]$version)
    $nextVersion="$($testVersion.Major).$($testVersion.Minor).$($testVersion.Build + 1)"
    foreach($pair in @(@('outputs/TelaEmDupla-release.json',$version),@('work/teste-release-231.json',$nextVersion))) {
        $p=Start-Process -FilePath $out -ArgumentList @('outputs/TelaEmDupla-Windows-x64.zip',$pair[0],$pair[1]) -WorkingDirectory $project -Wait -PassThru -WindowStyle Hidden
        if($p.ExitCode -ne 0){throw 'Falha ao assinar release.'}
    }
} finally {Set-Location -LiteralPath $cwdBefore.Path}
