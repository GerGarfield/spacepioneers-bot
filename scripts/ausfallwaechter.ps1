param([Parameter(Mandatory=$true)][uri]$Server)
$ErrorActionPreference='Stop'
$hook=$env:NEBULA_AUSFALL_DISCORD
if ($hook -notmatch '^https://discord\.com/api/webhooks/\d+/[\w-]+$') { throw 'NEBULA_AUSFALL_DISCORD fehlt.' }
$ausfall=$false
$fehler=0
while ($true) {
    try {
        $antwort=Invoke-RestMethod -Uri ([uri]::new($Server,'/manifest.json')) -TimeoutSec 10
        if ($antwort.name -ne 'NEBULA-KOMMANDO') { throw 'Keine Antwort von Nebula.' }
        $fehler=0
    } catch { $fehler++ }
    if (($fehler -ge 3 -and !$ausfall) -or ($fehler -eq 0 -and $ausfall)) {
        $text=if ($fehler) {'Nebula: Server seit drei Pruefungen nicht erreichbar.'} else {'Nebula: Server wieder erreichbar.'}
        try {
            Invoke-RestMethod -Uri $hook -Method Post -ContentType 'application/json' -Body (@{content=$text} | ConvertTo-Json) -TimeoutSec 10 | Out-Null
            $ausfall=($fehler -gt 0)
        } catch { Write-Warning 'Discord-Zustellung fehlgeschlagen.' }
    }
    Start-Sleep -Seconds 60
}
