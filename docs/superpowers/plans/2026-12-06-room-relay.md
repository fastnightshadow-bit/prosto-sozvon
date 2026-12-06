# Room join over separate routers

User asks to fix v0.1.3 guest timeout. Implementation choices delegated to Codex.

Evidence: primary/fallback signaling passes; public OpenRelay produces no relay candidate. Independent TCP/TLS allocation probes also time out through both default and physical interfaces. Host closes unopened data connections after 10 s; guest waits 20 s; media closes after 12 s. Same-machine tests alone do not validate NAT traversal.

Approach: retain PeerJS and WebRTC, supply a separately provisioned TURN credential through the existing public service, allow ICE enough time, and test actual relay allocation separately from signaling. Do not replace audio with a new transport or claim an unverified public TURN works.

1. Add failing tests for delayed handshakes, bounded/abortable remote ICE configuration, sanitized responses, and TURN allocation diagnostics.
2. Implement `/ice` using a server-side `TURN_ICE_SERVERS` environment value; no account API keys in the desktop app. Fetch on each join so credentials can be rotated without an app update. Keep direct calls possible if the configuration service is unavailable.
3. Use a 45 s ICE connection deadline and longer guest deadline; close failed and cancelled connections promptly, preserve existing protocol compatibility.
4. Add a manual relay check and safe report. Test two actual Electron clients with relay-only policy and inbound RTP on both clients before publishing a fix for router networks.
5. Provision a free Metered credential through the owner's account, configure service, review, build and publish 0.1.4 after successful production relay test.

External prerequisite: no TURN account or credentials are connected. Metered signup is open for the owner. This step requires their own account/password; do not make a paid commitment. No release will be described as fixing NAT until the relay-only call succeeds.

Progress: client/server code and tests prepared; 32 unit tests pass; real delayed-ICE two-client test passes with incoming RTP on both clients; native proxy-failure/repair test passes. Code review found and fixed guest cancellation during microphone permission and stale relay results after network repair. Hosted Worker source/deployment and actual provider credential still need configuration; version remains 0.1.3 and no new installer is released.

Worker deployment note: `server/relay-worker.js` now imports `../shared/ice-servers.js`. When syncing to the existing Site, copy it to `worker/index.js`, copy shared module to `shared/ice-servers.js`, and update the Site build to emit both `dist/server/index.js` and `dist/shared/ice-servers.js` (or bundle). Run existing Worker tests plus `/ice` tests before deployment. `TURN_ICE_SERVERS` contains only the credential-scoped RTC array from the provider, never the account Secret Key. Use the existing public audience and project ID.
