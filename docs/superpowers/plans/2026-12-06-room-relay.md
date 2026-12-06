# Room join over separate routers

User asks to fix v0.1.3 guest timeout. Implementation choices delegated to Codex.

Evidence: primary/fallback signaling passes; public OpenRelay produces no relay candidate. Independent TCP/TLS allocation probes also time out through both default and physical interfaces. Host closes unopened data connections after 10 s; guest waits 20 s; media closes after 12 s. Same-machine tests alone do not validate NAT traversal.

Approach: retain PeerJS and WebRTC, supply a separately provisioned TURN credential through the existing public service, allow ICE enough time, and test actual relay allocation separately from signaling. Do not replace audio with a new transport or claim an unverified public TURN works.

1. Add failing tests for delayed handshakes, bounded/abortable remote ICE configuration, sanitized responses, and TURN allocation diagnostics.
2. Implement `/ice` using a server-side `TURN_ICE_SERVERS` environment value; no account API keys in the desktop app. Fetch on each join so credentials can be rotated without an app update. Keep direct calls possible if the configuration service is unavailable.
3. Use a 45 s ICE connection deadline and longer guest deadline; close failed and cancelled connections promptly, preserve existing protocol compatibility.
4. Add a manual relay check and safe report. Test two actual Electron clients with relay-only policy and inbound RTP on both clients before publishing a fix for router networks.
5. Provision a free Metered credential through the owner's account, configure service, review, build and publish 0.1.4 after successful production relay test.

External prerequisite completed: owner registered and explicitly asked to connect the server and publish the update. Activated the free 500 MB/month tier (stops at limit, no charges) and one app-scoped TURN credential. No account secret keys are used.

Progress: 32 unit tests pass; delayed-ICE two-client test passes with incoming RTP on both clients; native proxy-failure/repair test passes. Code review found and fixed guest cancellation during microphone permission and stale relay results after network repair. Worker commit bb204ffb3eb8a31471fab4f335c44490254bbd1e is deployed publicly with environment revision 1. Public /ice returns valid config with CORS/no-store. Actual TURN allocation succeeded, followed by two Electron clients with relay-only policy, file origin, both primary signaling paths blocked: room/data and audio selected relay candidates, incoming audio packets were confirmed on both clients. Preparing release 0.1.4.

Worker deployment note: `server/relay-worker.js` now imports `../shared/ice-servers.js`. When syncing to the existing Site, copy it to `worker/index.js`, copy shared module to `shared/ice-servers.js`, and update the Site build to emit both `dist/server/index.js` and `dist/shared/ice-servers.js` (or bundle). Run existing Worker tests plus `/ice` tests before deployment. `TURN_ICE_SERVERS` contains only the credential-scoped RTC array from the provider, never the account Secret Key. Use the existing public audience and project ID.

Final verification: TURN/TLS-only on port 443 also passed the real two-client call test. Final review found no release blockers; the TLS test now enables relay-only itself. Windows NSIS 0.1.4 built successfully, update manifest SHA-512/size and packaged version verified, packaged frontend checked for absence of current runtime TURN credentials. Native smoke and 32 unit tests passed. Release prepared for GitHub publication.
