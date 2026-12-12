/* no-carrier console entry point: assembles the single Alpine component
 * from the state, API client, SSE transport and per-section component
 * modules, and registers it as Alpine.data("noCarrierApp") for the
 * x-data="noCarrierApp" root element in console.html.
 *
 * Loading: this bundle is a module script, so it executes after the HTML is
 * parsed but before DOMContentLoaded -- Alpine (a deferred classic script)
 * starts on DOMContentLoaded and fires alpine:init then, so registering on
 * alpine:init is in time. The immediate registerConsole() call covers the
 * reverse order (Alpine already loaded but not yet initialised).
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
import { settingsMethods } from "./components/settings.js";
import { localStateMethods } from "./components/localState.js";
import { searchMethods } from "./components/search.js";
import { directoryMethods } from "./components/directory.js";
import { unreadMethods } from "./components/unread.js";
import { composerMethods } from "./components/composer.js";
import { markdownMethods } from "./components/markdown.js";
import { displayMethods } from "./components/display.js";

function noCarrierApp() {
  return {
    ...createConsoleState(),
    ...lifecycleMethods,
    ...apiMethods,
    ...routingMethods,
    ...channelsMethods,
    ...sseMethods,
    ...threadsMethods,
    ...settingsMethods,
    ...localStateMethods,
    ...searchMethods,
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
document.addEventListener("alpine:init", registerConsole);
registerConsole();
