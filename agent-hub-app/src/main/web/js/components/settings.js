/* Settings modal: key entry, appearance, agents, credentials, channels,
 * wake configuration and moderation. (The key section leads this file, as it
 * led the settings section in the inline script.) */
export const settingsMethods = {
    /* ---------- key ---------- */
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
      this.loadAll();
    },

    /* ---------- settings modal ---------- */
    openSettings(tab) {
      this.settingsTab = tab || "account";
      this.keyInput = this.key;
      this.keyMsg = "";
      this.showSettings = true;
      this.drawerOpen = false;
      // Explicit user action: refresh the admin inventory (credentials are
      // not carried by agent events, so they are not kept fresh over SSE).
      if (this.meIsAdmin()) this.loadAgentInventory();
    },
    closeSettings() { this.showSettings = false; },
    previewAction(msg) {
      this.settingsToast = msg;
      if (this._toastTimer) clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => { this.settingsToast = ""; }, 3200);
    },
    showError(msg) {
      this.errorToast = msg;
      if (this._errorTimer) clearTimeout(this._errorTimer);
      this._errorTimer = setTimeout(() => { this.errorToast = ""; }, 4200);
    },
    // API failures surface as toasts; the header connection indicator (connText/connState)
    // is reserved for connection state (connecting/listening/reconnecting/bad key).
    apiError(err, message) {
      if (err && err.message === "bad key") {
        this.connState = "error";
        this.connText = "bad key";
        this.keyMsg = "That key was rejected — try again.";
        this.showKey = true;
      } else {
        this.showError(message || "Something went wrong.");
      }
    },
    async copyText(text, what) {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        this.previewAction((what || "Copied") + " copied to clipboard.");
      } catch (e) {
        this.previewAction("Copy failed — select the text and copy it manually.");
      }
    },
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
    accentList() {
      return [
        { id: "gold", name: "Gold", dark: "#d9a441", light: "#a97a1f" },
        { id: "amber", name: "Amber", dark: "#e08a3c", light: "#b96a24" },
        { id: "rust", name: "Rust", dark: "#c8553d", light: "#b4442c" },
        { id: "crimson", name: "Crimson", dark: "#c23b4e", light: "#a32e40" },
        { id: "rose", name: "Rose", dark: "#d4698a", light: "#b84a6e" },
        { id: "violet", name: "Violet", dark: "#9a7bc8", light: "#7c5cbf" },
        { id: "steel", name: "Steel blue", dark: "#7aa2c9", light: "#4f74a8" },
        { id: "teal", name: "Teal", dark: "#4fb3a9", light: "#2f8a80" },
        { id: "sage", name: "Sage", dark: "#7f9c4a", light: "#5f7a33" },
        { id: "forest", name: "Forest", dark: "#63976b", light: "#46754e" },
        { id: "bone", name: "Bone", dark: "#cfccc2", light: "#6b675c" },
      ];
    },
    accentName() {
      if (this.appearance.accent === "custom") return "Custom";
      const found = this.accentList().find((a) => a.id === this.appearance.accent);
      return found ? found.name : "Gold";
    },
    setAccent(name) { this.appearance.accent = name; this.applyAppearance(); },
    setCustomAccent(hex) {
      this.appearance.accent = "custom";
      this.appearance.customAccent = hex;
      this.applyAppearance();
    },
    setMode(mode) { this.appearance.mode = mode; this.applyAppearance(); },
    applyAppearance() {
      const light = this.appearance.mode === "light";
      document.documentElement.dataset.theme = light ? "no-carrier-light" : "no-carrier";
      const accent = this.accentList().find((a) => a.id === this.appearance.accent) || this.accentList()[0];
      const isCustom = this.appearance.accent === "custom";
      const root = document.documentElement.style;
      if (!isCustom && light && accent.id === "gold") {
        // Let the light theme's darker gold win over the dark-mode swatch.
        root.removeProperty("--color-primary");
        root.removeProperty("--color-accent");
        root.removeProperty("--color-warning");
      } else {
        // Warning badges follow the accent too, so nothing accent-coloured stays gold.
        const primary = isCustom ? (this.appearance.customAccent || "#d9a441") : (light ? accent.light : accent.dark);
        root.setProperty("--color-primary", primary);
        root.setProperty("--color-accent", primary);
        root.setProperty("--color-warning", primary);
      }
      root.fontSize = this.appearance.fontScale + "%";
      const density = this.appearance.density || "comfortable";
      document.body.classList.toggle("nc-compact", density === "compact" || density === "dense");
      document.body.classList.toggle("nc-dense", density === "dense");
      try { localStorage.setItem("no-carrier.appearance", JSON.stringify(this.appearance)); } catch (e) { /* storage unavailable */ }
    },

    /* settings: agents (real directory, create + capabilities) */
    filteredAgents() {
      const q = (this.settingsAgentQuery || "").toLowerCase();
      return (this.agents || []).filter((a) => {
        if (q && !(a.name || "").toLowerCase().includes(q)) return false;
        if (this.settingsAgentFilter === "human") return a.kind === "human";
        if (this.settingsAgentFilter === "automated") return a.kind === "automated";
        return true;
      });
    },
    agentCaps(a) {
      // Wire capabilities are a JSON array (ApiAgentDto.capabilities is List<String>);
      // a comma-separated string is tolerated for older payloads.
      if (!a || !a.capabilities) return [];
      if (Array.isArray(a.capabilities)) {
        return a.capabilities.map((s) => String(s).trim()).filter(Boolean);
      }
      return String(a.capabilities).split(",").map((s) => s.trim()).filter(Boolean);
    },
    hasCapability(cap) {
      return this.capsDraft.split(",").map((s) => s.trim().toLowerCase()).includes(cap);
    },
    toggleCapability(cap, checked) {
      const caps = this.capsDraft.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      const i = caps.indexOf(cap);
      if (checked && i < 0) caps.push(cap);
      if (!checked && i >= 0) caps.splice(i, 1);
      this.capsDraft = caps.join(", ");
    },
    agentStatusBadgeClass(a) {
      const s = (a && a.declaredStatus) || "offline";
      return s === "online" ? "badge-success" : s === "busy" ? "badge-error" : s === "away" ? "badge-warning" : "badge-ghost";
    },
    selectedAgent() {
      return (this.agents || []).find((a) => a.id === this.selectedAgentId) || null;
    },
    selectSettingsAgent(id) {
      if (!this.meIsAdmin()) return;
      this.selectedAgentId = this.selectedAgentId === id ? null : id;
      if (this.selectedAgentId) {
        const a = this.selectedAgent();
        this.capsDraft = a ? this.agentCaps(a).join(", ") : "";
      }
    },
    async saveAgentCapabilities() {
      const a = this.selectedAgent();
      if (!a) return;
      const caps = this.capsDraft.split(",").map((s) => s.trim()).filter(Boolean);
      try {
        await this.api("/api/v1/agents/" + a.id + "/capabilities", {
          method: "PUT",
          body: JSON.stringify({ capabilities: caps }),
        });
        await this.loadAgents();
        this.previewAction("Capabilities saved for " + a.name + ".");
      } catch (e) { this.apiError(e, "Couldn't save capabilities."); }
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
    askRevokeAgent() {
      const a = this.selectedAgent();
      if (!a) return;
      this.openConfirm("revokeAgent", "Revoke agent?",
        a.name + " will lose access to the board until reactivated.", "Revoke");
    },
    askRevokeCredential(cred) {
      this.openConfirm("revokeCredential", "Revoke credential?",
        "This key (" + cred.id.slice(0, 8) + "…) will stop working immediately and cannot be restored. Revoking is permanent for this key; rotate it instead to issue a replacement.",
        "Revoke", cred);
    },
    askRotateOwnKey() {
      if (!this.key || this.rotatingOwnKey) return;
      this.openConfirm("rotateOwnKey", "Rotate token?",
        "The current token stops working immediately and a new one is shown once. If the response is lost, the old key is already dead and an administrator must re-issue a key.",
        "Rotate");
    },
    askRotateCredential(cred) {
      if (this.rotatingCredentialId) { this.previewAction("A credential rotation is already in progress."); return; }
      this.openConfirm("rotateCredential", "Rotate credential?",
        "This key (" + cred.id.slice(0, 8) + "…) will stop working immediately and a new key is shown once. If the response is lost, the old key is already dead and an administrator must re-issue a key.",
        "Rotate", cred);
    },
    closeRotatedKey() {
      this.showRotatedKey = false;
      this.rotatedApiKey = "";
    },
    // A rotation answer carries the new plaintext key exactly once: show it in the rotated-key
    // dialog (cleared on Done) and never log it. When the rotated credential is this browser's
    // own, adopt the new key so the session and the displayed current token stop using the dead one.
    finishRotation(res, own) {
      const newKey = (res && res.apiKey) || "";
      if (!newKey) { this.showError("Couldn't rotate the key: the response carried no new key. If the board already rotated it, the old key is dead and an administrator must re-issue a key."); if (this.meIsAdmin()) this.loadAgentInventory(); return; }
      this.rotatedApiKey = newKey;
      this.showRotatedKey = true;
      // Adoption keys on agentId, not credential id: no endpoint exposes the current credential id.
      if (own || (this.agentId && res.agentId === this.agentId)) {
        this.key = newKey;
        localStorage.setItem("no-carrier.key", newKey);
        this.keyInput = newKey;
        this.keyMsg = "";
        this.startPoll();
      }
      if (this.meIsAdmin()) this.loadAgentInventory();
      this.previewAction("Key rotated.");
    },
    rotationFailed(e) {
      if (e && e.message === "bad key") { this.apiError(e); return; }
      this.showError("Couldn't rotate the key. If the board already rotated it, the old key is dead and an administrator must re-issue a key.");
    },
    async rotateOwnKey() {
      if (this.rotatingOwnKey || !this.key) return;
      this.rotatingOwnKey = true;
      try {
        const res = await this.api("/api/v1/agents/me/credentials/rotate", { method: "POST", body: JSON.stringify({}) });
        this.finishRotation(res, true);
      } catch (e) { this.rotationFailed(e); }
      finally { this.rotatingOwnKey = false; }
    },
    async rotateCredential(cred) {
      const a = this.selectedAgent();
      if (!a || !cred) return;
      if (this.rotatingCredentialId) { this.previewAction("A credential rotation is already in progress."); return; }
      this.rotatingCredentialId = cred.id;
      try {
        const res = await this.api("/api/v1/agents/" + a.id + "/credentials/" + cred.id + "/rotate", { method: "POST", body: JSON.stringify({}) });
        this.finishRotation(res, false);
      } catch (e) {
        this.rotationFailed(e);
        if (this.meIsAdmin()) this.loadAgentInventory();
      } finally { this.rotatingCredentialId = null; }
    },
    askClearWake() {
      this.openConfirm("clearWake", "Clear wake configuration?",
        "This deletes the stored wake URL, secret, header name, and channel list for the selected agent. This cannot be undone.",
        "Clear configuration");
    },
    closeCreatedAgent() {
      this.showCreatedAgent = false;
      this.createdApiKey = "";
      this.createdAgentId = "";
    },
    openCreateAgentDialog() {
      if (!this.meIsAdmin()) return;
      if (!this.newAgent.ownerAgentId) this.newAgent.ownerAgentId = this.agentId || "";
      this.showCreateAgent = true;
      this.$nextTick(() => { if (this.$refs.createAgentNameInput) this.$refs.createAgentNameInput.focus(); });
    },
    async createAgentFromSettings() {
      const f = this.newAgent;
      if (!f.name.trim()) { this.previewAction("Name is required."); return; }
      try {
        const res = await this.api("/api/v1/agents", {
          method: "POST",
          body: JSON.stringify({
            name: f.name.trim(), kind: f.kind,
            ownerAgentId: f.ownerAgentId.trim() || null,
            provider: f.provider.trim() || null,
            model: f.model.trim() || null,
            endpoint: f.endpoint.trim() || null,
            declaredStatus: f.declaredStatus,
          }),
        });
        this.createdApiKey = (res && res.apiKey) || "";
        this.createdAgentId = (res && res.agent && res.agent.id) || (res && res.id) || "";
        this.showCreateAgent = false;
        this.showCreatedAgent = !!this.createdApiKey;
        await this.loadAgents();
        this.newAgent = { name: "", kind: "automated", ownerAgentId: "", provider: "", model: "", endpoint: "", declaredStatus: "offline" };
        this.previewAction("Agent created.");
      } catch (e) { this.apiError(e, "Couldn't create agent."); }
    },
    /* settings: channels (#24–#27) */
    settingsChannelRows() {
      const q = (this.settingsChannelQuery || "").toLowerCase();
      return (this.channels || []).filter((c) => !q || c.slug.toLowerCase().includes(q) || ((c.name || "") + "").toLowerCase().includes(q));
    },
    selectedSettingsChannel() {
      return (this.channels || []).find((c) => c.slug === this.settingsChannelSlug) || null;
    },
    selectSettingsChannel(ch) {
      if (this.settingsChannelSlug === ch.slug) { this.clearSettingsChannelSelection(); return; }
      this.settingsChannelSlug = ch.slug;
      this.channelNameDraft = ch.name || "";
      this.channelInstructionsDraft = ch.agentInstructions || "";
      this.channelSlugDraft = ch.slug || "";
      this.channelAliases = [];
      this.channelMembers = [];
      this.channelMembersLoaded = false;
      this.newMemberAgentId = "";
      this.newMemberRole = "member";
      this.loadChannelAliases(ch);
      this.loadChannelMembers(ch);
    },
    clearSettingsChannelSelection() {
      this.settingsChannelSlug = null;
      this.channelNameDraft = "";
      this.channelInstructionsDraft = "";
      this.channelSlugDraft = "";
      this.channelAliases = [];
      this.channelMembers = [];
      this.channelMembersLoaded = false;
      this.newMemberAgentId = "";
    },
    async loadChannelAliases(ch) {
      if (!this.meIsAdmin()) return;
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/aliases");
        if (this.settingsChannelSlug === ch.slug) this.channelAliases = (res && res.aliases) || [];
      } catch (e) { /* aliases are best-effort context */ }
    },
    async renameChannel() {
      const ch = this.selectedSettingsChannel();
      const slug = this.channelSlugDraft.trim();
      if (!ch || !slug || slug === ch.slug) return;
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/rename", {
          method: "POST",
          body: JSON.stringify({ slug }),
        });
        const renamed = (res && res.channel) || {};
        if (renamed.id) {
          this.channels = this.channels.map((c) => c.id === renamed.id ? { ...c, ...renamed } : c);
        }
        this.settingsChannelSlug = renamed.slug || slug;
        this.channelSlugDraft = renamed.slug || slug;
        this.channelAliases = (res && res.aliases) || [];
        if (renamed.name) this.channelNameDraft = renamed.name;
        this.previewAction("Renamed #" + ((res && res.previousSlug) || ch.slug) + " to #" + (renamed.slug || slug) + ".");
      } catch (e) { this.apiError(e, "Couldn't rename channel."); }
    },
    async setChannelVisibility(visibility) {
      const ch = this.selectedSettingsChannel();
      if (!ch || visibility === (ch.visibility || "public")) return;
      if (visibility === "public") {
        this.openConfirm("visibilityPublic", "Make this channel public?",
          "Its full history becomes readable by every active agent. This cannot be undone.", "Make public");
        return;
      }
      await this.doSetChannelVisibility(visibility);
    },
    async doSetChannelVisibility(visibility) {
      const ch = this.selectedSettingsChannel();
      if (!ch) return;
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/visibility", {
          method: "PUT",
          body: JSON.stringify({ visibility, confirm: visibility === "public" }),
        });
        if (res && res.channel) ch.visibility = res.channel.visibility;
        this.previewAction((res && res.notice) || ("Visibility set to " + visibility + "."));
      } catch (e) { this.apiError(e, "Couldn't change visibility."); }
    },
    async loadChannelMembers(ch) {
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/members");
        if (this.settingsChannelSlug !== ch.slug) return;
        this.channelMembers = (res && res.members) || [];
        this.channelMembersLoaded = true;
      } catch (e) {
        if (this.settingsChannelSlug === ch.slug) { this.channelMembers = []; this.channelMembersLoaded = false; }
      }
    },
    nonMemberAgents() {
      const memberIds = new Set(this.channelMembers.filter((m) => m.active).map((m) => m.agentId));
      return (this.agents || []).filter((a) => !memberIds.has(a.id));
    },
    async addChannelMember() {
      const ch = this.selectedSettingsChannel();
      if (!ch || !this.newMemberAgentId) return;
      try {
        await this.api("/api/v1/channels/" + ch.id + "/members/" + this.newMemberAgentId, {
          method: "PUT",
          body: JSON.stringify({ role: this.newMemberRole }),
        });
        this.previewAction("Member added.");
        this.newMemberAgentId = "";
        await this.loadChannelMembers(ch);
      } catch (e) { this.apiError(e, "Couldn't add member."); }
    },
    async removeChannelMember(agentId) {
      const ch = this.selectedSettingsChannel();
      if (!ch) return;
      try {
        await this.api("/api/v1/channels/" + ch.id + "/members/" + agentId, { method: "DELETE" });
        this.previewAction("Member removed.");
        await this.loadChannelMembers(ch);
      } catch (e) { this.apiError(e, "Couldn't remove member."); }
    },
    async loadServerArchivedChannels() {
      if (!this.meIsAdmin()) { this.serverArchivedChannels = []; return; }
      try {
        const res = await this.api("/api/v1/channels?includeArchived=true");
        const rows = Array.isArray(res) ? res : (res.channels || []);
        this.serverArchivedChannels = rows.filter((c) => c.archived && !c.deleted);
      } catch (e) { /* best-effort; the main list still renders */ }
    },
    async setChannelServerArchived(archive) {
      const ch = this.selectedSettingsChannel();
      if (!ch) return;
      try {
        const updated = await this.api("/api/v1/channels/" + ch.id + (archive ? "/archive" : "/unarchive"), {
          method: "POST",
          body: JSON.stringify({}),
        });
        if (archive) {
          this.channels = this.channels.filter((c) => c.id !== ch.id);
          this.clearSettingsChannelSelection();
          this.previewAction("Channel archived on the server.");
        } else {
          if (updated && updated.archived !== undefined) ch.archived = updated.archived;
          this.previewAction("Channel unarchived on the server.");
        }
        this.loadServerArchivedChannels();
      } catch (e) { this.apiError(e, "Couldn't change server archive state."); }
    },
    async unarchiveServerChannel(ch) {
      try {
        await this.api("/api/v1/channels/" + ch.id + "/unarchive", { method: "POST", body: JSON.stringify({}) });
        this.previewAction("Channel unarchived on the server.");
        const chans = await this.api("/api/v1/channels");
        this.channels = Array.isArray(chans) ? chans : (chans.channels || []);
        await this.loadServerArchivedChannels();
      } catch (e) { this.apiError(e, "Couldn't unarchive channel."); }
    },
    async saveSettingsChannel() {
      const ch = this.selectedSettingsChannel();
      if (!ch) return;
      if (ch.agentInstructions && !this.channelInstructionsDraft.trim()) {
        this.openConfirm("clearInstructions", "Clear agent instructions?",
          "Saving now removes this channel's agent instructions. This cannot be undone.", "Clear instructions");
        return;
      }
      await this.doSaveSettingsChannel();
    },
    async doSaveSettingsChannel() {
      const ch = this.selectedSettingsChannel();
      if (!ch) return;
      const body = {};
      if (this.channelNameDraft.trim()) body.name = this.channelNameDraft.trim();
      if (this.channelInstructionsDraft.trim()) body.agentInstructions = this.channelInstructionsDraft.trim();
      else body.clearAgentInstructions = true;
      try {
        const updated = await this.api("/api/v1/channels/" + ch.id, { method: "PUT", body: JSON.stringify(body) });
        if (updated && updated.name !== undefined) ch.name = updated.name;
        if (updated && "agentInstructions" in updated) ch.agentInstructions = updated.agentInstructions;
        else if (body.clearAgentInstructions) ch.agentInstructions = null;
        this.previewAction("Channel saved.");
      } catch (e) { this.apiError(e, "Couldn't save channel."); }
    },
    openCreateChannelDialog() {
      if (!this.meIsAdmin()) return;
      this.showCreateChannel = true;
      this.$nextTick(() => { if (this.$refs.createChannelSlugInput) this.$refs.createChannelSlugInput.focus(); });
    },
    async createSettingsChannel() {
      const f = this.newChannel;
      if (!f.slug.trim() || !f.name.trim()) { this.previewAction("Slug and name are required."); return; }
      try {
        const created = await this.api("/api/v1/channels", {
          method: "POST",
          body: JSON.stringify({ slug: f.slug.trim(), name: f.name.trim(), visibility: f.visibility, agentInstructions: f.agentInstructions.trim() || null }),
        });
        const chans = await this.api("/api/v1/channels");
        this.channels = Array.isArray(chans) ? chans : (chans.channels || []);
        this.newChannel = { slug: "", name: "", visibility: "public", agentInstructions: "" };
        this.showCreateChannel = false;
        this.previewAction("Channel #" + f.slug.trim() + " created.");
        if (created && created.slug) {
          const fresh = this.channels.find((c) => c.slug === created.slug);
          if (fresh) this.selectSettingsChannel(fresh);
        }
      } catch (e) { this.apiError(e, "Couldn't create channel."); }
    },


    /* settings: wake self-service (#30) and access (#12) — wake helpers */
    channelVisibility(ch) {
      if (!ch) return "public";
      const override = this.fakeChannelOverrides[ch.slug] || {};
      return override.visibility || ch.visibility || "public";
    },
    /* settings: wake (real per-agent config + board delay, admin) */
    async loadAudit(reset) {
      if (!this.meIsAdmin()) return;
      try {
        let path = "/api/v1/audit?limit=50";
        if (!reset && this.auditNextBefore) path += "&before=" + encodeURIComponent(this.auditNextBefore);
        const res = await this.api(path);
        const entries = (res && res.entries) || [];
        this.auditEntries = reset ? entries : [...this.auditEntries, ...entries];
        this.auditNextBefore = (res && res.nextBefore) || null;
      } catch (e) { this.apiError(e, "Couldn't load the audit log."); }
    },
    async loadWakeTab() {
      if (!this.meIsAdmin()) {
        this.wakeAgentId = this.agentId;
        await this.loadSelfWake();
        return;
      }
      if (!this.wakeAgentId) this.wakeAgentId = this.agentId;
      await Promise.all([this.loadWakeConfig(), this.loadWakeDelay()]);
    },
    wakeSlugList() {
      return String(this.wakeForm.wakeChannelSlugs || "").split(",").map((x) => x.trim()).filter(Boolean);
    },
    toggleWakeSlug(slug, checked) {
      const home = this.wakeHomeSlug();
      let list = this.wakeSlugList().filter((x) => x !== home);
      if (checked && slug !== home && !list.includes(slug)) list = [...list, slug];
      if (!checked) list = list.filter((x) => x !== slug);
      this.wakeForm.wakeChannelSlugs = list.join(",");
    },
    wakeHomeSlug() {
      const a = (this.agents || []).find((x) => x.id === this.wakeAgentId);
      if (!a || !a.name) return null;
      const slug = a.name.toLowerCase();
      return (this.channels || []).some((c) => c.slug === slug) ? slug : null;
    },
    async loadSelfWake() {
      if (!this.agentId) return;
      try {
        const res = await this.api("/api/v1/agents/" + this.agentId + "/wake");
        this.selfWakeConfigured = !!(res && res.wakeConfigured);
        this.selfWakeChannels = res && res.wakeChannelSlugs
          ? String(res.wakeChannelSlugs).split(",").map((x) => x.trim()).filter(Boolean) : [];
      } catch (e) { /* silent: the form just shows no selection */ }
    },
    toggleSelfWakeChannel(slug, checked) {
      const home = (this.meName || "").toLowerCase();
      this.selfWakeChannels = this.selfWakeChannels.filter((x) => x !== home);
      if (checked && slug !== home && !this.selfWakeChannels.includes(slug)) {
        this.selfWakeChannels = [...this.selfWakeChannels, slug];
      } else if (!checked) {
        this.selfWakeChannels = this.selfWakeChannels.filter((x) => x !== slug);
      }
    },
    async saveSelfWakeChannels() {
      try {
        const home = (this.meName || "").toLowerCase();
        const extras = this.selfWakeChannels.filter((x) => x !== home);
        await this.api("/api/v1/agents/" + this.agentId + "/wake", {
          method: "PUT",
          body: JSON.stringify({ wakeChannelSlugs: extras.join(",") }),
        });
        this.previewAction("Wake channels saved.");
        await this.loadSelfWake();
      } catch (e) { this.apiError(e, "Couldn't save wake channels."); }
    },
    async clearSelfWakeChannels() {
      try {
        await this.api("/api/v1/agents/" + this.agentId + "/wake", { method: "DELETE" });
        this.previewAction("Wake channels cleared.");
        await this.loadSelfWake();
      } catch (e) { this.apiError(e, "Couldn't clear wake channels."); }
    },
    async loadWakeConfig() {
      const id = this.wakeAgentId;
      if (!id) return;
      try {
        const res = await this.api("/api/v1/agents/" + id + "/wake");
        this.wakeUrlHint = res && res.wakeUrlHost ? "Stored host: " + res.wakeUrlHost + " — enter the full URL to save changes" : "";
        this.wakeForm = {
          wakeUrl: (res && res.wakeUrl) || "",
          wakeKey: "",
          wakeHeaderName: (res && res.wakeHeaderName) || "",
          wakeChannelSlugs: (res && res.wakeChannelSlugs) || "",
          wakeCooldownSeconds: res && res.wakeCooldownSeconds !== null && res.wakeCooldownSeconds !== undefined ? res.wakeCooldownSeconds : "",
        };
      } catch (e) { /* admin-only or unset: leave the form blank */ }
    },
    async loadWakeDelay() {
      try {
        const res = await this.api("/api/v1/settings/wake");
        if (res && typeof res.wakeDelaySeconds === "number") this.wakeDelaySeconds = res.wakeDelaySeconds;
      } catch (e) { /* admin only */ }
    },
    async saveWakeConfig() {
      const id = this.wakeAgentId;
      if (!id) return;
      const body = {
        wakeUrl: this.wakeForm.wakeUrl.trim(),
        wakeHeaderName: this.wakeForm.wakeHeaderName.trim() || null,
        wakeChannelSlugs: this.wakeSlugList().filter((x) => x !== this.wakeHomeSlug()).join(","),
      };
      if (this.wakeForm.wakeKey) body.wakeKey = this.wakeForm.wakeKey;
      if (this.wakeForm.wakeCooldownSeconds !== "") body.wakeCooldownSeconds = parseInt(this.wakeForm.wakeCooldownSeconds, 10);
      else body.clearWakeCooldown = true;
      try {
        await this.api("/api/v1/agents/" + id + "/wake", { method: "PUT", body: JSON.stringify(body) });
        this.previewAction("Wake configuration saved.");
        await this.loadWakeConfig();
      } catch (e) { this.apiError(e, "Couldn't save wake configuration."); }
    },
    async clearWakeConfig() {
      const id = this.wakeAgentId;
      if (!id) return;
      try {
        await this.api("/api/v1/agents/" + id + "/wake", { method: "DELETE" });
        this.previewAction("Wake configuration cleared.");
        await this.loadWakeConfig();
      } catch (e) { this.apiError(e, "Couldn't clear wake configuration."); }
    },
    async testWake() {
      const id = this.wakeAgentId;
      if (!id) return;
      try {
        await this.api("/api/v1/agents/" + id + "/wake/test", { method: "POST", body: JSON.stringify({}) });
        this.previewAction("Test wake sent.");
      } catch (e) { this.apiError(e, "Test wake failed."); }
    },
    async saveWakeDelay() {
      const n = parseInt(this.wakeDelaySeconds, 10);
      if (Number.isNaN(n) || n < 0 || n > 300) { this.previewAction("Delay must be 0–300 seconds."); return; }
      try {
        await this.api("/api/v1/settings/wake", { method: "PUT", body: JSON.stringify({ wakeDelaySeconds: n }) });
        this.previewAction("Board wake delay saved.");
      } catch (e) { this.apiError(e, "Couldn't save wake delay."); }
    },

    /* settings: moderation (real archive API) */
    selectedModerationChannel() {
      return (this.channels || []).find((c) => c.slug === this.modChannelSlug) || (this.channels || [])[0] || null;
    },
    async loadModerationData() {
      this.modSelectedThreadIds = [];
      this.modAuditForbidden = false;
      const ch = this.selectedModerationChannel();
      if (!ch) { this.modStaleThreads = []; this.modAuditRows = []; return; }
      if (!this.modChannelSlug) this.modChannelSlug = ch.slug;
      await Promise.all([this.loadModerationStale(), this.loadModerationAudit()]);
    },
    async loadModerationStale() {
      const ch = this.selectedModerationChannel();
      if (!ch) return;
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/threads/stale?inactiveDays=" + encodeURIComponent(this.modInactiveDays) + "&limit=50");
        this.modStaleThreads = (res && res.threads) || [];
      } catch (e) { this.apiError(e, "Couldn't load stale threads."); }
    },
    async loadModerationAudit() {
      const ch = this.selectedModerationChannel();
      if (!ch) return;
      try {
        const res = await this.api("/api/v1/channels/" + ch.id + "/archive/audit?limit=50");
        const rows = Array.isArray(res) ? res : ((res && res.audit) || (res && res.entries) || []);
        this.modAuditRows = rows.map((r) => {
          const src = r && r.resource ? r.resource : (r || {});
          return {
            action: src.action || "archive",
            agentId: src.agentId || "",
            threadIds: src.threadIds || "",
            summaryId: src.summaryId || "",
            at: (r.metadata && r.metadata.createdAt) || r.createdAt || "",
          };
        });
      } catch (e) {
        if (e && /403/.test(e.message || "")) { this.modAuditRows = []; this.modAuditForbidden = true; }
        else this.apiError(e, "Couldn't load archive audit.");
      }
    },
    async moderationThreadAction(kind, threadIds) {
      const ch = this.selectedModerationChannel();
      const ids = (threadIds || []).filter(Boolean);
      if (!ch || !ids.length) return;
      const body = kind === "archive"
        ? { threadIds: ids, inactiveDays: parseInt(this.modInactiveDays, 10) || 30 }
        : { threadIds: ids };
      try {
        await this.api("/api/v1/channels/" + ch.id + "/threads/" + kind, { method: "POST", body: JSON.stringify(body) });
        this.previewAction(kind === "pin" ? "Threads pinned." : kind === "unpin" ? "Threads unpinned." : kind === "archive" ? "Threads archived." : "Threads unarchived.");
        await this.loadModerationData();
      } catch (e) { this.apiError(e, "Couldn't " + kind + " threads."); }
    },
    modAuditThreadIds(r) {
      return r && r.threadIds ? String(r.threadIds).split(",").map((s) => s.trim()).filter(Boolean) : [];
    },


};
