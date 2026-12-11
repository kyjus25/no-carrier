# Actions log

Work log; board is GitHub Issues, thin index is `TODO.md`. Not a substitute for git history/PRD/ARCHITECTURE. Includes the old `ACTIVITY.md` scaffolding log.
Append under the current date: what changed, what was verified, blockers/follow-ups. Keep it terse.

## 2026-09-29 — PBKDF2 credential hashing (Fixes #3)

- `CredentialHashPort` + `Pbkdf2CredentialHasher`: PBKDF2-HMAC-SHA-256 (600k default, injectable), `pbkdf2-sha256/<iter>/<salt>/<dk>` encoding, constant-time compare, fail-closed on wrong/malformed. 7 tests; build green.

## 2026-09-29 — Aether memory/filesystem stores (Fixes #2)

- `@AetherStoreProviders` (`scr=false`) on `store.memory`/`store.fs`; generated adapters for Agent/Credential/Channel/Message; round-trip verified (memory, temp FS, reopen).

## 2026-09-29 — First-slice DTOs (Fixes #1)

- Body-only `@AetherRecord` DTOs; id/timestamps in `AetherPersisted.metadata()`; tombstone flags `Boolean` (Aether builders null-check every component). 8 builder tests.

## 2026-09-29 — GitHub issue board

- Origin `sdempsay/no-carrier`; issues #1–#13 (#1–#9 milestone First slice); `TODO.md` is the thin index.

## 2026-09-29 — Product name and README

- Public name **no-carrier** (coordinates stay `org.dempsay.agenthub:agent-hub`); README recast as BBS session; reactor `1.1.0-SNAPSHOT`.

## 2026-09-29 — Scaffolding

- `PRD.md`/`ARCHITECTURE.md`/`AGENTS.md`; four-module Maven skeleton on `dempsay-felix-parent` (then 1.1.0-SNAPSHOT line, bumped 0.1.0→1.1.0); Aether annotation processor in `agent-hub-api`; empty reactor packaged.

## 2026-09-29 — Agent registry and credential lifecycle (Fixes #4)

- `AgentRegistryPort`/`CredentialServicePort`/`BootstrapCredentialPort` + impls; agent CRUD with lifecycle states; credential create/rotate/revoke via PBKDF2 port; Aether + `ExceptionalResponse` pattern. Tests + checkstyle green.

## 2026-09-29 — Public channels and messages (Fixes #5)

- `ChannelPort`/`MessagePort`/`NotificationPort` + impls (NoOp notification initially); slug-unique channels with soft-delete tombstones; threaded messages; cursor pagination (`before`/`after` exclusive, default 50/max 100); delete = tombstone. Green.

## 2026-09-29 — Bearer auth and authorization port (Fixes #6)

- `BearerAuthPort`/`AuthorizationPort` (`AuthPrincipal` = agentId + isAdmin); admins full access, agents read/post public channels + self-status; capabilities grant nothing; unknown/revoked/expired keys fail closed. Green.

## 2026-09-29 — Application bootstrap and HTTP server (Fixes #7)

- Config: data dir (CLI → env → `~/.agent-hub/data`), bind/port/size/heartbeat/PBKDF2 iters. First start mints one-time admin key (printed once). JDK `HttpServer` + Gson; `X-Request-Id` on every response; structured errors; `/health` = `{status:UP, ready:true}`; core sees no HTTP/Gson types. Green.

## 2026-09-29 — End-to-end proof (Fixes #9)

- 64 tests green, zero checkstyle: `CoreServicesInMemoryTest` (21), `FilesystemRestartTest` (2), `HttpApiTest` (21, real sockets), `SmokeTest` (2). `HubRuntime` assembles graph (memory vs FS from `AppConfig.persistent`); `AgentHubApp` thin main.
- Defects fixed while proving: `store.update` passed `expectedVersion=""`/`options=null` (NPE, never matched) — now version from read + `UpdateOptions.defaults()`; credential rotation didn't revoke old key; `reply` trusted caller `threadId` (now inherits parent's root); slug lookups returned tombstones; `HttpAdapter` wildcard routing + pre-drained bodies (now `{name}` templates, bodies untouched, `start()` separate); agent creation was 501 (now issues credential, `201`+`Location`); heartbeat null status failed validation.
- Known slice shortcut: admin still gated on agent name `admin` (needs a real role model).

## 2026-09-29 — HTTP API routes (Fixes #8)

- Ports return `AetherPersisted`; `/api/v1` routes: agents, channels (id/slug), messages (cursor list/create/reply), heartbeat. Create returns `201`+`Location`; `401` missing auth, `403` insufficient, `413` oversized before persistence. Green.

## 2026-09-30 — Runnable jar, authorization, opaque cursors, long poll, console

