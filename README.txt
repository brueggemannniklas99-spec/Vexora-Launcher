VEXORA Launcher (Electron)

Everything from the WinUI v4.2 build: sign in / create account, Play, Library (several builds, default,
launch, folder, remove), Item Shop (+ sample preview), Stats, Settings, falling snowflakes, animated buttons.
The server address setting is gone: the launcher always uses the VEXORA server.
Settings are stored in %AppData%\VEXORA\settings.json (same file as the old launcher, so your session and builds carry over).
Backend contract is unchanged (see the original README: /api/auth/*, /api/shop, /api/stats, ...).

Try it:    double-click Run-Dev.bat  (needs Node.js LTS from nodejs.org)
Make setup: double-click Build-VEXORA.bat  -> dist\VexoraLauncher-Setup.exe (the installer you give to players)
No Node?   upload this folder to GitHub and run the "Build VEXORA installer" workflow (Actions tab),
           or push a tag like v1.0.0 to get VexoraLauncher-Setup.exe under Releases.

Season picture: put season.jpg (or season.png) next to the other files before you build (it gets packed into the app).
