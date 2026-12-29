# A trial build of Focus for Windows: the next version with "-dev.N" (0.1.93-dev.1), put into a folder of its own on a server.
# Only the copies of Focus whose settings name that folder are offered it. Releases for everyone are built by GitHub from a tag.
#   npm run release-dev      (from app/)
# Needs: FOCUS_TRIAL_HOST = ssh host of the server (an alias from ~/.ssh/config works);
#        FOCUS_TRIAL_DIR = the folder of the trial builds on it (it must be there already);
#        FOCUS_TRIAL_URL = that folder's https address (ends with /);
#        FOCUS_UPDATE_URL = the address of the usual updates (ends with /), it is built into the program;
#        FOCUS_TRIAL_CHECK = (may be left out) a script of your own that is given the folder of the finished program: when it fails, nothing is uploaded;
#        npm in PATH, or NODE_HOME = the Node.js folder.
# The version is given to the build alone: app/package.json is not touched. Details: docs/release.md
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$app = Join-Path $repo 'app'
$build = Join-Path $repo 'build\trial'
$server = $env:FOCUS_TRIAL_HOST
if (-not $server) { throw 'Set FOCUS_TRIAL_HOST to the ssh host of the server (an alias from ~/.ssh/config works).' }
$remote = $env:FOCUS_TRIAL_DIR
if ($remote -notmatch '^/[\w./-]*\w/?$') { throw 'Set FOCUS_TRIAL_DIR to the folder of the trial builds on the server (a full path).' }
$trialUrl = $env:FOCUS_TRIAL_URL
if ($trialUrl -notmatch '^https://.+/$') { throw 'Set FOCUS_TRIAL_URL to the https address of the trial builds (ends with /).' }
$url = $env:FOCUS_UPDATE_URL
if ($url -notmatch '/$') { throw 'Set FOCUS_UPDATE_URL to the address of the usual updates (ends with /).' }
if ($url -eq $trialUrl) { throw 'FOCUS_UPDATE_URL and FOCUS_TRIAL_URL are the same: trial builds have a folder of their own.' }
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

# ssh/scp with a time limit: a hung connection must not hang the build.
function Invoke-Timed([string]$exe, [string[]]$a, [int]$sec) {
  $p = Start-Process -FilePath $exe -ArgumentList $a -NoNewWindow -PassThru
  $null = $p.Handle
  if (-not $p.WaitForExit($sec * 1000)) { try { $p.Kill() } catch {}; throw "$exe timed out after $sec s" }
  if ($p.ExitCode -ne 0) { throw "$exe $($a -join ' ') failed ($($p.ExitCode))" }
}

# What lies in the folder: the number of this build, and that it is not the folder of the usual updates.
$there = @(& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=5 -o ServerAliveCountMax=3 $server "cd $remote && ls -1")
if ($LASTEXITCODE -ne 0) { throw "cannot read $remote on the server: is the folder there?" }
if ($there -contains 'latest.yml') { throw "$remote holds latest.yml: that is a folder of usual updates, trial builds do not go there." }
$cur = (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
if ($cur -notmatch '^(\d+)\.(\d+)\.(\d+)$') { throw "app/package.json says ${cur}: the version of a release (x.y.z) is expected there." }
$next = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)"
$done = @($there | ForEach-Object { if ($_ -match "^Focus-Setup-$([regex]::Escape($next))-dev\.(\d+)\.exe") { [int]$Matches[1] } })
$ver = "$next-dev.$(1 + [int]($done | Measure-Object -Maximum).Maximum)"

$commit = & git -C $repo log -1 '--format=%h %s'
$loose = @(& git -C $repo status --porcelain).Count
Write-Host "== Focus $ver from $commit$(if ($loose) { ", with $loose files not committed" })"
Push-Location $app
try {
  # Fresh output: a stale server or installer goes further as is.
  foreach ($old in @((Join-Path $repo 'server\publish\win'), $build)) { if (Test-Path $old) { Remove-Item -Recurse -Force $old } }
  Invoke-Npm @('run', 'publish-server-win')
  Invoke-Npm @('run', 'dist', '--', '--win', '--publish', 'never', "-c.extraMetadata.version=$ver", '-c.directories.output=../build/trial')
} finally { Pop-Location }

# electron-builder names the update file after the version: dev.yml. Anything else here is not a trial build.
$exe = "Focus-Setup-$ver.exe"
$yml = Join-Path $build 'dev.yml'
foreach ($f in @((Join-Path $build $exe), (Join-Path $build "$exe.blockmap"), $yml)) { if (-not (Test-Path $f)) { throw "the build has made no $f" } }
if ($ver -notmatch '-dev\.\d+$' -or (Get-Content $yml -TotalCount 1) -ne "version: $ver") { throw "dev.yml is not for $ver" }
# The address built into the program must be the usual one: a wrong one cuts the installed copy off from the releases.
$aup = Join-Path $build 'win-unpacked\resources\app-update.yml'
if (-not (Select-String -Path $aup -Pattern "url: $url" -SimpleMatch -Quiet)) { throw "app-update.yml does not point at $url" }

if ($env:FOCUS_TRIAL_CHECK) {
  Write-Host "== check"
  $global:LASTEXITCODE = 0
  & $env:FOCUS_TRIAL_CHECK (Join-Path $build 'win-unpacked')
  if ($LASTEXITCODE -ne 0) { throw "the check found something ($LASTEXITCODE): nothing is uploaded" }
}

# The installer first, dev.yml last (under another name, then renamed): no copy sees a version before its file.
Write-Host "== upload $exe"
Invoke-Timed $scp @('-q', (Join-Path $build $exe), (Join-Path $build "$exe.blockmap"), "${server}:$remote/") 900
Invoke-Timed $scp @('-q', $yml, "${server}:$remote/dev.yml.new") 60
# The last three installers stay; the block maps (small) of the last twenty: an update downloads only what has changed.
$prune = 'ls -1 Focus-Setup-*-dev.*.exe | sort -V | head -n -3 | xargs -r rm -f; ls -1 Focus-Setup-*-dev.*.exe.blockmap | sort -V | head -n -20 | xargs -r rm -f'
Invoke-Timed $ssh @($server, "cd $remote && timeout 10 mv -f dev.yml.new dev.yml && timeout 20 bash -c '$prune' && ls -l") 60

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$seen = (New-Object Net.WebClient).DownloadString("${trialUrl}dev.yml")
if ($seen -notmatch "(?m)^version: $([regex]::Escape($ver))\s*$") { throw "uploaded, but ${trialUrl}dev.yml does not say $ver" }
Write-Host "== Focus $ver is in the trial folder"
