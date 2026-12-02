$ErrorActionPreference = 'Stop'
$program = (Resolve-Path (Join-Path $PSScriptRoot '../../outputs/TelaEmDupla-Atualizador.exe')).Path
$assembly = [Reflection.Assembly]::LoadFile($program)
$type = $assembly.GetType('TelaEmDupla.Update',$true)
$binding = [Reflection.BindingFlags]'Public,NonPublic,Instance'
function Open-Update([string]$root) {
    [Activator]::CreateInstance($type,$binding,$null,[object[]]@($root),$null)
}
function Check([bool]$ok,[string]$name) {
    if (!$ok) {throw "Falhou: $name"}
    Write-Output "OK $name"
}
$root = Join-Path $PSScriptRoot ('teste-'+[guid]::NewGuid().ToString('N'))
$plugins = Join-Path $root 'plugins'
$js = Join-Path $plugins 'TelaEmDupla.plugin.js'
$exe = Join-Path $plugins 'TelaEmDuplaNative/TelaEmDuplaCapture.exe'
$update = Open-Update $root
Check (!$update.Ready) 'BetterDiscord ausente'
[IO.Directory]::CreateDirectory($plugins) | Out-Null
$extra = Join-Path $plugins 'outro-plugin.txt'
[IO.File]::WriteAllText($extra,'preservar')
$update.Apply()
Check $update.Current 'primeira instalação'
$stamp = [IO.File]::GetLastWriteTimeUtc($js)
$update.Apply()
Check ([IO.File]::GetLastWriteTimeUtc($js) -eq $stamp) 'repetição sem regravação'
$oldjs = "/**`n * @name TelaEmDupla`n * @version 2.1.0`n */"
[IO.File]::WriteAllText($js,$oldjs)
[IO.File]::WriteAllText($exe,'componente antigo')
$lock=[IO.File]::Open($js,'Open','Read','Read')
try {
    $failed=$false
    try {$update.Apply()} catch {$failed=$true}
    Check ($failed -and [IO.File]::ReadAllText($exe) -eq 'componente antigo') 'falha no segundo arquivo restaura o primeiro'
} finally {$lock.Dispose()}
$update.Apply()
Check $update.Current 'atualização de versão anterior'
[IO.File]::WriteAllText($exe,'corrompido')
$update.Apply()
Check $update.Current 'reparo do componente'
$journal=Join-Path $root 'TelaEmDupla-update'
$backup=Join-Path $journal '1.bak'
[IO.File]::WriteAllText($backup,$oldjs)
[IO.File]::WriteAllLines((Join-Path $journal 'pending'),[string[]]@('-',(Get-FileHash $backup).Hash))
$update.Apply()
Check ($update.Current -and !$update.Pending) 'recuperação de instalação interrompida'
[IO.File]::WriteAllText($js,$oldjs.Replace('2.1.0','99.0.0'))
$failed=$false
try {$update.Apply()} catch {$failed=$true}
Check ($failed -and $update.Installed -eq [version]'99.0.0') 'versão mais nova preservada'
Check ([IO.File]::ReadAllText($extra) -eq 'preservar') 'arquivos alheios preservados'
$real=Open-Update (Join-Path $env:APPDATA 'BetterDiscord')
Check $real.Current 'instalação real conferida em modo de leitura'
