' Hidden launcher for the voltbinder keep-alive daemon.
' Windows Task Scheduler launches this VBS, which in turn starts bun with a
' hidden console (window style 0) so the user only sees the system tray icon.
'
' Usage: wscript launch-hidden.vbs

Option Explicit

Dim shell, bunPath, wdPath, args, cmd

bunPath = "C:\Users\Snacky\AppData\Local\Microsoft\WinGet\Links\bun.exe"
wdPath = "C:\Users\Snacky\voltbinder\src"

' Default: the Studio profile (front green/blue/purple, top orange/green) with
' the "gaming" thermal fan curve — fans ramp with coolant temp (40% @ 20C up
' to 100% @ 43C) so they load correctly for gaming/VR/DAW loads.
' (Switch to an effect later by replacing "--profile studio --curve gaming"
'  with e.g. "--effect interstellar --speed 75 --anim-speed 2".)
args = " run daemon.ts --interval 6 --profile studio --curve gaming"

cmd = """" & bunPath & """" & args

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = wdPath

' Style 0 = hidden window, False = don't wait for process.
shell.Run cmd, 0, False