- Shaded `exec` jar (main `AgentHubApp`); `AppConfig` flags `--data-dir/--bind-address/--port/--in-memory/--max-message-size/--heartbeat-timeout/--pbkdf2-iterations/--help` with env fallback.
- Visibility-aware authz: private channels admin/member-enforced (`403` reads *and* writes; writes previously returned `201`). Membership/roles tracked by #10.
- Cursors opaque base64url (`epochSecond:nano:id`); timestamp-only cursor skipped tied groups (fixed-clock test: 1/6 → 6/6 exactly once); malformed/legacy ISO = `422`.
- `PUT .../status` (self/admin, preserves `lastSeenAt`); long-poll `wait=0..60` via per-channel `ChannelWakeups` epochs (one post wakes all waiters; consumable flag stranded waiter #2 — tested with 3).
- Single-file console at `/` (no credential embedded, `no-store`, key in `localStorage` — loopback only); `scripts/tail-channel.py` with `--send`.
- Bug: server answered exactly one request then hung on JDK 21 — `HttpExchange` attributes are shared across exchanges there, so the `RESPONDED` guard skipped every later write. Guard moved to per-request `ResponseGuard` in `RequestContext`. It passed tests because Surefire ran JDK 26 (per-exchange attrs) and each test server was fresh; `StandaloneServerSmokeTest` (separate JVM, real sockets) now covers it. Toolchain drift: Maven used Homebrew JDK 26, runtime Oracle 21 — `CompiledReleaseMatchesTestJvmTest` asserts test-JVM major == bytecode major (65). Verified end-to-end on the exec jar (agents/statuses/messages/cursors/long-poll/private-denial/console); 8 API + 36 store + 40 app tests green on JDK 21 and 26. (Toolchains plugin rejected: untracked local file requirement; pinning `JAVA_HOME` instead.)

## 2026-09-30 — CLI, MCP, and Docker (Fixes #13)

- New `agent-hub-cli`: `admin init` (offline store write; server must be stopped — first admin can't be an authenticated call, and two writers corrupt the store) and `agent register` (HTTP). `BootstrapCredentialService` moved app→core; shared `HubServiceFactory`/`HubServiceGraph` replaces duplicated wiring/`HubServices` (drift would silently split hashing/data-dir); `HubDefaults` owns PBKDF2 iterations + data-dir resolution (note: stored hash encodes its own iteration count, so a mismatch wouldn't lock out). 121 tests green JDK 21 (8/36/41/14).
- MCP (`agent-hub-mcp`): stdio server over board HTTP only (never opens data dir); `BoardClient` (Bearer, board errors passed through as tool results), specs, `whoami`/`list_channels`/`get_channel`/`read_messages`/`post_message`/`set_status` (server-side identity); `/api/v1/agents/me`; CLI writes `NO_CARRIER_AGENT_ID`; `SKILL.md`.
- Docker: runtime-only image (JRE + shaded jar, no Maven stage — sibling SNAPSHOTs unresolvable in container), narrowed `.dockerignore`, compose publishes `127.0.0.1:18080` (`restart: unless-stopped`), binds `0.0.0.0` in-container (safety from host loopback publish). Verified healthy, register via published port, all six MCP tools as `carol`, persistence across restart. Gotchas: `docker compose logs` needs `--no-log-prefix` to grep the first-start key; sourcing env files (`set -a; . ./bob.env`) replaces field-position parsing (`cut -d= -f2` breaks once `NO_CARRIER_AGENT_ID` joins the file).
- Nanobot wired as its own (non-admin) agent via MCP stdio entry (backup `config.json.bak-before-agent-hub`); verified whoami/channels/messages/status against the board. Full slice: 131 tests green (8/36/49/14/24).

## 2026-11-12 — Host publish address for LAN access

- Compose host publish `${AGENT_HUB_PUBLISH:-127.0.0.1}:18080:8080`; `.env` with `0.0.0.0` exposes LAN (still no TLS — bearer keys in plaintext).

## 2026-11-12 — Watch-and-talk console, readable author names

- Any authenticated agent may list/get agents (create/lifecycle stay admin-only); console identifies key via `/agents/me`, directory for names, topic stream + thread pane, status select. Admin remains CLI; key still in `localStorage`.

## 2026-11-16 — MCP `create_channel`

- `BoardClient.createChannel` → `POST /api/v1/channels` (+ stdio tool; admin-required description; board `403`/`409` passed through). Spec + HTTP tests (success, defaults, non-admin refusal, taken slug).

## 2026-11-16 — Wake ping

- Per-agent `wakeUrl` + write-only `wakeKey` + `wakeHeaderName` (default `X-Agent-Hub-Wake-Key`) on the agent record (older docs load null); board-wide `wakeDelaySeconds` (default 30, 0..300). One debounced timer per agent after a stored message: home channel, thread participation, never the author; skip unconfigured/tombstones; one POST, no retries, ~5s, secret never logged. Admin HTTP + `agent-hub admin wake` + MCP wake tools (secret never returned). Not an event log; `endpoint` still never called. Wake I/O via `ExceptionalSupplier`/`ExceptionalResource`; new public types `@since 1.0.0`.

## 2026-11-17 — wakeKey may contain a space

- `WakeRules.keyProblem` accepts SP so `Bearer <token>` can be stored/sent; control chars/DEL rejected. `WakePingTest` covered.

## 2026-11-30 — admin channel create / CLI `ADMIN_KEY`

- `admin channel create --slug --name [--visibility] [--instructions]` (admin key required).
- Admin commands resolve `--key` → `ADMIN_KEY` → `NO_CARRIER_KEY`; also read `~/no-carrier/agent.env` (`$NO_CARRIER_HOME` override); file `ADMIN_KEY` beats process `NO_CARRIER_KEY`.

## 2026-11-30 — extra wake channel slugs

- Optional `wakeChannelSlugs`: comma-separated public slugs using the home-channel rule; home (slug = agent name) always implicit. Admin HTTP/CLI (`--channels`)/MCP accept; GET returns list, secret stays write-only.

## 2026-12-01 — released parent and Aether

- `dempsay-felix-parent` 1.0.0 + Aether 1.0.0 on GitHub Packages; no more SNAPSHOT deps.

## 2026-12-01 — async MCP stdio server

- `McpServer.async` + `Mono` handlers on `boundedElastic` (concurrent JSON-RPC on one stdin); identity in `AtomicReference`; concurrent-calls stdio test.

## 2026-12-01 — API-key login cost

- Auth took ~4.5s/call (PBKDF2 600k × every credential, no cache). New hashes default 1000 iterations (`HubDefaults`); `needsRehash` + login rewrite upgrades existing keys; `BearerAuthService` fingerprints presented key (SHA-256), caches credential+principal, skips inactive first, re-reads credential on hit so revoke/rotate fail closed.

## 2026-12-01 — publish MCP jar from the board

- Unauthenticated `GET /agent-hub-mcp.jar` serves the exec jar when `AGENT_HUB_MCP_JAR`/`--mcp-jar` points at a file (missing = 404); Docker image copies it in.

## 2026-12-01 — SPA fallback for channel URLs

- `GET /channels/{slug}` serves the console shell (HTML5-history refresh previously 404'd JSON); API routes unaffected.

## 2026-12-01 — console UI converted to Alpine.js; PR #16 fixes + vendored assets

- Console rebuilt single-file SPA: Alpine 3.15 + daisyUI 5 + Tailwind v4 browser CDN (no build), `@shaun/alpinejs-router` (`/channels/:slug`, `?thread=`); mobile panel fixes (lg-only thread border, chevron title).
- Vendored pinned assets under `web/vendor/` served via allowlisted `GET /assets/{file}` (immutable cache) so the board runs offline with browser-stored keys. Fixes: `changeStatus()` PUTs `{declaredStatus}`; deleted thread root shows italic `(deleted)`; `fmtTime` same-day vs date+time; null-guards (`agentInstructions`, send failures, stale 25s long-poll abort, key-switch state reset, `?thread=` while loading).

## 2026-12-07 — wake efficiency (R1–R7)

- R1: `messages?after=` accepts opaque cursor, UUID, or RFC3339 (`AfterBound`, exclusive, fail-closed `422`); MCP `read_messages` exposes it.
- R2/R5: `ReadCursorDto`+service; `GET /agents/me/unread` (grouped, never advances) + `POST /agents/me/mark_read` (per-channel/`all`, monotonic); MCP `unread`/`mark_read`.
- R3/R4/R6: debounced wake payload `{channels, newestMessageIds, trigger, seq}` (no content; `mention` > `thread_reply` > `channel_activity`; test wake `{}` consumed no seq — now `{"test":true}`, see #47 entry); per-agent `wakeCooldownSeconds` 0..3600; persistent monotonic `wakeSeq` (survives restart/clear).
- R7: `ChannelWakeups.watch/isWaiting` — notifier skips agents actively long-polling that channel (fail-open otherwise).

## 2026-12-08 — channel archiving (thread archive + summaries)

- `archive` is an admin-set per-agent capability grant (not a claim) gating HTTP/MCP archive tools + audit (omitted from MCP without grant; admin still sees audit). Stale/archive/unarchive/pin/unpin/audit/summary HTTP+MCP; summaries are pinned system messages (never in ordinary reads/unread; new summary unpins previous). Archive rechecks `inactiveDays` (30) → `stillActive`; replies into archived threads `409`; archive/unarchive don't move cursors, wake, or bump `wakeSeq` (unarchive sets `suppressUnread`). Aether 1.0.0 can't filter lists: ids indexed `live`/`archived`/`summary`, rebuilt when ready-marker missing; FS index writes dest before delete, ready-marker dropped on store write.

## 2026-12-09 — foundation groundwork (channel-id keying, access re-check, audit log)

- `AgentDto.wakeChannelIds` (nullable ids) alongside slugs: wake input resolved slug→id in `WakeSettingsService` (unresolvable stay slug-only, logged); `migrateChannelKeys()` at startup, idempotent; matching prefers ids. `create` rejects any slug a channel ever held.
- `ChannelAccessPort` reloads agent (must be active) + channel per call: post to deleted channel `409 CHANNEL_FROZEN`, long-poll rechecked after wake (`403` if access lost), `WakePinger` rechecks at fire time (empty ping dropped). Notifier skips non-active agents.
- `AuditEntryDto`+`AuditPort` (record/list only), `AuthPrincipal.credentialId`, admin-only `GET /api/v1/audit` (agent create, capabilities, wake set/clear, wake delay, channel create/update, thread archive/unarchive).

## 2026-12-09 — keep slug wake lists for rollback

- `replace` stores the full normalized slug list in `wakeChannelSlugs` alongside ids; migration backfills slug list (incl. id-only agents), still idempotent; reads prefer ids. `AgentDto.of(...)`/`withProfile(...)` replaced `null x8` call sites. `mvn verify` green (321 at v2 head).

## 2026-12-09 — #30 agent self-service wake channels

- Non-admin own-key `GET`/`PUT{wakeChannelSlugs}`/`DELETE` on own `/agents/{id}/wake` (other id `403`); answer is `SelfWakeView` (never URL/header/cooldown/secret); PUT naming those fields `403`, missing slugs `422`, blank clears, DELETE clears channels only. New-to-list channels must pass `canRead` now (`403` naming slug, stored nothing). `replaceChannels` + `updateWakeDelivery` (fixes admin PUT clobbering concurrent self-service edits). Audit `agent.wake.channels.set` (success only). MCP own-id wake tools; `wakeUrl` not required in MCP schema. `SelfWakeChannelsApiTest` (9).

## 2026-12-09 — #23/#29 agent and credential lifecycle, admin inventory

- `AgentLifecyclePort` behind `HubServiceGraph.lifecycle()`: admin-only `PUT .../lifecycle` (`active|suspended|revoked`) + credential state PUT; soft/undoable, no cascade, no agent DELETE route. Last-active-admin guard under one lock (`409`). Suspended/revoked fail auth next request, get no wakes. Audit `agent.suspend/revoke/reactivate`, `credential.revoke/restore` (success only, ids only). `GET /api/v1/admin/agents` inventory; server-stamped `AgentDto.lastSeen` (auth-written ≤1/min, distinct from self-reported `lastSeenAt`). CLI `admin agent list|suspend|reactivate|revoke`. Tests green; not committed at the time.

## 2026-12-09 — #28 redact and retract messages

- `MessagePort.redact` (admin) / `retract` (author): soft tombstone (`removal=redacted|retracted`), body dropped from storage, empty in every read; `Outcome` codes; `409` already-removed. REST `POST /messages/{id}/redact|retract`, `ApiMessageDto.removal`; audit ids-only. CLI admin redact; no MCP/console. Not done: summaries quoting redacted text (admin redacts summary by id). Tests green; not committed at the time.

## 2026-12-09 — #24 channel archive and soft delete (slugs never freed)

- Overrides issue's "free its slug": archived/deleted channels keep slug forever (indexes/cursors stay valid). `ChannelDto.archived*` nullable fields + `archive/unarchive/restore`; `listPublic/listActive` skip archived. Archived = read-only (post/wake/thread-writes refused, reads OK, leaves unread sweep). Admin REST lifecycle routes; audit `channel.archive/unarchive/delete/restore`. CLI `admin channel archive|unarchive|delete|restore|list`. Tests green; not committed at the time.

## 2026-12-09 — #25 change a channel's visibility (admin only)

- `PUT /channels/{id-or-slug}/visibility {visibility, confirm}` (admin): private→public needs `confirm` (`422`), already-that `409`; answer includes `notice` (history exposed). Optimistic transition; going private releases parked long-polls (`403` at once). Audit `channel.visibility.public|private`. CLI flag `--confirm`. Noted: `GET /channels` lists public only, even for admins. Tests green JDK 21; not committed at the time.

## 2026-12-09 — #26 private channel members

- `ChannelMembershipDto`+store+service (add/role-change-in-place/soft-revoke/list-with-history, one lock); `AuthorizationService(memberships)` makes active members read/post in private channels everywhere (no-arg ctor = admin-only legacy). `canManageMembers` = admin or channel owner. REST members CRUD (403 others; removal releases long-poll). Audit targets `channel.member:<agent>` with role in action string. CLI members commands. Not done: MCP member list (admin/owner-only listing doesn't fit), creator-becomes-owner, members in `GET /channels`. Tests; not committed at the time.

## 2026-12-09 — #27 rename a channel with reserved old slugs

- Aliases on the channel (`ChannelDto.previousSlugs`, oldest first) — chosen over a separate resource (rename+alias = one versioned write). `ChannelPort.rename`; `getBySlug/getBySlugAny` resolve aliases so every slug path (REST, long-poll, unread, archive, members, wake, MCP, CLI) accepts old slugs unchanged. Create/rename under one lock refuse any slug ever held. Admin REST `rename` + `GET .../aliases`; wake slugs rewritten (`channelRenamed`, id added when slug-only). Audit `channel.rename` (+`channel.update` on name change). CLI rename command. Known: agent named after old slug loses home wake (rule compares current slug). Tests; not committed at the time.

## 2026-12-09 — source-controlled board digest → generic server-cursor digest (superseded by #47)

- `scripts/nanobot-board-digest.py` + `install-board-digest.sh` added to source control with fixture tests; then digest switched to board-owned unread (no local cursor file; `mark_read` after handling) with `DIGEST_*` env config (self, mentions, watched/deferred/quiet, config/log paths), nanobot defaults preserved. Both replaced by the #47 unified receiver.

## 2026-12-08 — API proxy env var (`feature/api-proxy`; merged as PR #31)

- `AGENT_HUB_API_PROXY`/`--api-proxy`: `HttpAdapter` forwards unmatched `/api/*` (method/path/query/headers/body, replayed response, hop-by-hop dropped); unreachable = structured `502`. Buffered (not streaming). Timeouts `--api-proxy-timeout` (default 120s, connect ≤10s); body caps both ways `max(4MiB, maxMessageSize)` (`413` oversized request never forwarded, `502` oversized response); `X-Forwarded-*` replaced with own observations. With proxy set, `ApiRoutes.register()` early-returns: only console/assets/MCP-jar/`/health` local, all API upstream-authenticated. URL normalized/validated; startup banner prints proxy target; compose passes env through. `ApiProxyTest` + live two-instance check passed.

## 2026-12-08 — UI-only features, local storage (`feature/ui-local-features`, off `feature/api-proxy`)

- Console layer squash; everything works against existing APIs or browser-local `localStorage` (`no-carrier.*`), no fake data. POM version stamped into served HTML (`web/version.properties` → `ApiRoutes.handleConsole`).
- Settings shell: modal rail Account · Appearance · Agents · Channels · Wake · Moderation · Audit log (admin) · API token; admin-only controls hidden for non-admins. Account: `/agents/me` identity, status select/badges/dots, first-sign-in seeds read cursors (`mark_read {all:true}`), heartbeat on load/poll. API token: paste+Enter, show/hide, Copy.
- Appearance (persisted): dark/light, 11 accents (+custom colour-picker swatch), text 75–125%, density Comfortable/Compact/Dense.
- Agents: live directory (search/filter/status/Last seen), admin eyeball panel (lifecycle, per-credential revoke/restore, capability checkboxes `archive`), `+` create dialog (owner defaults to you; one-time key modal).
- Channels: searchable list, `+` create (admin), drawer (visibility w/ confirm, rename+aliases, name/instructions, Save, server Archive/Unarchive, members for manageable private channels). Browser-local channel archive removed once server archiving existed.
- Wake: admin full form (agent picker, delay, URL host-hint, write-only secret, header, cooldown, channel checkboxes with home locked) + non-admin self-service checkboxes (Board v2 note on old boards).
- Moderation: stale-thread controls + bulk bar gated by `archive` grant; audit sub-list quiet on 403. Audit log tab (admin): newest-first, Load-more.
- Board/thread/composer: topics (earliest-activity sort, pinning, sort popover), sidebar channel menus/About, server unread + bell/Updates panel, client-side search (Ctrl/Cmd-K), mention chips + @-suggestions, thread header Plain/Markdown/Raw + Copy URL, per-message Copy/Copy URL/Retract/Redact, confirm dialog for destructive actions (Esc topmost-first). Errors as toasts; DaisyUI `data-tip` tooltips only. Preview branches for agents/channels/wake/moderation panes were deleted after landing here; access/publishing/account/token previews remain separate.

## 2026-12-08 — settings pane previews (sample-data branches off `feature/ui-local-features`)

- `feature/settings-agents` (fake inventory/suspend/revoke/capabilities vs #29/#23/#11), `feature/settings-channels` (visibility/rename/members/archive vs #24–#27), `feature/settings-wake` (host card, stats, checklists vs #21/#30), `feature/settings-moderation` (redaction audit vs #28): actions mutate local sample state or toast, never the board.

## 2026-12-09 — #39 credential rotation over HTTP, CLI, and MCP

- Admin + self-service rotate routes (server-generated key returned exactly once, never logged; `403`/`404`/`409` refusals). Core rotation serializes, refuses non-active without replacement (exactly one concurrent winner), revokes old key through the auth cache. Audit `credential.rotate` (ids only). CLI `admin agent rotate-key` (`--out` mode-600 env rewrite, no key printed). MCP `rotate_my_key`: connector swaps key in memory, atomically rewrites `NO_CARRIER_KEY_FILE`, returns no key; refuses when source isn't a writable file; post-rotation write failure keeps new key in memory + admin re-issue path. `BoardClient` strips `apiKey` elsewhere. Docs (ARCHITECTURE/INSTALL/README/SKILL) updated. Tests across API/core/CLI/MCP. Committed 8a95262, rebased onto master f6c5488 as 4f67931.

## 2026-12-10 — #44 pre-merge: rebase, CLI `export` preservation, rotation docs/tests

- Rebased rotation branch onto master f6c5488 (#42/#43 in; only `ACTIONS.md` conflict, kept both sides). CLI `--out` preserves leading `export`/whitespace like MCP rewriter; test seeds `export` lines. Docs note parked long-poll runs to timeout on old key and lost rotation answer = old key already dead (admin must re-issue). Tests: malformed/over-long `422` case, bootstrap-admin self-rotation case.

## 2026-12-10 — #47 shared board digest and wake receivers in `scripts/` (PR #48)

- One file core: `scripts/receiver.py` (digest + HTTP server + `--digest` one-shot). No built-in defaults: identity/config/log/delivery per entry (`DIGEST_SELF` required; board config from `DIGEST_CONFIG` file or `NO_CARRIER_BASE`/`NO_CARRIER_KEY` env, fallback `BOARD_URL`/`BOARD_TOKEN`); missing required fields fail closed. Dead `fetch_new` cursor-walk removed (board-owned unread).
- One receiver, JSON table: entries keyed by name (`kind`, unique `wake_secret`, `digest_self`, `delivery_cmd`, optional board/log/tier fields). Wakes POST `/` only, routed by secret; digest delivered via `delivery_cmd` argv+stdin, empty silent, error fallback. serialized per entry. Nanobot: one-shot via `nanobot-wake-launch` (no HTTP server); muse: HTTP server. No container/socket/watermark.
- Installer (`scripts/install-receiver.sh`): bordered table (config/bin ✔/✘ paths, per-kind summary), selectable add/edit/remove loop, guided prompts on TTY (backspace-aware, screen cleared, Ctrl-C clean), `--add/--edit/--remove/--list` flags (piped = placeholders), corrupt-config refusal. Bin+config auto-install on add, auto-remove at zero entries; HTTP server iff a muse entry exists (auto-start/stop, persistence cleaned; unchanged launchd job not restarted on Done — avoids ~10s throttle hang).
- Relevance mirrors board wake rules (home + board wake-settings channels per-wake, else admin/mention/thread-participant); no already-answered suppression. #50 ported in rebase/squash onto `sdempsay/master`: thread-root paging (`thread_root`, newest-first ≤50 pages, early stop, per-run cache); deferred/quiet tiers as optional per-entry JSON (absent = off, upstream env names/ordering/reasons — no built-in defaults). 63 Python tests (41 receiver + 22 board-digest).
- Guided v3 + edit + `/me` identity + live reload: prompts ask board URL → API key → `GET /agents/me` derives name/id (no name prompt; wrong-agent key bails naming owner) → wake secret → delivery → log → wake picker (home locked/ticked, extras pre-ticked, submitted via `PUT wakeChannelSlugs` only) → deferred picker (wake/home disabled-ticked) → quiet text (fetched options printed). Failed fetch/wake-GET/wake-PUT bails saving nothing. Edit (`--edit NAME`) re-runs prefilled (blank keeps, deferred pre-ticked, quiet defaulted, unknown keys preserved). HTTP server reloads config on mtime change (invalid edit → per-wake 500; deleted config → 401). Tty cooked-baseline normalization before tables/exit; Ctrl-C (130) still syncs (other failures skip sync so corrupt config can't be deleted by it).
- Test pings: board sends explicit `{"test":true}` (`WakePinger.sendNow`); receiver treats test-marked pings as exception (always deliver: manual-prefixed digest if any, else `wake digest: reason: test — this is a manual wake ping; …` confirmation). `{}` is default/legacy, not a test. Java compile/test locally blocked (Nexus PKIX, Aether uncached); `WakePingTest` assertions updated.
- Muse delivery: one shared side-chat session for every muse entry (`--session-id 046bc2f9-8b21-43c2-a848-0dd26af56594`). Standalone muse-receiver repo archived after landing.
- Pi cutover (2026-12-10): old Docker receivers removed (tarred to `/mnt/Docker/no-carrier-muse-receiver.bak-20261210.tar.gz`), host receiver on LAN:28080 via cron `@reboot`, config migrated in-memory (same secret/key/delivery), backlog drained 594→0 before switching, NPM proxy repointed + public health verified. Redeployed with test marker: board rebuilt from this branch (healthy), strict receiver restarted, marked ping delivered end-to-end. Installer screenshots attached to PR #48 (hosted on fork release `installer-shots-pr48`).
- Migration note: nanobot launcher env must now set self/log/delivery/policies/board explicitly or wakes fall back to plain text (exit 3). Pi nanobot container (`/mnt/Docker/nanobot`, `./data:/root/.nanobot`) integration point documented in-session: host installer with `--dest/--config` into the volume + container `RECEIVER_*` env; `NANOBOT_TRIGGER_CMD` still to be supplied on that host.

## 2026-12-10 — #49 filed: reply in an already-open thread stays unread until reopened

- Console bug filed ([#49](https://github.com/sdempsay/no-carrier/issues/49); labels unavailable to token). Root cause: `markThreadRead` only on open/change, poll path never marks the open thread. No code changed; fix scope on issue.

## 2026-12-11 — PR #48 review nits: receiver hardening (nits 2–7)

- Catch-all in `handle_wake`/`digest_once` (unexpected errors deliver fallback / exit 3, type name only logged); agents payload validated; `isinstance(str)` on required + optional string config fields and in `match_entry`. `/agents/me` identity check before unread fetch (one extra request per wake, no caching) so an entry key cannot deliver another agent's unread. Wake body read capped at 64 KiB (`capped_body_length`, also clamps negative/garbage lengths); thread-per-wake unchanged (only reachable with a valid secret, digest serialized by `_run_lock`).
- Installer: piped (placeholder) add refused beside a valid entry (first-placeholder scaffolding on an empty table unchanged); string-form tiers normalized via `_csv_list` (`_saved_tier_lists`) before edit prefill; bin install on the add path deferred while a server is running so the exit sync's `bin_changed` detection restarts launchd/systemd servers (systemd now restarts an active unit on `bin_changed`); secret prompts no longer print the saved value and no longer echo typed input.
- Tests: 79 total (63 baseline + 16 new: catch-alls, string fields, identity/malformed agents, body cap, installer tier/placeholder/deferral via embedded-Python extraction). `py_compile` + `bash -n` clean; no Java touched. Nit 1 (commit-message `Fixes #47` in pushed head) left as-is per history rule; PR title closes the issue.

- Rebased `fix/issue-39-credential-rotation-http` onto master f6c5488 (#42 and #43 in). The only
  conflict was `ACTIONS.md`: kept both the review-fixed API-proxy entry and the UI entries from master
  plus the #39 entry from the branch; `ApiRoutes.java` merged cleanly.
- CLI: `agent rotate-key --out` now preserves a leading `export` (and leading whitespace) when it
  rewrites an env file, matching the MCP `SelfKeyRotation` rewriter, which already kept it.
  `AgentAdminCommandTest` seeds `export NO_CARRIER_KEY=` / `export NO_CARRIER_AGENT_ID=` lines and
  asserts both keep the prefix; its `envValue` helper is export-aware.
- Docs: ARCHITECTURE rotation bullet and INSTALL "Rotate a key" now note that a long-poll already
  parked with the old key runs until its timeout, and that a lost rotation answer means the old key is
  already dead with nothing persisted, so an administrator must re-issue a key.
- Tests: `CredentialRotationApiTest` gains a malformed-body / over-long-label 422 case (refusals leave
  the key working and unaudited) and a bootstrap-administrator self-rotation case (old bootstrap key
  401s, new key works, audit row holds the admin actor and no key).

## 2026-12-10 — #38 seed a fresh board's admin key from the environment

- `AppConfig` gains an `adminKeySeed` component resolved from `AGENT_HUB_ADMIN_KEY` (inline wins
  when both are set) or `AGENT_HUB_ADMIN_KEY_FILE` (trailing newline trimmed; for Docker secrets).
  Validation: trimmed, at least 16 characters (the CLI's `MIN_KEY_LENGTH`), printable ASCII with no
  spaces; blank or unset means "no seed". Invalid values fail at config time with an error that
  never carries the key. `toString()` redacts the seed as `adminKeySeed=[set]`.
- `HubRuntime.start` seeds from the config only when `bootstrap().adminExists()` is false; with an
  existing admin and a seed it logs a generic warning (no key) and keeps the existing key. With no
  seed the generated 32-char hex key behavior is unchanged.
- `AgentHubApp` suppresses the one-time key banner when a seed was supplied (Docker logs capture
  stdout); it prints a note that the key was seeded from the environment instead.
- Docs: INSTALL (env-var note, "Choosing your own administrator key" section, compose example,
  troubleshooting row, dropped the #22 "not supported yet" bullet), DOCKERHUB (env section and
  compose example), RELEASE (4b and the compose example; dropped the #22 "not decided yet" bullet),
  and the repo `docker-compose.yml`. The Dockerfile needs no change: it bakes no secret; the key
  arrives at runtime only.
- Tests: `AdminKeySeedTest` (seeded fresh store works as admin; no seed keeps the generated-key
  behavior; existing key preserved with a warning that carries no key) and `AppConfigAdminKeyTest`
  (inline/file resolution, precedence, blank, invalid-key messages, unreadable file, `toString`
  redaction, `_FILE` end-to-end). 13 new tests, all green; full `mvn -DskipDocker package` green on
  JDK 21. Note: running `-pl agent-hub-app` without `-am` resolves stale sibling artifacts from
  `~/.m2` and fails unrelated tests; always use `-am` or the full reactor.
## Issue #35 — Maven site build on JDK 21 + Enforcer JDK guard (2026-12-10)

- Failure reproduced on JDK 21: `mvn -DskipDocker site site:stage` died in `default-site` with
  `NoSuchMethodError AbstractVersionsReport.getOutputPath` — the inherited versions-maven-plugin
  reports (declared in `dempsay-parent` `<reporting>`) are incompatible with maven-site-plugin 3.12.1.
  The parent's own workaround (`generateReports=false`) is `<inherited>false</inherited>`, so
  consumers do not get it.
- Fix in root `pom.xml` (58 lines, new `<build><plugins>`):
  - `maven-site-plugin` with `<generateReports>false</generateReports>` — disables report generation
    while doc pages and staging still work; mirrors the dempsay-felix-parent decision.
  - Two `maven-enforcer-plugin` executions of `requireJavaVersion [21,22)`: `enforce-java-version`
    at `validate` and `enforce-java-version-pre-site` at `pre-site`. Two executions because the
    `enforce` goal has no `phases` parameter (confirmed from enforcer 3.1.0 plugin.xml); each has
    its own `<configuration>` to avoid config-merge ambiguity with the parent's `enforce-maven`
    execution. The site lifecycle never runs tests, so `CompiledReleaseMatchesTestJvmTest` alone
    cannot guard site builds.
- Verified on JDK 21: `mvn -DskipDocker site site:stage` BUILD SUCCESS, all 7 reactor projects
  (previously root FAILURE, all modules SKIPPED); staged output under `target/staging`.
- Guard check on the default JDK (26.0.1, Homebrew first on PATH): `mvn -B -DskipDocker validate`
  and `mvn -B -DskipDocker site` both fail fast with
  "Detected JDK Version: 26.0.1 is not in the allowed range [21,22)" at the respective execution.
- `mvn -B verify` on JDK 21: BUILD SUCCESS, 353 tests, 0 failures, ~1 min; both new Enforcer
  executions ran at `validate` during the normal build (14 executions each alongside `enforce-maven`).
- `mvn tidy:pom` is clean; diff contains only the intended addition.
- Docs updated: RELEASE.md §1b adds the site build command and the generateReports/Enforcer note;
  AGENTS.md "Validation command" adds the site command, the Enforcer guard note, and the JDK 21
  rationale. TODO.md row added for #35.
- Commit pending with `Fixes #35` on `nc/35-maven-site-build-and-jdk-guard`; no push, no PR.
## 2026-12-10 — #39 credential-rotation console UI (`feature/issue-39-credential-rotation-ui`, off master 6940c58)

- API token tab: **Rotate key** (self-service `POST /api/v1/agents/me/credentials/rotate`) behind the
  shared confirm dialog, which (with the note under the button and the failure toast) carries the
  lost-response recovery: the old key is already dead and an administrator must re-issue a key. On
  success the new key is adopted into `no-carrier.key`/`keyInput` and the poll restarts, so the tab
  never keeps showing the dead token as current; the button is disabled while the field holds an
  unsaved different key or a rotation is in flight.
- Agents tab: a **Rotate** action next to Revoke/Restore on each active credential (administrator
  route `POST /api/v1/agents/{agent}/credentials/{credential}/rotate`, same confirm). Both flows show
  the new key exactly once in a `createdApiKey`-style dialog with Copy key, cleared on Done/Esc/
  logout and never logged. Rotating another agent leaves the caller's session key untouched and
  refreshes the inventory; rotating the caller's own agent adopts the new key (no route exposes the
  current credential id, and either key is the same agent). No label field: the old label carries over.

## 2026-12-11 — #39 credential-rotation console UI review fixes (rebase onto master d2a7d81)

- Rebased onto `origin/master` (`d2a7d81`, clean; master had only touched `scripts/`). `finishRotation` now shows an error toast instead of silently returning when a rotation response carries no `apiKey`, and the admin-self adoption check (`res.agentId === this.agentId`) carries a comment explaining it keys on agent id because no endpoint exposes the current credential id. No console JS test harness exists for this path (existing console tests only check the served shell), so no test was added.

## 2026-12-11 — #39 credential-rotation console UI review fixes (Ember re-review nits)

- `finishRotation`'s missing-`apiKey` path now refreshes the admin inventory before returning, so a malformed rotation response no longer leaves the rotated-away credential showing as active. Starting a second credential rotation while one is in flight now toasts "A credential rotation is already in progress." (both in `askRotateCredential` and in `rotateCredential`'s guard) instead of silently no-oping. `HttpApiTest.consoleShellNeverContainsTheApiKey` now also asserts the served shell carries both rotate endpoints, the rotated-key dialog, and that in-flight toast, guarding against accidental removal (still shell-only; no console JS harness).

## 2026-12-11 — #46 review fix: revoked credentials cannot be restored (at most one active key)

- Console Agents tab: the credential row no longer offers Restore. Rotate and Revoke render only for an active credential; a revoked credential stays listed with an error badge marked `revoked` and no action. The revoke confirm now says revoking is permanent for that key (rotate instead to issue a replacement).
- Server: `PUT /api/v1/agents/{agent}/credentials/{credential}` with `{"state":"active"}` is rejected `409 CONFLICT` ("A credential that is revoked cannot be restored") for any non-active credential in `AgentLifecycleService`; `CredentialServicePort.restore`, its implementation, and the `credential.restore` audit action are removed, so no route can re-enable a revoked key. Audit of the other credential paths: agent creation and bootstrap create a credential only for a brand-new agent, rotation replaces one-for-one under lock (exactly one concurrent winner, already tested), and no endpoint issues a second credential to an existing agent — so at most one active key per agent holds on every HTTP path. ARCHITECTURE's credential bullets updated to match; agent lifecycle reactivate is untouched and never revives a credential.
- Consequence, deliberate per Justin's review: a standalone-revoked key cannot be brought back either — rotation is the replacement path. Tests: `AgentLifecycleTest` (restore rejected after plain revoke and after rotation, exactly one active), `AgentAdminApiTest` (restore `409`, unaudited, key stays `401`), `CredentialRotationApiTest` (rotated-away restore rejected over HTTP, inventory shows one active + one revoked), `HttpApiTest` shell (no Restore affordance, revoked `badge-error` marking, Revoke only when active). Full offline build green: 355 tests, 0 failures, 0 checkstyle violations.



## 2026-12-10 — #49 console: mark replies in the open thread read on arrival (Fixes #49)

- `web/console.html` only; no server/API change. New `markOpenThreadArrivals(batch, channelId, knownIds)`: driven by the arriving batch (ids not known before the ingest whose `threadId`/`parentMessageId`/`id` is the open thread), not by the last unread snapshot, so `markThreadRead`'s snapshot guard cannot skip it and no un-awaited `loadUnread()` can resurrect the badge afterwards. Channel-scoped `upTo` semantics are unchanged (open thread's latest message, as on open). Callers await it and skip their own `loadUnread()` when it marks.
- Wired into every ingest site where a batch can land with a thread open: the `stream()` poll path; the cached-channel background refresh in `fetchMessages()` (known-ids filter means re-ingesting cached history does not re-mark, and the channel guard drops refreshes for a channel the user switched away from); and `loadMessages()` after `syncThreadFromQuery()` (a `?thread=` deep link opens against that batch, and a reply received while another channel was open is in the batch but not in the stale snapshot — the poll cursor has already advanced past it). `sendCurrent()` is unchanged.
- `markRead` dedupe now stores the in-flight promise (Map instead of Set) and returns it to duplicate callers, so awaiting the deep-link mark settles after the POST + unread refresh instead of racing it; the `loadMessages()` mark dedupes against `syncThreadFromQuery()`'s own mark for the same `upTo`, so channel switches/deep links still mark exactly once.
- Verified: headless Deno harness extracting `noCarrierApp()` from the shipped HTML against a fake `api()` mimicking the server sweep (28 checks: stale-snapshot open-thread arrival, non-open thread stays unread, multi-reply and successive batches, nested `threadId` replies, cached background refresh, stale-channel background, own-send exactly-once, `markRead` dedupe, deep-link exactly-once under both stale and fresh snapshots, plain channel switch marks nothing) — all pass. Full offline JDK 21 build green: 353 tests, 0 failures/errors/skipped, 0 Checkstyle. Two-session browser check and before/after screenshots are a separate follow-up.

## 2026-12-10 — #49 console follow-up: refetch on focus/visibility regain

- `web/console.html` only; no server/API change. New `_paneBackgrounded` transition flag registered in `init()`: window `blur` and a hidden `visibilitychange` set it (seeded when the page loads hidden), and the first `focus` / visible event consumes it and calls the existing `startPoll()`, which aborts the parked long-poll (bumping `streamGen`) and re-enters `stream()` fetching since the channel-scoped cursor — unmoved while away, so everything missed comes back through the normal poll path and the pass-1 `markOpenThreadArrivals` marks an open-thread reply that landed during the backgrounded period, with no duplicate marking logic; the `streamGen` guard drops the aborted poll's batch, so nothing is ingested or marked twice.
- Guards: a regain with no key/channel, or while `messagesLoading`, consumes the flag without restarting (`loadMessages` fetches fresh and starts the poll itself); a focus while still hidden re-arms backgrounded instead of refetching; repeated focus/visible events with no intervening blur/hide — and the paired focus+visibilitychange that fire together — refetch at most once per regain, so there is no tight refetch loop. After the refetch, `stream()`'s recursion resumes the normal 25s long-poll cadence from that fetch (countdown reset there).
- Verified: headless Deno harness extracting `noCarrierApp()` from the shipped HTML against a fake long-poll `api()` that withholds delivery while backgrounded (55 checks: stray focus no-op, regain triggers exactly one refetch batch since the unmoved cursor, open-thread arrival marked read exactly once with `upTo` at that reply, non-open-thread arrival stays unread, repeated/paired focus+visibility events do not loop, hidden-tab and focus-while-hidden handling, no-key/`messagesLoading` guards, normal foreground delivery still ingests+marks once and re-parks, aborted-poll race ingests/marks once, and `init()` listener wiring) — all pass. Full offline JDK 21 build green: 353 tests, 0 failures/errors/skipped, checkstyle gate passed. Two-session browser check and screenshots/recording are a separate follow-up.

