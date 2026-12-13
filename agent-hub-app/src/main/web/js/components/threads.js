/* Threads and composer: opening a thread, posting, markdown-ish rendering
 * helpers used by the thread pane. */
export const threadsMethods = {
    /* ---------- threads / composer ---------- */
    selectTopic(id) {
      // Clicking the open thread again deselects it.
      if (this.openThreadId === id) { this.closeThread(); return; }
      // Lock every topic row to the line count it has right now (wide list),
      // so opening the thread panel cannot grow a row to an extra line.
      this.lockTopicLines();
      this.openThreadId = id;
      this.showThreadViewMenu = false;
      this.markThreadRead(id);
      this.mobileView = "thread";
      this.scrollPanes(this.topicSort === "activity-asc");
      this.$router.replace(this.threadUrl(id));
    },
    closeThread() {
      this.openThreadId = null;
      this.showThreadViewMenu = false;
      this.mobileView = "topics";
      this.$router.replace(this.threadUrl(null));
      this.$nextTick(() => this.unlockTopicLines());
    },
    // Measure each topic body's visible line count and clamp it there, so a
    // narrower list (thread panel open) ellipsizes instead of wrapping.
    lockTopicLines() {
      const root = this.$refs.topicsScroll;
      if (!root) return;
      root.querySelectorAll(".topic-body").forEach(el => {
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
        const lines = Math.max(1, Math.round(el.clientHeight / lh));
        el.style.webkitLineClamp = lines;
        el.style.lineClamp = lines;
      });
    },
    unlockTopicLines() {
      const root = this.$refs.topicsScroll;
      if (!root) return;
      root.querySelectorAll(".topic-body").forEach(el => {
        el.style.webkitLineClamp = "";
        el.style.lineClamp = "";
      });
    },
    // The thread rides in the query string (?thread=<id>) so a reload or
    // shared link restores it; the channel stays the route (/channels/:slug).
    threadUrl(id) {
      const ch = this.currentChannel();
      if (!ch) return this.$router.path;
      return id ? "/channels/" + ch.slug + "?thread=" + encodeURIComponent(id) : "/channels/" + ch.slug;
    },
    async removeMessage(msg, kind) {
      try {
        const updated = await this.api("/api/v1/messages/" + msg.id + "/" + kind, {
          method: "POST",
          body: JSON.stringify({}),
        });
        if (updated && updated.id) {
          const next = { ...this.records };
          next[updated.id] = { ...(next[updated.id] || {}), ...updated };
          this.records = next;
        }
        this.previewAction(kind === "redact" ? "Message redacted." : "Message retracted.");
      } catch (e) { this.apiError(e, kind === "redact" ? "Couldn't redact message." : "Couldn't retract message."); }
    },
    // Deep link to one message inside the open thread (?thread=<root>&message=<id>);
    // opening it flashes the matched reply, same as a search jump.
    messageUrl(messageId) {
      const ch = this.currentChannel();
      if (!ch || !this.openThreadId || !messageId) return window.location.origin + this.threadUrl(this.openThreadId);
      return window.location.origin + "/channels/" + ch.slug + "?thread=" + encodeURIComponent(this.openThreadId) + "&message=" + encodeURIComponent(messageId);
    },
    syncThreadFromQuery() {
      if (this.messagesLoading || !this.channelId) return;
      let tid = this.$router.query.thread;
      const mid = this.$router.query.message;
      // A bare ?message=<id> link: resolve the thread it belongs to.
      if (!tid && mid && this.records[mid]) {
        const m = this.records[mid];
        tid = m.threadId || m.parentMessageId || m.id;
      }
      if (!tid) { this._deepLinkKey = null; if (this.openThreadId) { this.openThreadId = null; this.mobileView = "topics"; } return; }
      const topic = this.records[tid];
      if (topic && !topic.parentMessageId && !topic.threadId) {
        // Landing on an archived thread (refresh/deep link) implies archived
        // topics should be shown, or the open row would vanish from the list.
        if (this.isArchivedTopic(tid)) this.showArchivedTopics = true;
        if (this.openThreadId !== tid) { this.openThreadId = tid; this.markThreadRead(tid); this.mobileView = "thread"; this.scrollPanes(this.topicSort === "activity-asc"); }
        const target = mid && this.records[mid];
        if (target && (mid === tid || target.threadId === tid || target.parentMessageId === tid)) {
          const key = tid + ":" + mid;
          if (this._deepLinkKey !== key) { this._deepLinkKey = key; this.highlightMessage(mid); }
        }
      } else {
        // Stale thread id (e.g. after a channel switch): close it and drop it from the URL.
        if (this.openThreadId) { this.openThreadId = null; this.mobileView = "topics"; }
        const ch = this.currentChannel();
        if (ch) this.$router.replace("/channels/" + ch.slug);
      }
    },
    highlightMessage(id) {
      let attempts = 0;
      const timer = setInterval(() => {
        attempts++;
        const el = document.querySelector('[data-message-id="' + id + '"]');
        if (el) {
          clearInterval(timer);
          el.scrollIntoView({ block: "center" });
          el.classList.remove("search-highlight");
          void el.offsetWidth;
          el.classList.add("search-highlight");
          setTimeout(() => el.classList.remove("search-highlight"), 2800);
        } else if (attempts > 40) {
          clearInterval(timer);
        }
      }, 150);
    },
    // Brief pulse on the "Listening" indicator each time a re-fetch lands.
    pulseActivity() {
      this.activityPulse = true;
      if (this._activityTimer) clearTimeout(this._activityTimer);
      this._activityTimer = setTimeout(() => { this.activityPulse = false; }, 1500);
    },
    async sendCurrent() {
      const body = this.composerText.trim();
      if (!body || !this.channelId || !this.key || this.sending) return;
      const targetChannel = this.channelId;
      const parent = this.openThreadId || null;
      let sent = false;
      this.sending = true;
      try {
        const created = await this.api("/api/v1/channels/" + targetChannel + "/messages", {
          method: "POST",
          body: JSON.stringify(parent ? { body, parentMessageId: parent } : { body }),
        });
        if (created && created.id && this.channelId === targetChannel) {
          this.ingest([created]);
          this.advanceCursor([created]);
          this.syncCache(targetChannel);
          // The server's unread sweep doesn't exclude your own messages, so
          // advance the cursor past the one you just sent or your own topic
          // immediately shows as unread.
          const sentChannel = this.channels.find((c) => c.id === targetChannel);
          if (sentChannel) this.markRead(sentChannel.slug, created.id);
        }
        // Only clear the input once the message is in the UI.
        this.composerText = "";
        this.scrollPanes();
        sent = true;
      } catch (err) {
        // Input keeps its text on failure — nothing to restore.
        this.apiError(err, "Send failed — your text is still in the composer.");
      } finally {
        this.sending = false;
        if (sent) {
          this.$nextTick(() => {
            this.renderComposer();
            if (this.$refs.composerInput) this.$refs.composerInput.focus();
          });
        }
      }
    },
    async changeStatus() {
      if (!this.agentId) return;
      const prev = this.lastStatus;
      const next = this.status;
      try {
        const updated = await this.api("/api/v1/agents/" + this.agentId + "/status", {
          method: "PUT",
          body: JSON.stringify({ declaredStatus: next }),
        });
        this.status = (updated && updated.declaredStatus) || next;
        this.lastStatus = this.status;
      } catch (err) {
        this.status = prev;
        this.apiError(err, "Status update failed.");
      }
    },

};
