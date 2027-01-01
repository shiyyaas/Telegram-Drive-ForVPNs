Telegram Drive for Windows
==========================

Installer: use the Start menu shortcut.
Portable ZIP: extract the complete ZIP, then open Launch Telegram Drive.cmd.
The local server opens the existing application in your default browser.
Keep the console running during use; press Ctrl+C in the console to stop.
Ports 8550 and 14201 must be available on this computer.

Your session, configuration, cached previews and thumbnails are stored in:
  %LOCALAPPDATA%\TelegramDrive\data
Downloads are saved into individual folders under the data\downloads directory.
Nothing in this directory is part of the installer, and uninstalling does not
remove it.

Existing users: this package does not silently migrate a previous session.
Stop the old running app first. If you want to use its existing data directory,
launch from a shell with DATA_DIR set to that directory. Back up that directory
first and never run two instances against the same session.

The package is unsigned. No Telegram credentials are needed for build or CI.
A real Telegram sign-in and media transfer should be tested after installation.
