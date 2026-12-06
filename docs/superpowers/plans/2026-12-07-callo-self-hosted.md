# Callo and own voice relay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Independent UI and audio implementation may run in parallel under dispatching-parallel-agents.

**Goal:** Polished Callo-style desktop with real calls through own free relay instead of Metered quota.
**Architecture:** UI uses stable VoiceSession-compatible interface; new WSS session and encrypted Opus engine; Workers Durable Object per room.
**Tech Stack:** Existing Electron/vanilla JS, WebCodecs, AudioWorklet, Web Crypto, Cloudflare Workers Free/SQLite Durable Objects.
**Spec:** ../specs/2026-12-07-callo-self-hosted-design.md

## Global Constraints
- No new registration/card/paid commitment. Existing app identity/update feed preserved.
- No fake online participants/latency/voice activity. Actual audio checks required.
- Raw room code/key never sent to relay; no audio persistence/logs.
- Existing0.1.4 production remains until verified replacement.

## Review Focus
- Cancellation during microphone permission or socket setup must release all resources.
- Slow/backlogged connections must not cause unbounded audio latency or memory.
- Host disconnect must end room; guest cannot impersonate another source.
- Both mute and deafen survive device changes; output selection works.
- Real decoded audio and free deployment verified, not inferred from passing mocks.

### Task1: Callo UI (independent)
- [x] Rebuild src/index.html/styles.css and presentation logic in src/app.js using reference2; preserve interface and selectors meaningful to tests.
- [x] True speaking rings/timer, working navigation/settings/invite/fullscreen and native window controls where needed; no placeholder controls.
- [x] Screenshot checks and regression call test after integration.

### Task2: Audio client (independent of UI)
- [x] Add src/relay-voice.js, src/relay-audio.js, src/relay-audio-worklet.js, shared/media-packet.js and meaningful tests.
- [x] Follow exact wire protocol/spec and existing session interface; efficient bounded resources, encryption, status/heartbeat, microphone/output switching.
- [x] Verify WebCodecs/AudioWorklet decode and cleanup in real Electron (coordinate exclusive test ports).

### Task3: Server and deployment (owner)
- [x] Add server/voice-worker.js and server/wrangler.jsonc, relay protocol/unit tests; no edits to existing Sites relay deployment.
- [x] Verify free deployment availability, deploy only complete reviewed implementation under new prosto-sozvon-voice name.
- [x] Bind SQLite Durable Object class; confirm health and WSS route publicly.

### Task4: Integration and release (owner)
- [x] Wire session selection/config/worklet build copy, update diagnostics/native controls/version0.1.5.
- [x] Run unit, two-client local and public call tests, visual inspection, native smoke.
- [x] Independent review completed and findings fixed; NSIS built and verified; GitHub v0.1.5 published. All six uploaded assets match local SHA-256 digests, and the public automatic-update URL serves the exact 0.1.5 manifest.
