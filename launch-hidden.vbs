' Hidden launcher for the voltbinder keep-alive daemon.
' Windows Task Scheduler launches this VBS, which in turn starts bun with a
' hidden console (window style 0) so the user only sees the system tray icon.
'
' Usage: wscript launch-hidden.vbs

Option Explicit

Dim shell, bunPath, wdPath, args, cmd

bunPath = "C:\Users\Snacky\AppData\Local\Microsoft\WinGet\Links\bun.exe"
wdPath = "C:\Users\Snacky\AppData\Local\Temp\kilo\voltbinder\src"

' Intended default: the interstellar animated effect at 60% fan duty.
args = " run daemon.ts --interval 6 --effect interstellar --speed 60"

cmd = """" & bunPath & """" & args

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = wdPath

' Style 0 = hidden window, False = don't wait for process.
shell.Run cmd, 0, False