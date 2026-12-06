# Callo design and own voice relay

User wants long calls for two without Metered's 500 MB and without further registrations/cards. Existing Cloudflare account has Workers Free (100,000 requests/day visible); Realtime TURN checkout requires payment and was not activated. User also explicitly requests a close reproduction of attached reference 2 (Callo), with animations. Technical choices delegated to Codex; proceed without another design questionnaire.

## Approaches

- Own coturn needs a public VM and UDP ports; no free VM is currently available in the user's accounts.
- Managed TURN requires another registration/payment method, which the user declined.
- Selected by implementer: own WSS voice relay on Cloudflare Workers Free + SQLite Durable Objects, preserving the existing room interaction. Audio is Opus encoded on clients; server forwards encrypted frames. No managed Realtime subscription.

## Design and scope

Callo-inspired near-black glass desktop: framed rounded window, subtle monochrome curved light layers, top Call/Contacts/Settings navigation, centered title and real call duration/count, circular grayscale avatars, white speaking rings, bottom floating dock, crimson hangup, connection status. Real controls only. All animations respect reduced-motion. Keep existing application identity/auto-update feed and all working room/mute/deafen/device/error/update features. Local contacts and avatar presets/upload can be added if they remain honest (no fake online presence). Screenshot is a composition reference, not a source of fake participants or ping numbers.

## Transport

New optional `voiceRelayUrl` selects RelayVoiceSession; leave existing VoiceSession implementation for compatibility/testing. Preserve its public UI contract: constructor({onChange,onError}), start({mode,code,name,inputId,outputId}), snapshot(), leave(), setMuted(), setDeafened(), switchInput(), setOutput(), diagnostics(); properties state/generation/stream/audio (Map of peer IDs to HTMLAudioElements). Snapshot fields state/code/selfId/isHost/members[{id,name,muted,connected}]/stream/step/muted/deafened; add real latency and joinedAt where useful.

One room = one SQLite-backed Durable Object. WSS endpoint `/rooms/<roomId>`; roomId is SHA-256(domain-separated random 128-bit invite code). Raw invite code and encryption key never sent to server. Client connects and sends JSON `{type:'hello',v:1,id:<32 lowercase hex>,name:<trimmed 1..24 chars>,host:<boolean>}`. Host creates room, guest must find host; maximum 8 peers. Server replies `{type:'welcome',selfId,hostId,members}` and broadcasts `{type:'roster',hostId,members}`. Status command `{type:'status',muted:boolean}` updates only sending peer. Host leaving closes room with `{type:'closed'}`; guest leaves broadcast roster. Failures `{type:'error',code:'ROOM_NOT_FOUND'|'ROOM_FULL'|'ROOM_EXISTS'|'INVALID_MESSAGE'|'RATE_LIMITED'}` then socket close. Heartbeat exact text `ping`/`pong` handled by hibernation auto-response.

Binary audio: byte0 protocol version=1; bytes1..16 sender ID as raw hex bytes; bytes17..28 random 12-byte AES-GCM IV; remaining bytes authenticated ciphertext (includes sequence and Opus frame bundle). Min length 45, max8192. Server checks prefix matches authenticated connection ID and forwards to others; no decrypt or persistence. Client uses room-code-derived HKDF AES-GCM key, binds the 17-byte prefix as AAD; rejects invalid packets/replays and caps buffered audio. Bundle Opus frames into 200ms messages (5/sec/client), rate limit server to 8 binary messages/sec with burst16; late/stale buffered frames are dropped instead of increasing latency indefinitely. Opus mono 48kHz ~24kbps, echo/noise cancellation. AudioWorklet + WebCodecs supports capture/playback on Electron45; verify actual decoded audio, not just data arrival. Engine keeps small jitter buffer and closes all nodes/tracks/encoders on leave/cancel.

No audio logging/recording. Short fixed technical failures only. Close incomplete hello after bounded time using alarm; bounded peer/message sizes; restore websocket attachments after hibernation. HTTPS health endpoint exposes only service/version readiness. Free-plan limits must remain hard-stop; no paid activation. By current pricing 2 users at5 messages/sec use ~43,200 billed messages/day (20:1) plus small signaling, within100,000/day; daily allowance shared with other apps. This is an estimate, not guaranteed unlimited hosting. Multiple rooms or8 people can exceed daily allowance. Cloudflare uptime/network reachability still matter.

## Verification/release

Server unit tests: invalid messages, capacity, host leave, missing room, source spoof, limits, hibernation. Client tests: crypto tamper/replay, cancellation, device switching/mute, cleanup. Actual two-Electron clients through local and deployed relay; received+decoded nonzero audio both ways, mute/deafen/leave verified. Inspect screenshots at1280x720 and compact window. Keep production0.1.4 working until new server and0.1.5 pass. Publish GitHub release/update feed only after artifact/hash and source checks.

## Deployment gate

Workers Free dashboard confirmed, but own Durable Object deployment must be verified before promising the quota removal. No new account, card, paid plan or broad account credential. Prefer narrow deployment authorization/normal official tooling; if required user action remains, complete code/tests first and explain exact blocker.
