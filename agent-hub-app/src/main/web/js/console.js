/* no-carrier console entry point: assembles the single Alpine component
 * from the state, API client, SSE transport and per-section component
 * modules, and registers it as Alpine.data("noCarrierApp") for the
 * x-data="noCarrierApp" root element in console.html.
 *
 * Loading: this entry controls Alpine loading (console.html carries no
 * router/Alpine script tags, deferred or otherwise). It registers the
 * alpine:init listener first, then loads the router and Alpine builds
 * sequentially, so when the vendored Alpine auto-starts (queueMicrotask ->
 * Alpine.start()), its alpine:init dispatch runs registerConsole (and the
 * router plugin, which registers itself on the same event) before Alpine
 * walks the DOM and evaluates x-data="noCarrierApp". Registration therefore
 * provably precedes start, independent of module/deferred-script/network
 * ordering between separate script tags. The immediate registerConsole()
 * call is a no-op until window.Alpine exists.
 *
 * console.css is no longer imported here: the Tailwind build compiles
 * ../tailwind.css (which @imports ../console.css) into the served hashed
 * stylesheet, so esbuild emits only the JS bundle. */
import { createConsoleState } from "./state.js";
import { lifecycleMethods } from "./components/lifecycle.js";
import { apiMethods } from "./api.js";
import { routingMethods } from "./components/routing.js";
import { channelsMethods } from "./components/channels.js";
import { sseMethods } from "./sse.js";
import { threadsMethods } from "./components/threads.js";
import { localStateMethods } from "./components/localState.js";
import { directoryMethods } from "./components/directory.js";
import { unreadMethods } from "./components/unread.js";
import { composerMethods } from "./components/composer.js";
import { markdownMethods } from "./components/markdown.js";
import { displayMethods } from "./components/display.js";
import { lazyMethods, loadLazyModule, preloadLazy, loadSettingsModule, loadSearchModule, loadOfficeModule } from "./lazy.js";

// Secondary surfaces are code-split chunks, fetched on first use (or earlier
// when their trigger is hovered/focused): only the entry-point methods that
// are callable before the chunk loads get stubs here; everything else runs
// inside x-if-gated modals that mount only after the real method opened them.
const settingsStubs = lazyMethods(["openSettings", "closeSettings"], loadSettingsModule);
const searchStubs = lazyMethods(["openSearch", "closeSearch"], loadSearchModule);
const officeStubs = lazyMethods([
  "enterOffice",
  "leaveOffice",
  "selectOfficeAgent",
  "selectOfficeChannel",
  "clearOfficeSelection",
  "toggleOfficePause",
  "toggleOfficeCalm",
  "cycleOfficeBubbles",
  "officeZoomIn",
  "officeZoomOut",
  "officeResetView",
  "toggleOfficeFollow",
  "officeOpenInBoard",
], loadOfficeModule);

function noCarrierApp() {
  return {
    ...createConsoleState(),
    ...lifecycleMethods,
    ...apiMethods,
    ...routingMethods,
    ...channelsMethods,
    ...sseMethods,
    ...threadsMethods,
    ...settingsStubs,
    preloadSettings() { preloadLazy(this, loadSettingsModule); },
    ...localStateMethods,
    ...searchStubs,
    preloadSearch() { preloadLazy(this, loadSearchModule); },
    ...officeStubs,
    preloadOffice() { preloadLazy(this, loadOfficeModule); },
    officeOccupants(channelId) {
      return (this.officeOccupantsByChannel && this.officeOccupantsByChannel[channelId]) || [];
    },
    isOfficeSelectedChannel(channelId) {
      return !!(this.officeSelected && this.officeSelected.type === "channel"
        && this.officeSelected.channel && this.officeSelected.channel.id === channelId);
    },
    isOfficeSelectedAgent(agentId) {
      return !!(this.officeSelected && this.officeSelected.type === "agent"
        && this.officeSelected.agent && this.officeSelected.agent.id === agentId);
    },
    setViewMode(mode, opts) {
      const next = mode === "office" ? "office" : "board";
      const options = opts || {};
      this.viewMode = next;
      if (options.persist !== false && !this.officeDemo) {
        try { localStorage.setItem("no-carrier.viewMode", next); } catch (e) { /* storage unavailable */ }
      }
      if (options.syncUrl !== false && this.$router) {
        if (next === "office") {
          const suffix = this.officeDemo ? window.location.search : "";
          if (this.$router.path !== "/office") this.$router.replace("/office" + suffix);
        } else {
          const target = this.currentChannel() || (this.channels && this.channels[0]);
          const dest = target ? ("/channels/" + target.slug) : "/";
          if (this.$router.path !== dest) this.$router.replace(dest);
        }
      }
      if (next === "office") {
        this.officeLoading = !this._officeLoaded;
        loadLazyModule(this, loadOfficeModule).then(() => {
          this._officeLoaded = true;
          this.officeLoading = false;
          if (this.viewMode === "office") this.enterOffice();
        }).catch((err) => {
          this.officeLoading = false;
          console.error("Failed to load office view.", err);
        });
      } else if (this._officeLoaded && this.leaveOffice) {
        this.leaveOffice();
      }
    },
    onSidebarChannelClick(ch, ev) {
      if (this.viewMode !== "office") {
        this.drawerOpen = false;
        return;
      }
      if (ev) ev.preventDefault();
      this.channelId = ch.id;
      this.drawerOpen = false;
      this.selectOfficeChannel(ch.id);
    },
    // Sync no-op SSE hooks before the office chunk loads so Board mode never fetches it.
    notifyOfficeMessage() {},
    notifyOfficeState() {},
    notifyOfficeReconnect() {},
    ...directoryMethods,
    ...unreadMethods,
    ...composerMethods,
    ...markdownMethods,
    ...displayMethods,
  };
}

let registered = false;
function registerConsole() {
  if (registered || !window.Alpine) return;
  registered = true;
  window.Alpine.data("noCarrierApp", noCarrierApp);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load " + src));
    document.head.appendChild(script);
  });
}

// Registered before either script below is inserted (and console.html loads
// neither), so the listener is in place whenever Alpine.start() dispatches
// alpine:init, whenever that happens to be.
document.addEventListener("alpine:init", registerConsole);
registerConsole();
(async () => {
  try {
    await loadScript("/assets/alpinejs-router-1.3.5.min.js");
    await loadScript("/assets/alpinejs-3.15.0.min.js");
  } catch (err) {
    console.error("Failed to load Alpine.js; the console cannot start.", err);
  }
})();
