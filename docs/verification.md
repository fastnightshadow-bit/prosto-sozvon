# Verification — Windows release 0.1.1

Observed on Windows, 2026-11-30:

- 15 unit/regression tests passed (protocol, audio, voice lifecycle and update controller).
- Native Electron application loaded its local UI with Node disabled in the renderer; isolated preload, microphone capture using a synthetic test device and the update UI passed.
- Two Electron clients exchanged audio RTP through a local PeerServer. Mute/deafen, host departure, missing rooms and recovery from a disconnected saved microphone passed.
- The same two-client test passed through public PeerJS Cloud on this Windows computer. This does not simulate two independent home networks.
- The new SVG icon was rendered to PNG and a seven-size ICO (16, 24, 32, 48, 64, 128, 256 px), visually inspected and used by the renderer and Windows packaging. Windows executable resource editing is enabled; no signing certificate is configured.
- Windows NSIS installer, portable ZIP, blockmap and latest.yml were generated. The release validator checked version, installer size, SHA-512 and Windows PE header.
- OpenRelay forced-relay gathering failed with ICE 701. A direct real-IP probe also failed; a probe of PeerJS default TURN endpoints produced no relay candidate. No speculative network workaround was added. The code retains the configurable OpenRelay and custom iceServers support.

GitHub update distribution is configured for `fastnightshadow-bit/prosto-sozvon`. The public update feed was read back successfully and matched the local manifest. The installed-version upgrade was completed as recorded below.

The original archive's 0.1.0 has no update source. Users of that exact original build need to install the new installer once; it cannot discover a source that was absent from its code.

Independent review verified that both Windows EXE files contain all seven icon PNG payloads byte-for-byte. Review fixes: checksum selection now matches published files; original 0.1.0 custom-directory migration instructions are explicit; initial version placeholders no longer show stale values. The QA baseline is a Windows-built 0.1.0 with the new update source, not the original source-less-updater archive.

GitHub rejected the workflow push because the OAuth token lacks workflow scope. The prepared workflow is published as docs/github-release-workflow.yml (inactive template). Releases are published as reviewed build artifacts; the application's update feed does not depend on Actions.

## Installed update — completed

- Installed a separate Windows-built 0.1.0 QA baseline with the configured update source into a workspace-only directory. The initial machine registry check found no existing application installation.
- Launched that installed EXE and saved a test nickname.
- Its real electron-updater downloaded the 0.1.1 installer from public GitHub Releases.
- The real IPC restart guard refused installation while in-call state was active. After leaving that state, the UI install button exited the old process and invoked NSIS.
- The installed EXE changed from product version 0.1.0.0 to 0.1.1.0. Relaunch reported application version 0.1.1, preserved the directory and test nickname, and reported the public feed as current.
- Restored the original preference value and removed the temporary QA installation using its own uninstaller (exit 0).
- All six public release assets were fully uploaded and their sizes and GitHub SHA-256 digests matched the local files.

This proves the configured Windows NSIS update path; it does not retrofit updates into the original 0.1.0 binary whose feed was null. The documented original-installer custom-directory selection remains a one-time manual migration step.
