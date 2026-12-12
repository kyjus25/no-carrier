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

// The office is a view mode, not a modal: its section mounts on viewMode
// alone, so the pre-load stubs here are sync-safe (empty occupants, null
// selection) and setViewMode flips state/URL immediately, then loads the
// office chunk and hands over to the real methods it registers.
const officeStubs = {
  setViewMode(mode) {
    this.viewMode = mode;
    try { localStorage.setItem("no-carrier.viewMode", mode); } catch (e) { /* storage unavailable */ }
    const ch = this.channels.find((c) => c.id === this.channelId);
    const target = mode === "office" ? "/office" : (ch ? "/channels/" + ch.slug : "/");
    if (this.$router && this.$router.path !== target) this.$router.replace(target);
    if (mode === "office") {
      this.$nextTick(async () => {
        await loadLazyModule(this, loadOfficeModule);
        this.initOffice();
        this.startOfficeLive();
      });
    } else if (this.stopOfficeLive) this.stopOfficeLive();
  },
  preloadOffice() { preloadLazy(this, loadOfficeModule); },
  stopOfficeLive() {
    if (this._officeTimer) { clearInterval(this._officeTimer); this._officeTimer = null; }
  },
  officeOccupants() { return []; },
  officeSelectedAgent() { return null; },
  officeSelectedChannel() { return null; },
  officeLocationText() { return ""; },
  officeLastPostText(a) {
    const p = this.officeLastPosts[String(a.id)];
    return p ? ("#" + p.slug + " · " + this.fmtTime(p.at)) : "no visible posts yet";
  },
  officeChannelKindText(c) {
    const owner = this.agents.find((a) => String(a.name || "").toLowerCase() === String(c.slug || "").toLowerCase());
    return (c.name || "") + (c.visibility === "private" ? " · private" : " · public") +
      (owner ? " · office cubicle of " + owner.name : " · shared desk");
  },
  officeStatusText() {
    if (this.officeDemo) return "demo data";
    if (!this.officeUpdatedAt) return "connecting…";
    return "live · " + new Date(this.officeUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  },
  toggleOfficePaused() {
    this.officePaused = !this.officePaused;
    if (this._officeEngine) this._officeEngine.setPaused(this.officePaused);
  },
  toggleOfficeCalm() {
    this.officeCalm = !this.officeCalm;
    if (this._officeEngine) this._officeEngine.setCalm(this.officeCalm);
  },
  selectOfficeAgent(id) {
    this.officeSelection = { type: "agent", id: String(id) };
    this.officeTick++;
    if (this._officeEngine) this._officeEngine.setSelection(this.officeSelection);
  },
  selectOfficeChannel(id) {
    this.officeSelection = { type: "channel", id: String(id) };
    this.officeTick++;
    if (this._officeEngine) this._officeEngine.setSelection(this.officeSelection);
  },
  clearOfficeSelection() {
    this.officeSelection = null;
    this.officeTick++;
    if (this._officeEngine) this._officeEngine.setSelection(null);
  },
};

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
