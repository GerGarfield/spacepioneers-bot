param([Parameter(Mandatory=$true)][string]$Exe,[switch]$BeimSystemstart)
$ErrorActionPreference='Stop'
$file=Get-Item -LiteralPath $Exe
if ($file.Name -ne 'NEBULA-KOMMANDO.exe') { throw 'Bitte NEBULA-KOMMANDO.exe angeben.' }
$action=New-ScheduledTaskAction -Execute $file.FullName -WorkingDirectory $file.DirectoryName
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
if ($BeimSystemstart) {
    $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
    Register-ScheduledTask -TaskName 'Nebula-Kommando' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $principal
} else {
    Register-ScheduledTask -TaskName 'Nebula-Kommando' -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) -Settings $settings -User $user -RunLevel Limited
}
