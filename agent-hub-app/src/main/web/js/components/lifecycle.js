/* Component lifecycle: init() (localStorage appearance/key restore, Alpine
 * router watchers, pane listeners). Methods run with the component as `this`. */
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
        if (this.openThreadId) this.closeThread();
      });
      if (!this.key) { this.showKey = true; this.keyInput = ""; return; }
      this.loadAll();
    },

};
