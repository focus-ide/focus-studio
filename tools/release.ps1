# Release a new Focus version for Windows: bump the version, build the server and the NSIS installer, upload to the
# update server, keep only the two newest versions there. The download page (tools/download-page) goes with it.
#   npm run release                  (from app/; patch: 0.1.0 -> 0.1.1)
#   npm run release -- -Bump minor   (or major; "none" = release the current version as it is)
# Needs: FOCUS_RELEASE_HOST = ssh host of the update server (an alias from ~/.ssh/config works);
#        FOCUS_RELEASE_DIR = folder of the updates on that server; FOCUS_UPDATE_URL = its public URL (ends with /);
#        npm in PATH, or NODE_HOME = the Node.js folder.
# Details: docs/release.md
param([ValidateSet('patch', 'minor', 'major', 'none')][string]$Bump = 'patch')
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$app = Join-Path $repo 'app'
$build = Join-Path $repo 'build'
$server = $env:FOCUS_RELEASE_HOST
if (-not $server) { throw 'Set FOCUS_RELEASE_HOST to the ssh host of the update server (an alias from ~/.ssh/config works).' }
$remote = $env:FOCUS_RELEASE_DIR
if (-not $remote) { throw 'Set FOCUS_RELEASE_DIR to the folder of the updates on the update server.' }
$url = $env:FOCUS_UPDATE_URL
if (-not $url) { throw 'Set FOCUS_UPDATE_URL to the public URL of the updates folder (ends with /).' }
# Windows OpenSSH first: Git's ssh (ahead in PATH under Git Bash) parses single quotes itself and breaks the remote command.
$sshDir = Join-Path $env:SystemRoot 'System32\OpenSSH'
$ssh = if (Test-Path (Join-Path $sshDir 'ssh.exe')) { Join-Path $sshDir 'ssh.exe' } else { 'ssh' }
$scp = if (Test-Path (Join-Path $sshDir 'scp.exe')) { Join-Path $sshDir 'scp.exe' } else { 'scp' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue) -and $env:NODE_HOME) { $env:Path = "$env:NODE_HOME;$env:Path" }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'npm not found: add Node.js to PATH or set NODE_HOME to its folder.' }

function Invoke-Npm([string[]]$a) {
  & npm.cmd @a
  if ($LASTEXITCODE -ne 0) { throw "npm $($a -join ' ') failed ($LASTEXITCODE)" }
}

# ssh/scp with a time limit: a hung connection must not hang the release.
function Invoke-Timed([string]$exe, [string[]]$a, [int]$sec) {
  $p = Start-Process -FilePath $exe -ArgumentList $a -NoNewWindow -PassThru
  $null = $p.Handle
  if (-not $p.WaitForExit($sec * 1000)) { try { $p.Kill() } catch {}; throw "$exe timed out after $sec s" }
  if ($p.ExitCode -ne 0) { throw "$exe $($a -join ' ') failed ($($p.ExitCode))" }
}

# What's new: app/release-notes.json must have an entry for the version being released (it goes into latest.yml).
$cur = [version](Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
$next = switch ($Bump) {
  'patch' { "$($cur.Major).$($cur.Minor).$($cur.Build + 1)" }
  'minor' { "$($cur.Major).$($cur.Minor + 1).0" }
  'major' { "$($cur.Major + 1).0.0" }
  default { "$cur" }
}
$notes = Get-Content (Join-Path $app 'release-notes.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not ($notes | Where-Object { $_.version -eq $next })) { throw "app/release-notes.json has no entry for $next" }

Push-Location $app
try {
  if ($Bump -ne 'none') { Invoke-Npm @('version', $Bump, '--no-git-tag-version') }
  $ver = (Get-Content package.json -Raw | ConvertFrom-Json).version
  Write-Host "== Focus ${ver}: build"
  # Fresh server output: a stale one goes into the installer as is.
  $pub = Join-Path $repo 'server\publish\win'
  if (Test-Path $pub) { Remove-Item -Recurse -Force $pub }
  Invoke-Npm @('run', 'publish-server-win')
  Invoke-Npm @('run', 'dist', '--', '--win', '--publish', 'never')
} finally { Pop-Location }

$exe = "Focus-Setup-$ver.exe"
foreach ($f in @($exe, "$exe.blockmap", 'latest.yml')) {
  if (-not (Test-Path (Join-Path $build $f))) { throw "no $f in $build" }
}
if (-not (Select-String -Path (Join-Path $build 'latest.yml') -Pattern "version: $ver" -SimpleMatch -Quiet)) { throw "latest.yml is not for $ver" }
if (-not (Select-String -Path (Join-Path $build 'latest.yml') -Pattern 'releaseNotes:' -SimpleMatch -Quiet)) { throw 'latest.yml has no release notes' }
# The update URL baked into the build must be the real one: a wrong one cuts installed copies off from later updates.
$aup = Join-Path $build 'win-unpacked\resources\app-update.yml'
if (-not (Select-String -Path $aup -Pattern "url: $url" -SimpleMatch -Quiet)) { throw "app-update.yml does not point at $url" }

# Installer first, latest.yml last (uploaded under another name, then renamed): clients never see a version before its file.
Write-Host "== upload $exe"
Invoke-Timed $scp @('-q', (Join-Path $build $exe), (Join-Path $build "$exe.blockmap"), "${server}:$remote/") 900
Invoke-Timed $scp @('-q', (Join-Path $build 'latest.yml'), "${server}:$remote/latest.yml.new") 60
Invoke-Timed $scp @('-q', (Join-Path $repo 'tools\download-page\index.html'), "${server}:$remote/index.html") 60
Invoke-Timed $scp @('-q', (Join-Path $repo 'app\static\icon.png'), "${server}:$remote/focus.png") 60
$prune = 'for v in $(ls Focus-Setup-*.exe | sed -e s/^Focus-Setup-// -e s/[.]exe$// | sort -V | head -n -2); do rm -f Focus-Setup-$v.exe Focus-Setup-$v.exe.blockmap; done'
Invoke-Timed $ssh @($server, "cd $remote && timeout 10 mv -f latest.yml.new latest.yml && ln -sfn $exe Focus-Setup.exe && timeout 20 bash -c '$prune' && ls -l") 60
Write-Host "== Focus $ver released: ${url}latest.yml"
if ($Bump -ne 'none') { Write-Host "   commit app/package.json and app/package-lock.json (version $ver)" }
