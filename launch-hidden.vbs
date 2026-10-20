' Hidden launcher for the voltbinder keep-alive daemon.
' Windows Task Scheduler launches this VBS, which in turn starts bun with a
' hidden console (window style 0) so the user only sees the system tray icon.
'
' Usage: wscript launch-hidden.vbs

Option Explicit

Dim shell, bunPath, wdPath, args, cmd

bunPath = "C:\Users\Snacky\AppData\Local\Microsoft\WinGet\Links\bun.exe"
wdPath = "C:\Users\Snacky\voltbinder\src"

' Default: the Studio profile with MAX level cooling. Fans run at MAX speed
' (100%) on every boot and are sustained by the daemon, so after any restart
' the system comes back fully cooled. Lower it anytime with:
'   bun vbctl.ts speed 60      (or a curve:  bun vbctl.ts curve balanced)
args = " run daemon.ts --interval 6 --profile studio --speed 100"

cmd = """" & bunPath & """" & args

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = wdPath

' Style 0 = hidden window, False = don't wait for process.
shell.Run cmd, 0, False