/* Component lifecycle: init() (localStorage appearance/key restore, Alpine
 * router watchers, pane listeners). Methods run with the component as `this`. */
import { loadLazyModule, loadSettingsModule } from "../lazy.js";

export const lifecycleMethods = {
    /* ---------- lifecycle ---------- */
    init() {
      // Alpine's router re-runs initTree on this element, which would fire
      // x-init a second time on the same component (duplicate loadAll fetches,
      // double-registered watchers/keydown). Run the body exactly once.
      if (this._initDone) return;
      this._initDone = true;
      try {
        const savedAppearance = JSON.parse(localStorage.getItem("no-carrier.appearance") || "null");
        if (savedAppearance) this.appearance = { ...this.appearance, ...savedAppearance };
        // Older stored appearance used a boolean compact toggle; map it onto density levels.
        if (!savedAppearance || !savedAppearance.density) {
          this.appearance.density = this.appearance.compact ? "compact" : "comfortable";
        }
      } catch (e) { /* fall back to defaults */ }
      this.applyAppearance();
      this.loadConsoleState();
      this.key = localStorage.getItem("no-carrier.key") || "";
      // alpinejs-router drives the channel from the URL: whenever the
      // route path changes, re-sync the channel from $router.params.
      this.$watch("$router.path", () => { this.syncFromRouter(); });
      this.$watch("$router.query.thread", () => { this.syncThreadFromQuery(); });
      this.$watch("$router.query.message", () => { this.syncThreadFromQuery(); });
      window.addEventListener("beforeunload", () => this.stopPoll());
      // Backgrounded/focused transitions drive the regain refetch (see
      // onPaneRegain): blur and hidden mark the pane backgrounded, the
      // first focus or visible event after that refetches once.
      window.addEventListener("blur", () => this.notePaneBackgrounded());
      window.addEventListener("focus", () => this.onPaneFocus());
      document.addEventListener("visibilitychange", () => this.onPaneVisibilityChange());
      if (this.isPaneHidden()) { this._paneBackgrounded = true; this._paneBackgroundedAt = Date.now(); }
      document.addEventListener("keydown", (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (this.showSearch) { this.closeSearch(); } else { this.openSearch(); } return; }
        if (e.key !== "Escape") return;
        if (this.showSearch) { this.closeSearch(); return; }
        if (this.showConfirm) { this.closeConfirm(); return; }
        if (this.showCreatedAgent) { this.closeCreatedAgent(); return; }
        if (this.showRotatedKey) { this.closeRotatedKey(); return; }
        if (this.showCreateAgent) { this.showCreateAgent = false; return; }
        if (this.showCreateChannel) { this.showCreateChannel = false; return; }
        if (this.showSettings) { this.closeSettings(); return; }
        if (this.showUpdatesPanel) { this.showUpdatesPanel = false; return; }
        if (this.showTopicOptions) { this.showTopicOptions = false; return; }
        if (this.showChannelAbout) { this.showChannelAbout = false; return; }
        if (this.showChannelSort) { this.showChannelSort = false; return; }
        if (this.showThreadViewMenu) { this.showThreadViewMenu = false; return; }
        if (this.channelMenuSlug) { this.channelMenuSlug = null; return; }
        if (this.showKey && this.key) { this.showKey = false; return; }
        if (this.viewMode === "office" && this.officeSelected) { this.clearOfficeSelection(); return; }
        if (this.openThreadId) this.closeThread();
      });
      const params = new URLSearchParams(window.location.search);
      const isDemo = params.get("demo") === "1";
      const isStill = params.get("still") === "1";
      const reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      if (isStill || reducedMotion) this.officeCalm = true;
      if (isStill) this.officeStill = true;
      if (isDemo) {
        this.officeDemo = true;
        this.showKey = false;
        this.connState = "listening";
        this.connText = "demo";
        this.meLoaded = true;
        this.meName = "operator";
        this.meKind = "human";
        this.channelsLoading = false;
        this.setViewMode("office", { persist: false, syncUrl: false });
        return;
      }
      const pathname = window.location.pathname || "/";
      const isOfficePath = pathname === "/office" || pathname === "/office.html";
      let savedMode = "board";
      try { savedMode = localStorage.getItem("no-carrier.viewMode") || "board"; } catch (e) { /* storage unavailable */ }
      if (isOfficePath || (pathname === "/" && savedMode === "office")) {
        this.setViewMode("office", { persist: false, syncUrl: pathname === "/" });
      }
      if (!this.key) { this.showKey = true; this.keyInput = ""; return; }
      this.loadAll();
    },

    askKey() { this.keyInput = this.key; this.keyMsg = ""; this.showKey = true; },
    saveKey() {
      const k = this.keyInput.trim();
      if (!k) { this.keyMsg = "Paste a key first."; return; }
      // Already connected with this key: avoid tearing down the active stream. But a
      // 401-stopped transport (sseTransport.client cleared) must restart, or re-entering the
      // same key would strand the console with no stream.
      if (k === this.key && this.meLoaded) {
        this.showKey = false; this.showSettings = false; this.keyMsg = "";
        if (!this.liveTransportHealthy()) this.ensureLiveTransport();
        return;
      }
      this.stopPoll();
      this.key = k;
      localStorage.setItem("no-carrier.key", k);
      this.showKey = false;
      this.showSettings = false;
      this.keyMsg = "";
      this.messageCache.clear();
      this._channelCursors = {};
      this._channelCursorKeys = {};
      this._channelCacheStale = {};
      this._unreadReadCursorByChannel = {};
      this._unreadLastLoadedAt = 0;
      this._unreadGen++;
      this._removedChannelUnread = {};
      this._sseOpenedOnce = false;
      this._sseOpenedSeq = 0;
      this._initialLoadPending = false;
      this._initialSnapshotDone = false;
      this._initialCatchUpOwed = false;
      this._sseFirstOpenReleasedWait = false;
      this._bufferedSseEvents = [];
      this.records = {};
      this.channelId = null;
      this.openThreadId = null;
      this.meLoaded = false;
      this.agentId = null;
      this.meName = "";
      this.meKind = "";
      this.searchIndex = null; this.searchIndexAt = 0; this.searchQuery = ""; this.searchResults = []; this.showSearch = false; this.unreadLoaded = false; this.unreadTotal = null;
      this.nameCache = {};
      this.namePending.clear();
      this.cursor = null;
      this.cursorMsg = null;
      if (this._officeRefreshTimer) { clearInterval(this._officeRefreshTimer); this._officeRefreshTimer = null; }
      this._officeLastMessages = {};
      this._officeLastMessagesLoaded = false;
      this.officeOccupantsByChannel = {};
      this.officeSelected = null;
      this.loadAll();
    },

    /* ---------- settings modal ---------- */
    logout() {
      this.stopPoll();
      localStorage.removeItem("no-carrier.key");
      this.key = "";
      this.keyInput = "";
      this.keyMsg = "";
      this.messageCache.clear();
      this._channelCursors = {};
      this._channelCursorKeys = {};
      this._channelCacheStale = {};
      this._unreadReadCursorByChannel = {};
      this._unreadLastLoadedAt = 0;
      this._unreadGen++;
      this._removedChannelUnread = {};
      this._sseOpenedOnce = false;
      this._sseOpenedSeq = 0;
      this._initialLoadPending = false;
      this._initialSnapshotDone = false;
      this._initialCatchUpOwed = false;
      this._sseFirstOpenReleasedWait = false;
      this._bufferedSseEvents = [];
      this.records = {};
      this.channelId = null;
      this.openThreadId = null;
      this.meLoaded = false;
      this.agentId = null;
      this.meName = "";
      this.meKind = "";
      this.searchIndex = null; this.searchIndexAt = 0; this.searchQuery = ""; this.searchResults = []; this.showSearch = false; this.unreadLoaded = false; this.unreadTotal = null;
      this.status = "online";
      this.lastStatus = "online";
      this.nameCache = {};
      this.namePending.clear();
      this.cursor = null;
      this.cursorMsg = null;
      this.channels = [];
      this.agents = [];
      this.closeRotatedKey();
      this.showSettings = false;
      this.showKey = true;
    },
    openConfirm(kind, title, body, label, payload) {
      this.confirmKind = kind;
      this.confirmTitle = title;
      this.confirmBody = body;
      this.confirmLabel = label || "Confirm";
      this.confirmPayload = payload || null;
      this.confirmDanger = true;
      this.showConfirm = true;
    },
    closeConfirm() {
      if (this.confirmKind === "visibilityPublic") {
        const ch = this.selectedSettingsChannel();
        const sel = document.querySelector("#nc-channel-edit-visibility");
        if (sel && ch) sel.value = ch.visibility || "public";
      }
      this.showConfirm = false;
      this.confirmKind = null;
      this.confirmPayload = null;
    },
    async confirmYes() {
      const kind = this.confirmKind;
      const payload = this.confirmPayload;
      this.closeConfirm();
      if (kind !== "redact" && kind !== "retract") await loadLazyModule(this, loadSettingsModule);
      if (kind === "redact") await this.removeMessage(payload, "redact");
      else if (kind === "retract") await this.removeMessage(payload, "retract");
      else if (kind === "revokeAgent") await this.setAgentLifecycle("revoked");
      else if (kind === "revokeCredential") await this.setCredentialState(payload, "revoked");
      else if (kind === "rotateOwnKey") await this.rotateOwnKey();
      else if (kind === "rotateCredential") await this.rotateCredential(payload);
      else if (kind === "clearWake") await this.clearWakeConfig();
      else if (kind === "visibilityPublic") await this.doSetChannelVisibility("public");
      else if (kind === "clearInstructions") await this.doSaveSettingsChannel();
    },
    askRemoveMessage(msg, kind) {
      this.openConfirm(kind,
        kind === "redact" ? "Redact message?" : "Retract message?",
        kind === "redact"
          ? "This permanently removes the message body for everyone. This cannot be undone."
          : "This permanently removes your message for everyone. This cannot be undone.",
        kind === "redact" ? "Redact" : "Retract", msg);
    },
    closeRotatedKey() {
      this.showRotatedKey = false;
      this.rotatedApiKey = "";
    },
    // A rotation answer carries the new plaintext key exactly once: show it in the rotated-key
    // dialog (cleared on Done) and never log it. When the rotated credential is this browser's
    // own, adopt the new key so the session and the displayed current token stop using the dead one.

};
