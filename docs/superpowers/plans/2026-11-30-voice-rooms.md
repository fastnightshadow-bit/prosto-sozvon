# Voice Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Deliver a Windows x64 voice room application with verifiable audio transport.
**Architecture:** Local Electron UI, PeerJS signalling, mesh WebRTC audio and a host-authoritative data-channel roster. OpenRelay is the fallback for NAT traversal.
**Tech Stack:** JavaScript ESM, Electron, PeerJS, esbuild, Node test runner, Playwright Core, electron-builder.
**Spec:** docs/superpowers/specs/2026-11-30-voice-rooms-design.md

## Global Constraints
- Windows x64; Russian UI; maximum 8 participants.
- Room secrets contain 128 random bits. Host departure closes the room.
- No Node in renderer, no remote UI, no recording, no fabricated participants.
- Disclose public-service dependencies and unverified native Windows execution.

## Review Focus
- Wrong/empty room codes must not acquire a microphone or leak session state.
- Disconnected host must release guests' microphones and stop the call.
- Duplicate/unknown media callers must not inject sound or change the roster.
- Changing devices must preserve mute and release the previous microphone.
- A failed join or microphone denial must leave a retryable interface.

### Task 1: Room protocol
**Files:** src/protocol.js, tests/protocol.test.js
**Interfaces:** createCode(): string; normalizeCode(value): string; validName(value): string; RoomDirectory(host, limit=8) with add/remove/update/snapshot.
- [x] Write failing tests for normalization, invalid codes, nickname bounds, room capacity, duplicate joins, roster validation and authentication message shapes.
- [x] Run `node --test tests/protocol.test.js`, observe missing implementation.
- [x] Implement the protocol without network dependencies; run tests and commit.

### Task 2: Voice session and local UI
**Files:** src/voice.js, src/audio.js, src/app.js, src/index.html, src/styles.css, scripts/build.mjs, config.json, tests/call.e2e.mjs.
**Interfaces:** VoiceSession({onChange,onError}) offers start({mode,code,name,inputId,outputId}), leave(), setMuted(bool), setDeafened(bool), switchInput(id), setOutput(id). Snapshots contain state, code, selfId, participants and connected peer IDs.
- [x] Write a two-client integration test which creates a room, joins another client, checks inbound RTP and host-close cleanup; first run must fail because the app is absent.
- [x] Implement UI, audio/device lifecycle and host/guest protocol. Renderer uses the protocol from Task 1.
- [x] Run protocol and end-to-end tests. Include invalid input, mute, deafen, room-full rejection and failed-join cleanup checks.
- [x] Verify public signalling and TURN independently; record observed limits. TURN did not produce a relay candidate; see docs/verification.md.

### Task 3: Electron distribution
**Files:** electron/main.cjs, electron/preload.cjs, scripts/package.mjs, README.md, package.json.
**Interfaces:** preload exposes only clipboard.writeText and app version. Build output is dist/; Windows distribution is release/.
- [x] Build the local application with esbuild; use electron-builder to produce Windows x64 zip and NSIS installer when supported.
- [x] Inspect PE headers and archive contents, run full tests, review security and resource cleanup. Native Windows execution remains explicitly unverified.
- [x] Deliver binaries, sources and Russian quick-start instructions; record final verification.

### Task 4: Automatic updates (added by user)
**Files:** electron/updater.cjs, electron/update-config.json, scripts/set-update-source.mjs, scripts/verify-release.mjs, .github/workflows/release.yml, tests/updater.test.js.
- [x] Implement automatic startup/periodic checks, background download, install-on-quit and explicit silent restart guarded against active calls.
- [x] Test missing feed, downloaded state, portable behavior, update promise ownership, concurrent checks and network failure handling.
- [x] Prepare GitHub Releases setup and Windows release workflow with tag/manifest/hash validation.
- [ ] Configure the actual repository URL, publish matching installer/manifest, and verify a native Windows upgrade. Waiting for the user's repository URL; no source publication is implied until a destination is provided.
