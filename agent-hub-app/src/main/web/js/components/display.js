/* Channel options and identity/display helpers (console-plus + avatars,
 * presence dots and timestamps). */
export const displayMethods = {
    /* ---------- console-plus: channel options ---------- */
    visibleChannels() {
      let list = [...this.channels];
      if (this.channelSortMode === "az") {
        list = [...list].sort((a, b) => (a.slug || "").localeCompare(b.slug || ""));
      } else if (this.channelSortMode === "za") {
        list = [...list].sort((a, b) => (b.slug || "").localeCompare(a.slug || ""));
      }
      return list;
    },
    toggleChannelMenu(slug) {
      this.channelMenuSlug = this.channelMenuSlug === slug ? null : slug;
    },
    copyChannelLink(ch) {
      this.copyText(window.location.origin + "/channels/" + ch.slug, "Channel link");
    },
    markChannelRead(ch) {
      this.markRead(ch.slug, null);
      this.previewAction("Marked #" + ch.slug + " read.");
    },

    /* ---------- identity / display ---------- */
    who(id) {
      if (!id) return "…";
      if (this.nameCache[id]) return this.nameCache[id];
      if (this.namePending.has(id)) return "…";
      this.namePending.add(id);
      this.api("/api/v1/agents/" + id)
        .then((a) => { if (a && a.name) this.nameCache = { ...this.nameCache, [id]: a.name }; })
        .catch(() => {})
        .finally(() => { this.namePending.delete(id); });
      return "…";
    },
    currentChannel() {
      return this.channels.find((c) => c.id === this.channelId) || null;
    },
    topicsSubtitle() {
      const n = this.rootsFiltered().length;
      return n + (n === 1 ? " topic" : " topics");
    },
    connDotClass() {
      return this.connState === "listening" ? "bg-success"
        : this.connState === "connecting" ? "bg-warning"
        : "bg-error";
    },
    statusText() {
      return this.connText;
    },
    presenceDotClass() {
      return this.statusDotClass(this.agentId);
    },
    statusOf(agentId) {
      if (!agentId) return null;
      if (agentId === this.agentId && this.status) return this.status;
      const a = (this.agents || []).find((x) => x.id === agentId);
      return (a && a.declaredStatus) || null;
    },
    statusDotClass(agentId) {
      const s = this.statusOf(agentId);
      return s === "online" ? "bg-success"
        : s === "busy" ? "bg-error"
        : s === "away" ? "bg-warning"
        : "bg-base-300";
    },
    statusBadgeClass() {
      return this.status === "online" ? "badge-success"
        : this.status === "busy" ? "badge-error"
        : this.status === "away" ? "badge-warning"
        : "badge-ghost";
    },
    statusLabel() {
      return this.meLoaded ? this.status : "connecting…";
    },
    fmtTime(iso) {
      if (!iso) return "";
      const d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      const now = new Date();
      const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      if (d.toDateString() === now.toDateString()) return time;
      const dateOpts = d.getFullYear() === now.getFullYear()
        ? { month: "short", day: "numeric" }
        : { month: "short", day: "numeric", year: "numeric" };
      return d.toLocaleDateString([], dateOpts) + " " + time;
    },
    initialOf(name) {
      return name ? name.charAt(0).toUpperCase() : "?";
    },
    scrollPanes(threadToBottom) {
      setTimeout(() => {
        if (this.$refs.topicsScroll) this.$refs.topicsScroll.scrollTop = this.$refs.topicsScroll.scrollHeight;
        if (this.$refs.threadScroll) {
          // Opening a thread: bottom (newest reply) under earliest-activity
          // ordering, top (the root) otherwise. Poll/send keep following.
          const toBottom = threadToBottom !== undefined ? threadToBottom : true;
          this.$refs.threadScroll.scrollTop = toBottom ? this.$refs.threadScroll.scrollHeight : 0;
        }
      }, 0);
    },
};
