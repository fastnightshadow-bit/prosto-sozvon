# Verification — Callo and own voice relay, 0.1.5

Date: 2026-12-07 (Europe/Moscow).

- Public Worker deployed on Cloudflare Workers Free with SQLite Durable Object binding VOICE_ROOMS. Deployment 1424c8f2-b188-4f4e-9083-02b20e80278a. URL: https://prosto-sozvon-voice.veachelsell.workers.dev. Observability disabled; no paid services enabled.
- Worker unit checks: identity validation, spoofed sources, room capacity, host leave, malformed packets, token buckets, pending expiry, attachment restoration and unordered sockets.
- Public Worker end-to-end checks pass, including a 13-second idle before a guest joins (past the hello alarm).
- Real public two-client Electron audio passes: both clients encode/encrypt/forward/decrypt/decode and output nonzero PCM to playback. Mute, device replacement, deafen, host leave, missing room and cleanup checked.
- Additional public audio regression: correctly encrypted invalid Opus quarantines only its sender; host remains joined, reverse audio continues and a sender rejoin restores audio.
- UI checked with four actual synthetic clients connected to the public relay. Speaking rings, timer, invitations, copy, contact persistence/deletion, avatars and server-latency indicator use live state. Viewports 1280x720, 760x640 and 390x844 inspected. Missing-room error remains visible after a successful server probe.
- Native Electron file-origin smoke passed: isolated preload, microphone permission/capture, own relay room creation, minimize/maximize/restore, rejection of unknown window actions and update state.
- Code review issues fixed: coerced IDs, unstable host ordering, per-peer decoder isolation, output-device races across sessions and joining peers, and disappearing room errors.

These tests use synthetic audio on the development computer. They do not prove reachability from the friend's provider or microphone quality in a physical two-computer conversation. Both users must update to 0.1.5; older rooms use the legacy protocol. The free host has daily account quotas (README), and the transport adds 200 ms batching latency. No claim of unlimited hosting or an external cryptographic audit.

Release verification: all 67 unit tests pass; packaged files match tested build and source; all six GitHub assets match SHA-256 and sizes; public latest/download/latest.yml exactly matches the local 0.1.5 manifest. Published: https://github.com/fastnightshadow-bit/prosto-sozvon/releases/tag/v0.1.5 (release ID 471577492, tag commit 7be4f64).
