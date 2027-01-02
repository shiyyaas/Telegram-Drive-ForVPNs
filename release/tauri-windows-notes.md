## Visual workspace redesign

- Original three-pane desktop workspace with resizable sidebar and details inspector, dark/light themes and saved layout preferences.
- Grid, list, justified and waterfall gallery modes, thumbnail size control and unified transfer tray.
- Restyled authentication, settings, previews, dialogs and keyboard navigation.
- Hardened file identity and move/drop checks, Drive-scoped search, bounded thumbnail cache and logout isolation.
- Queued transfers can be cancelled; active server transfers finish and report their actual result.

Your existing Telegram session directory remains unchanged: `%LOCALAPPDATA%\TelegramDrive\data` (or your configured DATA_DIR). Close the previous application before installing. The native Windows x64 installer is unsigned; signed automatic updates are not enabled.

### Verification

Publication requires successful [application validation](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53255398156), [Windows package validation](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53255397911), and [native installer build and smoke test](https://github.com/shiyyaas/Telegram-Drive-ForVPNs/actions/runs/53255397907). The release includes the installer and its SHA-256 checksum.

The safety tests use synthetic data. Live Telegram account operations, complete interactive accessibility, visual acceptance and low-end-hardware performance benchmarks have not been independently verified for this release.
