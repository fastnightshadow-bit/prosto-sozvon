# Windows Release Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; verify each deliverable before publishing.

**Goal:** Deliver an installable Prosto Sozvon Windows application with a consistent icon and working GitHub update distribution.

**Architecture:** Preserve Electron, local renderer and PeerJS voice rooms. NSIS installs the app and electron-updater consumes public GitHub release assets. Fix only defects established by tests.

**Tech Stack:** Node.js 24, Electron, electron-builder, PeerJS, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-windows-release-design.md`

## Global Constraints

- Windows x64; Russian UI; maximum 8 voice participants.
- Repo: `fastnightshadow-bit/prosto-sozvon`; initial release 0.1.1.
- No user tokens, paid services or unrelated project changes.
- Preserve current room lifecycle and safe restart during calls.

## Review Focus

- Real installed update flow must preserve settings and target the same directory.
- Public signalling success must not conceal TURN failure.
- Desktop shortcut, app EXE, installer and renderer must show the same icon.
- A packaged version must report its actual version, not a hardcoded old value.
- A fresh machine must install and run without Node/npm.

### Task 1: Establish Windows runtime and call behavior

Files: existing `src/voice.js`, `src/audio.js`, `tests/call.e2e.mjs`, `tests/native-smoke.mjs`, network tests.

- [x] Install build dependencies locally; run `node --test tests/*.test.js` (expect all 15 baseline tests passing).
- [x] Run build and native/call tests; reproduce any defect before changing product behavior, then add a focused regression test and fix it.
- [x] Probe public signalling and forced TURN separately; record measured results.

### Task 2: App identity and real update source

Files: `src/icon.svg`, `electron/icon.png`, `electron/icon.ico`, `package.json`, `package-lock.json`, `src/index.html`, `src/app.js`, `electron/update-config.json`, release workflow and verification scripts.

- [x] Generate a consistent phone icon, inspect rendering at small and large sizes, embed it in Windows EXE and installer.
- [x] Set version 0.1.1, configure the GitHub feed and eliminate misleading hardcoded displayed versions.
- [x] Verify the update controller and real packaged update behavior; regression tests precede updater fixes.
- [x] Build NSIS and ZIP; validate installer and latest.yml hashes and version.

### Task 3: Review, publish and deliver

Files: README, verification notes, user-facing files in outputs; GitHub repo/release.

- [x] Run final tests appropriate to actual changes; review the diff independently.
- [x] Create the dedicated GitHub repository, push only reviewed project files and publish verified installer, ZIP, blockmap, latest.yml and checksums.
- [x] Read the public release/feed back and verify downloads/check-for-update.
- [x] Deliver the installer, source ZIP and short Russian installation/update instructions; report any unverified network behavior.

Execution note: GitHub OAuth does not permit workflow creation. The reviewed workflow is supplied as an inactive docs template; release artifacts were published directly and real app updates were verified. Forced TURN remains unverified as documented.
