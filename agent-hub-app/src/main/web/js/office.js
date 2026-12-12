/* Pixel-art board office engine for the no-carrier console.
 * Draws the meeting room on a canvas: one shared desk per channel, an
 * office cubicle for a channel named after an agent, agents standing at
 * the desk of the last channel they posted in (busy/away/offline agents
 * in their own cubicle) and walking there when that changes. Presence is
 * derived by the caller and fed in with setData(); nothing is persisted.
 */
export function createOfficeView(canvas, hooks) {
  hooks = hooks || {};
  var ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  var tooltip = document.createElement('div');
  tooltip.hidden = true;
  tooltip.style.cssText = 'position:fixed;z-index:60;pointer-events:none;background:#17110d;' +
    'color:#f3e9d2;border:2px solid #574433;box-shadow:3px 3px 0 rgba(0,0,0,.5);' +
    'padding:.3rem .55rem;font-size:12px;max-width:280px;' +
    'font-family:ui-monospace,Menlo,monospace;';
  document.body.appendChild(tooltip);
  function choose(sel) {
    selection = sel;
    if (hooks.onSelect) hooks.onSelect({ type: sel.type, id: sel.id });
  }

  var W = 480;
  var WALL_H = 58;
  var CUB_W = 106, CUB_H = 78, CUB_PITCH = 100, CUB_COLS = 4, CUB_GAP = 8;
  var DESK_W = 104, DESK_H = 24, CELL_W = 140, CELL_H = 92, DESK_COLS = 3;
  var LOBBY_H = 48;
  var TILE = 8;
  var SPEED = 84;               // logical px per second
  var POLL_MS = 5000;
  var STALE_MS = 15 * 60 * 1000;
  var POST_FRESH_MS = 30 * 1000;


  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var paused = false;

  var agents = [];              // normalised agent records (with _lastPost)
  var agentsById = new Map();
  var channels = [];
  var channelsById = new Map();
  var cubByAgent = new Map();   // agentId -> cubicle layout record
  var cubByChannel = new Map(); // channelId -> cubicle layout record
  var sharedDesks = new Map();  // channelId -> desk layout record
  var layout = { H: 360, lobbyY: 300, lobbyFeetY: 336, doorX: 436, cubZoneY: 66, sharedZoneY: 180 };
  var blocked = null, gridCols = 0, gridRows = 0;
  var runtime = new Map();      // agentId -> sprite/movement state
  var queueState = {};          // desk key -> [agentId] persistent slot order
  var visualCache = new Map();
  var selection = null;         // {type:'agent'|'channel', id}
  var hoverAgentId = null;
  var sidebarDirty = false;
  var lastUpdatedAt = null;
  var demoEventIdx = 0;

  /* ---------- small helpers ---------- */

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function esc(s) {
    var d = document.createElement('div');
    d.textContent = s == null ? '' : String(s);
    return d.innerHTML;
  }
  function trunc(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }
  function hashStr(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
  function mixGrey(hex, amt) {
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    var t = 0x8a8378;
    r = Math.round(r + ((t >> 16 & 255) - r) * amt);
    g = Math.round(g + ((t >> 8 & 255) - g) * amt);
    b = Math.round(b + ((t & 255) - b) * amt);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function relTime(iso) {
    if (!iso) return 'never';
    var ms = Date.parse(iso);
    if (isNaN(ms)) return 'unknown';
    var s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (s < 10) return 'just now';
    if (s < 60) return s + 's ago';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60);
    if (h < 48) return h + 'h ago';
    return Math.floor(h / 24) + 'd ago';
  }
  function clockTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function isStale(a) {
    if (!a || !a.lastSeenAt) return false;
    var ms = Date.parse(a.lastSeenAt);
    return !isNaN(ms) && (Date.now() - ms) > STALE_MS &&
      (a.declaredStatus === 'online' || a.declaredStatus === 'busy');
  }
  function comparePos(aAt, aId, bAt, bId) {
    if (aAt !== bAt) return aAt < bAt ? -1 : 1;
    if (aId === bId) return 0;
    return aId < bId ? -1 : 1;
  }

  var SKINS = ['#f2c79b', '#d99e73', '#a96b43', '#7a4a2b', '#ffd9b3'];
  var HAIRS = ['#2b211b', '#5a3a22', '#8a5a2b', '#c9a227', '#8f8f8f', '#1f3a5f'];
  var SHIRTS = ['#d95f4b', '#4b7fd9', '#58a05c', '#e0a33e', '#8b6fd9', '#3fa7a0', '#d96fae', '#7b8a99'];
  var PANTS = ['#33415e', '#4a3325', '#2f2f35', '#5b4a68'];
  var SCREENS = ['#7fd4ff', '#9be07f', '#ffd97f', '#ff9f7f', '#c9a7ff'];
  var STATUS_COLORS = { online: '#7fc96b', busy: '#e05252', away: '#e8c33d', offline: '#8a8378' };

  function visualFor(a) {
    var key = String(a.id || a.name);
    var hit = visualCache.get(key);
    if (hit && hit.bot === (a.kind === 'automated')) return hit;
    var rng = rng32(hashStr(key));
    var v = {
      skin: pick(rng, SKINS), hair: pick(rng, HAIRS), hairStyle: Math.floor(rng() * 4),
      shirt: pick(rng, SHIRTS), pants: pick(rng, PANTS),
      cap: rng() < 0.22, glasses: rng() < 0.3, bot: a.kind === 'automated',
      screen: pick(rng, SCREENS), phase: rng() * 10
    };
    visualCache.set(key, v);
    return v;
  }
  function chanColor(ch) {
    return SCREENS[hashStr(ch.id || ch.slug) % SCREENS.length];
  }

  /* ---------- layout ---------- */

  function computeLayout() {
    // Home channel rule (same as the board's wake rule): slug == agent name.
    var bySlug = new Map();
    channels.forEach(function (c) { bySlug.set(String(c.slug || '').toLowerCase(), c); });

    cubByAgent = new Map();
    cubByChannel = new Map();
    var sortedAgents = agents.slice().sort(function (x, y) {
      return String(x.name).localeCompare(String(y.name));
    });
    var cubAgents = sortedAgents.filter(function (a) {
      var lc = String(a.lifecycleState || 'active').toLowerCase();
      var home = bySlug.get(String(a.name || '').toLowerCase());
      return lc === 'active' || lc === 'pending' || !!home;
    });

    var cubRows = cubAgents.length ? Math.ceil(cubAgents.length / CUB_COLS) : 0;
    var cubZoneY = WALL_H + 8;
    var cubStartX = Math.floor((W - (CUB_COLS * CUB_W + (CUB_COLS - 1) * CUB_GAP)) / 2);
    cubAgents.forEach(function (a, i) {
      var col = i % CUB_COLS, row = Math.floor(i / CUB_COLS);
      var x = cubStartX + col * (CUB_W + CUB_GAP);
      var y = cubZoneY + row * CUB_PITCH;
      var home = bySlug.get(String(a.name || '').toLowerCase()) || null;
      var deskW = CUB_W - 18, deskH = 20;
      var rec = {
        agentId: a.id, agent: a, channel: home,
        x: x, y: y, w: CUB_W, h: CUB_H,
        desk: { x: x + 9, y: y + CUB_H - 30, w: deskW, h: deskH }
      };
      cubByAgent.set(a.id, rec);
      if (home) cubByChannel.set(home.id, rec);
    });

    var sharedZoneY = cubRows ? cubZoneY + cubRows * CUB_PITCH + 6 : WALL_H + 16;
    var shared = channels.filter(function (c) { return !cubByChannel.has(c.id); })
      .slice().sort(function (x, y) { return String(x.slug).localeCompare(String(y.slug)); });
    var deskRows = shared.length ? Math.ceil(shared.length / DESK_COLS) : 0;
    var gridW = DESK_COLS * CELL_W;
    var gridX = Math.floor((W - gridW) / 2);
    sharedDesks = new Map();
    shared.forEach(function (c, i) {
      var col = i % DESK_COLS, row = Math.floor(i / DESK_COLS);
      var x = gridX + col * CELL_W + Math.floor((CELL_W - DESK_W) / 2);
      var y = sharedZoneY + row * CELL_H + 30;
      sharedDesks.set(c.id, { channel: c, x: x, y: y, w: DESK_W, h: DESK_H });
    });

    var lobbyY = sharedZoneY + Math.max(deskRows, 1) * CELL_H + 4;
    layout = {
      H: lobbyY + LOBBY_H + 10,
      cubZoneY: cubZoneY, sharedZoneY: sharedZoneY,
      lobbyY: lobbyY, lobbyFeetY: lobbyY + 30, doorX: W - 34
    };
    canvas.width = W;
    canvas.height = layout.H;
    buildBlocked();
  }

  function markRect(x, y, w, h) {
    var x0 = Math.max(0, Math.floor(x / TILE)), y0 = Math.max(0, Math.floor(y / TILE));
    var x1 = Math.min(gridCols - 1, Math.floor((x + w - 1) / TILE));
    var y1 = Math.min(gridRows - 1, Math.floor((y + h - 1) / TILE));
    for (var gy = y0; gy <= y1; gy++) for (var gx = x0; gx <= x1; gx++) blocked[gy * gridCols + gx] = 1;
  }
  function buildBlocked() {
    gridCols = Math.ceil(W / TILE);
    gridRows = Math.ceil(layout.H / TILE);
    blocked = new Uint8Array(gridCols * gridRows);
    markRect(0, 0, W, WALL_H);
    cubByAgent.forEach(function (cub) {
      markRect(cub.x, cub.y, 3, CUB_H - 4);
      markRect(cub.x + cub.w - 3, cub.y, 3, CUB_H - 4);
      markRect(cub.x, cub.y, cub.w, 4);
      markRect(cub.desk.x, cub.desk.y, cub.desk.w, cub.desk.h + 2);
    });
    sharedDesks.forEach(function (d) { markRect(d.x, d.y, d.w, d.h + 2); });
    markRect(layout.doorX + 4, layout.lobbyY + 2, 26, 12); // door-side table
  }
  function tileAt(x, y) {
    return {
      x: clamp(Math.floor(x / TILE), 0, gridCols - 1),
      y: clamp(Math.floor(y / TILE), 0, gridRows - 1)
    };
  }
  function findFreeTile(tx, ty) {
    if (!blocked[ty * gridCols + tx]) return { x: tx, y: ty };
    for (var r = 1; r <= 14; r++) {
      for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== r) continue;
        var nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= gridCols || ny >= gridRows) continue;
        if (!blocked[ny * gridCols + nx]) return { x: nx, y: ny };
      }
    }
    return { x: tx, y: ty };
  }

  /* Binary heap A* over the tile grid (4-way). */
  function findPath(sx, sy, ex, ey) {
    var s = findFreeTile((tileAt(sx, sy)).x, (tileAt(sx, sy)).y);
    var gTile = tileAt(ex, ey);
    var g = findFreeTile(gTile.x, gTile.y);
    var startI = s.y * gridCols + s.x, goalI = g.y * gridCols + g.x;
    if (startI === goalI) return [{ x: ex, y: ey }];
    var total = gridCols * gridRows;
    var gScore = new Float32Array(total).fill(Infinity);
    var came = new Int32Array(total).fill(-1);
    var closed = new Uint8Array(total);
    gScore[startI] = 0;
    var heapI = [startI], heapF = [Math.abs(s.x - g.x) + Math.abs(s.y - g.y)];
    function hPush(i, f) {
      heapI.push(i); heapF.push(f);
      var c = heapI.length - 1;
      while (c > 0) {
        var p = (c - 1) >> 1;
        if (heapF[p] <= heapF[c]) break;
        var ti = heapI[p], tf = heapF[p];
        heapI[p] = heapI[c]; heapF[p] = heapF[c];
        heapI[c] = ti; heapF[c] = tf; c = p;
      }
    }
    function hPop() {
      var topI = heapI[0], topF = heapF[0];
      var lastI = heapI.pop(), lastF = heapF.pop();
      if (heapI.length) {
        heapI[0] = lastI; heapF[0] = lastF;
        var c = 0;
        for (;;) {
          var l = c * 2 + 1, r = l + 1, m = c;
          if (l < heapI.length && heapF[l] < heapF[m]) m = l;
          if (r < heapI.length && heapF[r] < heapF[m]) m = r;
          if (m === c) break;
          var ti = heapI[m], tf = heapF[m];
          heapI[m] = heapI[c]; heapF[m] = heapF[c];
          heapI[c] = ti; heapF[c] = tf; c = m;
        }
      }
      return [topI, topF];
    }
    var found = false;
    while (heapI.length) {
      var popped = hPop();
      var cur = popped[0];
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goalI) { found = true; break; }
      var cx = cur % gridCols, cy = Math.floor(cur / gridCols);
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var d = 0; d < 4; d++) {
        var nx = cx + dirs[d][0], ny = cy + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= gridCols || ny >= gridRows) continue;
        var ni = ny * gridCols + nx;
        if (blocked[ni] && ni !== goalI) continue;
        var ng = gScore[cur] + 1;
        if (ng < gScore[ni]) {
          gScore[ni] = ng; came[ni] = cur;
          hPush(ni, ng + Math.abs(nx - g.x) + Math.abs(ny - g.y));
        }
      }
    }
    if (!found) return [{ x: ex, y: ey }];
    var rev = [], cur2 = goalI;
    while (cur2 !== -1) {
      rev.push({ x: (cur2 % gridCols) * TILE + TILE / 2, y: Math.floor(cur2 / gridCols) * TILE + TILE / 2 });
      if (cur2 === startI) break;
      cur2 = came[cur2];
    }
    rev.reverse();
    // compress collinear runs
    var pts = [{ x: sx, y: sy }];
    for (var i = 1; i < rev.length - 1; i++) {
      var p0 = rev[i - 1], p1 = rev[i], p2 = rev[i + 1];
      if (!((p0.x === p1.x && p1.x === p2.x) || (p0.y === p1.y && p1.y === p2.y))) pts.push(p1);
    }
    pts.push({ x: ex, y: ey });
    return pts.filter(function (p, i, arr) {
      return i === 0 || Math.abs(p.x - arr[i - 1].x) + Math.abs(p.y - arr[i - 1].y) > 1;
    });
  }

  /* ---------- where everybody should be ---------- */

  function inRoom(a) {
    return String(a.lifecycleState || 'active').toLowerCase() === 'active';
  }
  function desiredFor(a) {
    if (!inRoom(a)) return null;
    var status = String(a.declaredStatus || 'offline').toLowerCase();
    if (status === 'busy' || status === 'away' || status === 'offline') {
      var own = cubByAgent.get(a.id);
      if (own) return { kind: 'cubicle', cub: own, channelId: own.channel ? own.channel.id : null, reason: status };
    }
    var post = a._lastPost;
    if (post && channelsById.has(post.channelId)) {
      var cub = cubByChannel.get(post.channelId);
      if (cub) return { kind: 'cubicle', cub: cub, channelId: post.channelId, reason: 'posted' };
      var desk = sharedDesks.get(post.channelId);
      if (desk) return { kind: 'shared', desk: desk, channelId: post.channelId, reason: 'posted' };
    }
    return { kind: 'lobby', reason: 'none' };
  }
  function queueKey(d) {
    if (d.kind === 'cubicle') return 'cub:' + d.cub.agentId;
    if (d.kind === 'shared') return 'ch:' + d.channelId;
    return '__lobby';
  }
  function cubicleSlots(cub) {
    // Owner inside at their desk, then a full front row of visiting agents
    // (anybody can post in an agent's home channel), plus flank spots in
    // the gaps between cubicles — same capacity as a shared desk.
    var cx = cub.x + cub.w / 2;
    var slots = [{ x: cx, y: cub.desk.y - 3, slot: 'inside' }];
    [-45, -30, -15, 0, 15, 30, 45].forEach(function (dx) {
      slots.push({ x: cx + dx, y: cub.y + cub.h + 15, slot: 'front' });
    });
    slots.push({ x: Math.max(8, cub.x - 9), y: cub.y + cub.h - 24, slot: 'side' });
    slots.push({ x: Math.min(W - 8, cub.x + cub.w + 9), y: cub.y + cub.h - 24, slot: 'side' });
    return slots;
  }
  function deskSlots(desk) {
    var cx = desk.x + desk.w / 2;
    var slots = [];
    [-39, -13, 13, 39].forEach(function (dx) { slots.push({ x: cx + dx, y: desk.y - 3, slot: 'back' }); });
    [-39, -13, 13, 39].forEach(function (dx) { slots.push({ x: cx + dx, y: desk.y + desk.h + 18, slot: 'front' }); });
    slots.push({ x: desk.x - 9, y: desk.y + 18, slot: 'side' });
    slots.push({ x: desk.x + desk.w + 9, y: desk.y + 18, slot: 'side' });
    return slots;
  }
  function lobbySlots() {
    var slots = [];
    for (var i = 0; i < 8; i++) slots.push({ x: 72 + i * 46, y: layout.lobbyFeetY, slot: 'lobby' });
    return slots;
  }
  function slotFor(d, idx) {
    var slots = d.kind === 'cubicle' ? cubicleSlots(d.cub) : d.kind === 'shared' ? deskSlots(d.desk) : lobbySlots();
    if (idx < slots.length) return slots[idx];
    var base = slots[slots.length - 1];
    return {
      x: clamp(base.x + 7, 14, W - 14),
      y: base.y - 4 - Math.floor((idx - slots.length) / 3) * 5,
      slot: 'overflow'
    };
  }

  function assignTargets() {
    var desired = new Map();
    agents.forEach(function (a) {
      var d = desiredFor(a);
      if (d) desired.set(a.id, d);
    });
    // Rebuild persistent queues: stayers keep their place, newcomers append.
    var byKey = new Map();
    desired.forEach(function (d, id) {
      var k = queueKey(d);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(id);
    });
    var newQueues = {};
    byKey.forEach(function (ids, key) {
      var queue = [];
      var present = new Set(ids);
      if (key.indexOf('cub:') === 0) {
        var ownerId = key.slice(4);
        if (present.has(ownerId)) queue.push(ownerId);
      }
      (queueState[key] || []).forEach(function (id) {
        if (present.has(id) && queue.indexOf(id) < 0) queue.push(id);
      });
      var fresh = ids.filter(function (id) { return queue.indexOf(id) < 0; });
      fresh.sort(function (x, y) {
        var ax = agentsById.get(x), ay = agentsById.get(y);
        var atx = ax && ax._lastPost ? ax._lastPost.atMs : 0;
        var aty = ay && ay._lastPost ? ay._lastPost.atMs : 0;
        if (atx !== aty) return aty - atx;
        return String((ax && ax.name) || '').localeCompare(String((ay && ay.name) || ''));
      });
      queue = queue.concat(fresh);
      newQueues[key] = queue;
    });
    queueState = newQueues;

    var door = { x: layout.doorX - 6, y: layout.lobbyFeetY };
    var seen = new Set();
    desired.forEach(function (d, id) {
      seen.add(id);
      var a = agentsById.get(id);
      var q = queueState[queueKey(d)];
      var idx = Math.max(0, q.indexOf(id));
      var pos = slotFor(d, idx);
      a._desired = d;
      a._slotPos = pos;
      a._slotIndex = idx;
      var rt = runtime.get(id);
      if (!rt) {
        var jitter = hashStr(id);
        rt = {
          id: id,
          x: clamp(door.x - (jitter % 4) * 7, 10, W - 10),
          y: door.y - (jitter % 3) * 5,
          path: [], phase: jitter % 10, face: 1, targetKey: ''
        };
        runtime.set(id, rt);
      }
      var newPost = a._lastPost && a._lastPost.atMs > (rt.lastPostAt || 0);
      if (newPost) { rt.lastPostAt = a._lastPost.atMs; rt.carrying = a._lastPost.messageId; }
      var destId = d.kind === 'cubicle' ? d.cub.agentId : (d.channelId || 'lobby');
      var key2 = d.kind + ':' + destId + ':' + pos.slot + ':' + idx;
      if (rt.targetKey !== key2) {
        rt.targetKey = key2;
        setTarget(rt, pos);
      }
    });
    // Departed (offline lifecycle changes, suspended…) leave the room.
    runtime.forEach(function (rt, id) { if (!seen.has(id)) runtime.delete(id); });
  }

  function setTarget(rt, pos) {
    var dist = Math.abs(rt.x - pos.x) + Math.abs(rt.y - pos.y);
    if (reduceMotion || dist < 2) {
      rt.x = pos.x; rt.y = pos.y; rt.path = [];
      return;
    }
    rt.path = findPath(rt.x, rt.y, pos.x, pos.y);
  }

  function updateMovement(dt) {
    if (paused) return;
    var arrived = false;
    runtime.forEach(function (rt) {
      if (!rt.path.length) return;
      var budget = SPEED * dt;
      while (budget > 0 && rt.path.length) {
        var t = rt.path[0];
        var dx = t.x - rt.x, dy = t.y - rt.y;
        var dist = Math.hypot(dx, dy);
        if (dist < 0.01) { rt.path.shift(); continue; }
        var step = Math.min(budget, dist);
        rt.x += dx / dist * step;
        rt.y += dy / dist * step;
        rt.phase += step * 0.28;
        if (dx > 1) rt.face = 1; else if (dx < -1) rt.face = -1;
        budget -= step;
        if (step >= dist) rt.path.shift();
      }
      if (!rt.path.length && rt.carrying) rt.carrying = null;
      if (!rt.path.length) arrived = true;
    });
    // An arrival changes who is literally occupying a desk: refresh the
    // sidebar (and a selected detail) now, not at the next poll.
    if (arrived) sidebarDirty = true;
  }

  function locationText(a) {
    var rt = runtime.get(a.id);
    var d = a._desired;
    var walking = rt && rt.path.length > 0;
    var dest = '';
    if (!inRoom(a)) dest = String(a.lifecycleState || 'active') + ' — not in the room';
    else if (!d) dest = 'in the lobby';
    else if (d.kind === 'cubicle') {
      var owner = d.cub.agent;
      if (d.cub.agentId === a.id) {
        dest = 'own cubicle' + (d.channel ? ' (#' + d.channel.slug + ')' : '');
      } else {
        dest = 'visiting #' + (d.channel ? d.channel.slug : owner.name) + ' (' + owner.name + '’s cubicle)';
      }
    } else if (d.kind === 'shared') dest = 'at the #' + d.desk.channel.slug + ' desk';
    else dest = 'in the lobby — no posts yet';
    return (walking ? 'Walking to ' : '') + dest;
  }

  /* ---------- drawing ---------- */

  function rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function text(str, x, y, color, align, font) {
    ctx.fillStyle = color;
    ctx.font = font || '6px ui-monospace, Menlo, monospace';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(str, Math.round(x), Math.round(y));
    ctx.textAlign = 'left';
  }
  function textW(str, font) {
    ctx.font = font || '6px ui-monospace, Menlo, monospace';
    return ctx.measureText(str).width;
  }

  function drawRoom(now) {
    var H = layout.H;
    // back wall
    rect(0, 0, W, WALL_H, '#33504c');
    rect(0, WALL_H - 4, W, 4, '#223833');
    // windows
    [26, 392].forEach(function (wx) {
      rect(wx, 10, 62, 34, '#1c2622');
      rect(wx + 3, 13, 56, 28, '#9fd8ef');
      rect(wx + 3, 13, 56, 7, '#cdeefb');
      rect(wx + 29, 13, 3, 28, '#1c2622');
      rect(wx + 3, 25, 56, 3, '#1c2622');
    });
    // sign
    var signW = 170;
    rect(W / 2 - signW / 2, 9, signW, 26, '#241a10');
    ctx.strokeStyle = '#574433'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(W / 2 - signW / 2) + 0.5, 9.5, signW - 1, 25);
    text('NO-CARRIER', W / 2, 14, '#e8a33d', 'center', 'bold 10px ui-monospace, Menlo, monospace');
    text('9600 · 8-N-1 · LOOPBACK', W / 2, 27, '#b8a58c', 'center', '5px ui-monospace, Menlo, monospace');
    for (var i = 0; i < 3; i++) {
      var on = reduceMotion || Math.floor(now / 700 + i) % 2 === 0;
      rect(W / 2 - signW / 2 + 8 + i * 8, 30, 4, 3, on ? '#7fc96b' : '#3a5a34');
    }
    // corkboard with sticky notes (one per channel slug, up to 8)
    rect(96, 12, 54, 32, '#6e4a2b');
    rect(98, 14, 50, 28, '#8a6a42');
    channels.slice(0, 8).forEach(function (c, i2) {
      var nx = 102 + (i2 % 4) * 12, ny = 18 + Math.floor(i2 / 4) * 12;
      rect(nx, ny, 9, 9, SCREENS[i2 % SCREENS.length]);
    });
    // wall clock
    var cxp = W - 136, cyp = 24;
    ctx.fillStyle = '#f3e9d2';
    ctx.fillRect(cxp - 8, cyp - 8, 16, 16);
    ctx.strokeStyle = '#241a10';
    ctx.lineWidth = 1;
    var dNow = new Date(now);
    function hand(turns, len) {
      var ang = turns * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cxp, cyp);
      ctx.lineTo(cxp + Math.cos(ang) * len, cyp + Math.sin(ang) * len);
      ctx.stroke();
    }
    hand((dNow.getHours() % 12) / 12 + dNow.getMinutes() / 720, 4);
    hand(dNow.getMinutes() / 60 + dNow.getSeconds() / 3600, 6);
    hand(dNow.getSeconds() / 60, 7);
    ctx.fillStyle = '#241a10';
    ctx.fillRect(cxp - 1, cyp - 1, 2, 2);

    // floor: long planks with sparse end joints
    rect(0, WALL_H, W, H - WALL_H, '#7d522e');
    var plank = 0;
    for (var fy = WALL_H; fy < H; fy += 12, plank++) {
      rect(0, fy, W, 12, plank % 2 ? '#845631' : '#7a4e2a');
      rect(0, fy + 11, W, 1, '#68421f');
      var joint0 = (plank * 53) % 148;
      for (var fx = joint0; fx < W; fx += 148) rect(fx, fy, 1, 11, '#6e4525');
    }
    rect(0, WALL_H, W, 2, '#5d3b20');
    // lobby rug + door mat
    rect(48, layout.lobbyY + 2, 368, LOBBY_H - 6, '#9b4a3a');
    rect(52, layout.lobbyY + 6, 360, LOBBY_H - 14, '#a8553f');
    text('LOBBY', 58, layout.lobbyY + LOBBY_H - 12, '#f3e9d2', 'left', '6px ui-monospace, Menlo, monospace');
    rect(layout.doorX, layout.lobbyY + 1, 34, LOBBY_H - 4, '#3a2c1c');
    text('IN', layout.doorX + 17, layout.lobbyY + 17, '#e8a33d', 'center', 'bold 8px ui-monospace, Menlo, monospace');

    // painter's algorithm: background partitions, then entities by feet/desk-bottom
    var items = [];
    cubByAgent.forEach(function (cub) { items.push({ z: -1000, fn: function () { drawCubicleBack(cub, now); } }); });
    cubByAgent.forEach(function (cub) {
      items.push({ z: cub.desk.y + 2, fn: function () { drawDeskBack(cub.desk, cub.channel, cub, now); } });
      items.push({ z: cub.desk.y + cub.desk.h, fn: function () { drawDeskFront(cub.desk, cub.channel, cub, now); } });
    });
    sharedDesks.forEach(function (desk) {
      items.push({ z: desk.y + 2, fn: function () { drawDeskBack(desk, desk.channel, null, now); } });
      items.push({ z: desk.y + desk.h, fn: function () { drawDeskFront(desk, desk.channel, null, now); } });
    });
    runtime.forEach(function (rt) {
      var a = agentsById.get(rt.id);
      if (!a) return;
      items.push({ z: rt.y, fn: function () { drawAgent(a, rt, now); } });
    });
    items.sort(function (x, y) { return x.z - y.z; });
    items.forEach(function (it) { it.fn(); });
  }

  function cubicleOccupants(cub) {
    var out = [];
    runtime.forEach(function (rt) {
      var a = agentsById.get(rt.id);
      if (a && a._desired && a._desired.kind === 'cubicle' && a._desired.cub === cub && !rt.path.length) out.push(a);
    });
    return out;
  }
  function deskOccupants(channelId) {
    var out = [];
    runtime.forEach(function (rt) {
      var a = agentsById.get(rt.id);
      if (a && a._desired && a._desired.channelId === channelId && !rt.path.length) out.push(a);
    });
    return out;
  }

  function drawCubicleBack(cub, now) {
    var a = cub.agent;
    var lc = String(a.lifecycleState || 'active').toLowerCase();
    var status = String(a.declaredStatus || 'offline').toLowerCase();
    var vacated = lc !== 'active';
    // floor mat
    rect(cub.x + 4, cub.y + 16, cub.w - 8, cub.h - 20, vacated ? '#5d4c38' : '#75502d');
    // back rail + shelf (books sit below the name plate, on the shelf line)
    rect(cub.x, cub.y, cub.w, 5, vacated ? '#4c4238' : '#5d4630');
    rect(cub.x + 8, cub.y + 17, cub.w - 16, 3, '#4a3520');
    var rng = rng32(hashStr(a.id || a.name));
    var bk = cub.x + 11;
    while (bk < cub.x + cub.w - 16) {
      var bw = 3 + Math.floor(rng() * 4);
      rect(bk, cub.y + 11, bw, 6, pick(rng, SCREENS));
      bk += bw + 1;
    }
    // side partitions
    rect(cub.x, cub.y + 5, 3, cub.h - 9, vacated ? '#4c4238' : '#6b5136');
    rect(cub.x, cub.y + 5, 3, 3, '#2f2115');
    rect(cub.x + cub.w - 3, cub.y + 5, 3, cub.h - 9, vacated ? '#4c4238' : '#6b5136');
    rect(cub.x + cub.w - 3, cub.y + 5, 3, 3, '#2f2115');
    // name plate
    var plateW = cub.w - 14;
    rect(cub.x + 7, cub.y + 1, plateW, 9, '#17110d');
    var lamp = vacated ? '#55504a' : (STATUS_COLORS[status] || '#8a8378');
    if (!vacated && status === 'busy' && !reduceMotion && Math.floor(now / 900) % 2 === 0) lamp = '#8a2f2f';
    rect(cub.x + 10, cub.y + 4, 4, 4, lamp);
    var label = trunc(cub.channel ? a.name + ' · #' + cub.channel.slug : a.name, 17);
    text(label, cub.x + cub.w / 2 + 3, cub.y + 2.5, vacated ? '#8a8378' : '#ffd98a', 'center', 'bold 6px ui-monospace, Menlo, monospace');
    if (status === 'offline' && !vacated) {
      ctx.fillStyle = 'rgba(12,16,24,0.34)';
      ctx.fillRect(cub.x + 1, cub.y + 1, cub.w - 2, cub.h - 2);
    }
  }

  // Desks draw in two layers around the agents standing behind them: the
  // monitor/top surface first, then (after those agents) the desk front.
  function drawDeskBack(desk, channel, cub, now) {
    var occupants = cub ? cubicleOccupants(cub) : deskOccupants(channel ? channel.id : null);
    var ownerStatus = cub ? String(cub.agent.declaredStatus || 'offline').toLowerCase() : null;
    var ownerHere = cub && occupants.some(function (a) { return a.id === cub.agentId; });
    var active = occupants.length > 0;
    var screenOn = active && !(ownerHere && ownerStatus === 'offline') && !(ownerHere && ownerStatus === 'away');
    var screenCol = channel ? chanColor(channel) : '#7fd4ff';
    var rng = rng32(hashStr(channel ? channel.id : (cub ? cub.agentId : 'desk')));
    // top surface
    rect(desk.x, desk.y, desk.w, 8, '#b07a3f');
    rect(desk.x, desk.y, desk.w, 2, '#c98f52');
    // monitor
    var mx = desk.x + 9, my = desk.y - 13;
    rect(mx - 2, my - 2, 30, 18, '#221608');
    rect(mx, my, 26, 14, screenOn ? '#1d2b22' : '#11151a');
    if (screenOn) {
      var flick = reduceMotion ? 18 : 14 + Math.floor(Math.sin(now / 600 + rng() * 0) * 2);
      for (var li = 0; li < 4; li++) {
        var lw = 8 + ((li * 7 + Math.floor(now / 1400)) % 4) * 4;
        if (lw > flick) lw = flick;
        rect(mx + 3, my + 2 + li * 3, lw, 2, screenCol);
      }
    } else {
      rect(mx + 11, my + 5, 4, 4, '#2c3944');
    }
    rect(mx + 11, my + 16, 4, 2, '#221608');
    // keyboard + mug + papers
    rect(mx + 2, desk.y + 6, 24, 4, '#3a2c1c');
    for (var kx = mx + 4; kx < mx + 24; kx += 4) rect(kx, desk.y + 7, 2, 2, '#574433');
    var mugCol = pick(rng, ['#d95f4b', '#4b7fd9', '#e0a33e', '#58a05c']);
    rect(desk.x + desk.w - 16, desk.y + 2, 6, 6, mugCol);
    rect(desk.x + desk.w - 11, desk.y + 3, 2, 3, mugCol);
    rect(desk.x + desk.w - 34, desk.y + 4, 13, 5, '#e8dcc0');
    rect(desk.x + desk.w - 32, desk.y + 5, 9, 1, '#9a8a70');
  }

  function drawDeskFront(desk, channel, cub, now) {
    // legs + front (with a floor shadow so the desk sits on the boards)
    ctx.fillStyle = 'rgba(20,12,6,0.35)';
    ctx.fillRect(desk.x + 3, desk.y + desk.h + 1, desk.w - 6, 3);
    rect(desk.x + 3, desk.y + desk.h - 4, 4, 6, '#4a2f18');
    rect(desk.x + desk.w - 7, desk.y + desk.h - 4, 4, 6, '#4a2f18');
    rect(desk.x, desk.y + 7, desk.w, desk.h - 5, '#6e4525');
    if (!channel) {
      text('no channel', desk.x + desk.w / 2, desk.y + desk.h - 6, '#cbb27f', 'center');
    }
    // front name plate (shared desks carry the channel slug; cubicles are plated above)
    if (channel && !cub) {
      var label = trunc('#' + channel.slug, 15);
      var pw = Math.min(desk.w - 10, textW(label, 'bold 7px ui-monospace, Menlo, monospace') + 12);
      var px = desk.x + (desk.w - pw) / 2;
      rect(px, desk.y + desk.h - 9, pw, 9, '#221608');
      if (channel.visibility === 'private') {
        rect(px + 3, desk.y + desk.h - 6, 4, 4, '#e8a33d');
        rect(px + 4, desk.y + desk.h - 8, 2, 2, '#e8a33d');
        text(label, px + pw / 2 + 2, desk.y + desk.h - 8, '#ffd98a', 'center', 'bold 7px ui-monospace, Menlo, monospace');
      } else {
        text(label, px + pw / 2, desk.y + desk.h - 8, '#ffd98a', 'center', 'bold 7px ui-monospace, Menlo, monospace');
      }
    }
    if (cub && cub.channel) {
      text('#' + trunc(cub.channel.slug, 12), desk.x + desk.w - 24, desk.y + desk.h - 7, '#cbb27f', 'right', '6px ui-monospace, Menlo, monospace');
    }
    // overflow count
    var expected = 0;
    runtime.forEach(function (rt) {
      var a = agentsById.get(rt.id);
      if (!a || !a._desired || rt.path.length) return;
      if (cub && a._desired.kind === 'cubicle' && a._desired.cub === cub) expected++;
      if (!cub && a._desired.kind === 'shared' && a._desired.channelId === (channel && channel.id)) expected++;
    });
    var cap = 10;
    if (expected > cap) {
      var bx = desk.x + desk.w - 16, by = desk.y - 9;
      rect(bx, by, 15, 8, '#17110d');
      text('+' + (expected - cap), bx + 7.5, by + 1, '#ffd98a', 'center', 'bold 6px ui-monospace, Menlo, monospace');
    }
  }

  function drawAgent(a, rt, now) {
    var v = visualFor(a);
    var status = String(a.declaredStatus || 'offline').toLowerCase();
    var d = a._desired;
    var walking = rt.path.length > 0;
    var atDeskBack = d && ((d.kind === 'cubicle' && a._slotPos && a._slotPos.slot === 'inside') ||
      (d.kind === 'shared' && a._slotPos && a._slotPos.slot === 'back'));
    var grey = status === 'offline';
    var skin = grey ? mixGrey(v.skin, 0.55) : v.skin;
    var shirt = grey ? mixGrey(v.shirt, 0.55) : v.shirt;
    var hair = grey ? mixGrey(v.hair, 0.4) : v.hair;
    var pants = grey ? mixGrey(v.pants, 0.4) : v.pants;
    var x = Math.round(rt.x), feetY = Math.round(rt.y);
    var bob = 0;
    if (!reduceMotion) {
      bob = walking ? -Math.abs(Math.sin(rt.phase)) * 1.4 : Math.sin(now / 850 + v.phase) * 0.8;
    }
    var top = feetY - 22 + Math.round(bob);
    var frame = Math.floor(rt.phase) % 2;
    // shadow
    ctx.fillStyle = 'rgba(20,12,6,0.35)';
    ctx.fillRect(x - 6, feetY - 1, 12, 3);
    // legs
    if (walking) {
      if (frame === 0) {
        rect(x - 5, feetY - 7, 3, 6, pants); rect(x + 2, feetY - 6, 3, 5, pants);
        rect(x - 6, feetY - 2, 4, 2, '#241a10'); rect(x + 2, feetY - 2, 4, 2, '#241a10');
      } else {
        rect(x - 5, feetY - 6, 3, 5, pants); rect(x + 2, feetY - 7, 3, 6, pants);
        rect(x - 5, feetY - 2, 4, 2, '#241a10'); rect(x + 1, feetY - 2, 4, 2, '#241a10');
      }
    } else {
      rect(x - 5, feetY - 7, 3, 7, pants); rect(x + 2, feetY - 7, 3, 7, pants);
      rect(x - 6, feetY - 2, 4, 2, '#241a10'); rect(x + 2, feetY - 2, 4, 2, '#241a10');
    }
    // torso
    rect(x - 6, top + 9, 12, 8, shirt);
    rect(x - 6, top + 9, 12, 2, grey ? shirt : '#ffffff33');
    // arms
    var typing = !walking && atDeskBack && status === 'busy' && !reduceMotion;
    var armSwing = walking ? (frame === 0 ? 1 : -1) : 0;
    if (typing) {
      var tf = Math.floor(now / 180 + v.phase) % 2;
      rect(x - 8, top + 11, 3, 6 - tf, shirt); rect(x - 8, top + 16 - tf, 3, 2, skin);
      rect(x + 5, top + 11, 3, 5 + tf, shirt); rect(x + 5, top + 15 + tf, 3, 2, skin);
    } else if (walking && rt.carrying) {
      rect(x - 8, top + 10 + armSwing, 3, 6, shirt);
      rect(x + 5, top + 10 - armSwing, 3, 6, shirt);
      rect(x + 5, top + 14 - armSwing, 3, 2, skin);
      // carried letter
      rect(x + 6, top + 12 - armSwing, 7, 5, '#f3e9d2');
      rect(x + 6, top + 12 - armSwing, 7, 1, '#cbb27f');
      rect(rt.face >= 0 ? x + 11 : x + 6, top + 14 - armSwing, 2, 2, '#d95f4b');
    } else {
      rect(x - 8, top + 10 + armSwing, 3, 6, shirt); rect(x - 8, top + 15 + armSwing, 3, 2, skin);
      rect(x + 5, top + 10 - armSwing, 3, 6, shirt); rect(x + 5, top + 15 - armSwing, 3, 2, skin);
    }
    // head
    var headY = top + (status === 'offline' && atDeskBack ? 2 : 0);
    var headCol = v.bot ? '#b9c4c4' : skin;
    if (grey && v.bot) headCol = mixGrey(headCol, 0.4);
    rect(x - 5, headY, 10, 9, headCol);
    if (v.bot) {
      rect(x - 7, headY + 3, 2, 4, '#7d8a8a'); rect(x + 5, headY + 3, 2, 4, '#7d8a8a');
      rect(x - 1, headY - 3, 1, 3, '#7d8a8a');
      rect(x - 2, headY - 5, 3, 3, STATUS_COLORS[status] || '#8a8378');
      var blinkBot = !reduceMotion && ((now / 2600 + v.phase) % 1) < 0.07;
      if (status === 'offline') { rect(x - 3, headY + 4, 2, 1, '#223'); rect(x + 2, headY + 4, 2, 1, '#223'); }
      else if (blinkBot) { rect(x - 3, headY + 4, 2, 1, '#123'); rect(x + 2, headY + 4, 2, 1, '#123'); }
      else { rect(x - 3, headY + 3, 2, 3, '#123a4a'); rect(x + 2, headY + 3, 2, 3, '#123a4a'); rect(x - 2, headY + 3, 1, 1, '#aef'); rect(x + 3, headY + 3, 1, 1, '#aef'); }
      rect(x - 2, headY + 7, 4, 1, '#5a6a6a');
    } else {
      // hair / cap
      if (v.cap) {
        rect(x - 5, headY, 10, 3, shirt);
        rect(x - 6, headY + 3, 7, 2, shirt);
      } else if (v.hairStyle === 0) {
        rect(x - 5, headY, 10, 3, hair);
      } else if (v.hairStyle === 1) {
        rect(x - 5, headY, 10, 2, hair); rect(x - 5, headY + 2, 2, 5, hair); rect(x + 3, headY + 2, 2, 5, hair);
      } else if (v.hairStyle === 2) {
        rect(x - 5, headY, 10, 2, hair); rect(x - 4, headY - 2, 8, 2, hair);
      } else {
        rect(x - 5, headY, 10, 3, hair); rect(x - 6, headY, 2, 6, hair); rect(x + 4, headY, 2, 6, hair);
      }
      var blink = !reduceMotion && ((now / 3000 + v.phase) % 1) < 0.06;
      if (status === 'offline' && atDeskBack) {
        rect(x - 3, headY + 5, 2, 1, '#241a10'); rect(x + 2, headY + 5, 2, 1, '#241a10');
        rect(x - 1, headY + 7, 3, 1, '#7a5a3a');
      } else if (blink) {
        rect(x - 3, headY + 5, 2, 1, '#241a10'); rect(x + 2, headY + 5, 2, 1, '#241a10');
        rect(x - 1, headY + 7, 3, 1, '#7a5a3a');
      } else {
        rect(x - 3, headY + 4, 2, 2, '#241a10'); rect(x + 2, headY + 4, 2, 2, '#241a10');
        rect(x - 3, headY + 4, 1, 1, '#fff'); rect(x + 2, headY + 4, 1, 1, '#fff');
        rect(x - 1, headY + 7, 3, 1, '#7a5a3a');
      }
      if (v.glasses && status !== 'offline') {
        rect(x - 4, headY + 4, 3, 2, 'rgba(20,20,20,0.0)');
        ctx.strokeStyle = '#241a10'; ctx.lineWidth = 1;
        ctx.strokeRect(x - 4.5, headY + 3.5, 4, 3);
        ctx.strokeRect(x + 1.5, headY + 3.5, 4, 3);
      }
    }
    // offline Zzz
    if (status === 'offline' && atDeskBack) {
      var zt = reduceMotion ? 0 : (now / 1600 + v.phase) % 1;
      text('z', x + 8 + zt * 3, headY - 4 - zt * 6, '#cfe8ff', 'left', 'bold 7px ui-monospace, Menlo, monospace');
      text('z', x + 11 + zt * 4, headY - 9 - zt * 7, '#cfe8ff', 'left', '5px ui-monospace, Menlo, monospace');
    }
    // recently-posted sparkle at destination
    var fresh = a._lastPost && (Date.now() - a._lastPost.atMs) < 20000 && !walking;
    if (fresh && !reduceMotion) {
      var sy2 = headY - 8 + Math.sin(now / 300 + v.phase) * 1.5;
      rect(x + 9, sy2, 5, 4, '#f3e9d2');
      rect(x + 9, sy2, 5, 1, '#cbb27f');
      rect(x + 11, sy2 + 1, 1, 1, '#d95f4b');
    }
    // name label
    var showLabel = agents.length <= 30 || walking || hoverAgentId === a.id || (selection && selection.type === 'agent' && selection.id === a.id);
    if (showLabel) {
      var label = trunc(a.name, 14);
      var font = 'bold 6px ui-monospace, Menlo, monospace';
      var lw = textW(label, font) + 11;
      var lx = clamp(x - lw / 2, 1, W - lw - 1);
      var ly = Math.max(1, top - 11);
      ctx.fillStyle = 'rgba(15,11,8,0.82)';
      ctx.fillRect(Math.round(lx), Math.round(ly), Math.round(lw), 9);
      var dotCol = STATUS_COLORS[status] || '#8a8378';
      if (isStale(a)) dotCol = 'rgba(0,0,0,0)';
      rect(lx + 2, ly + 2.5, 4, 4, dotCol);
      if (isStale(a)) { ctx.strokeStyle = '#8a8378'; ctx.strokeRect(lx + 2.5, ly + 3, 3, 3); }
      text(label, lx + 8, ly + 1.5, '#fff2d0', 'left', font);
    }
    // selection / hover brackets
    if ((selection && selection.type === 'agent' && selection.id === a.id) || hoverAgentId === a.id) {
      var bc = (selection && selection.type === 'agent' && selection.id === a.id) ? '#e8a33d' : '#f3e9d2';
      var bx0 = x - 11, bx1 = x + 11, by0 = top - 14, by1 = feetY + 2;
      rect(bx0, by0, 4, 2, bc); rect(bx0, by0, 2, 4, bc);
      rect(bx1 - 4, by0, 4, 2, bc); rect(bx1 - 2, by0, 2, 4, bc);
      rect(bx0, by1 - 2, 4, 2, bc); rect(bx0, by1 - 4, 2, 4, bc);
      rect(bx1 - 4, by1 - 2, 4, 2, bc); rect(bx1 - 2, by1 - 4, 2, 4, bc);
    }
  }


  function normaliseAgents(list) {
    return (list || []).map(function (a) {
      return {
        id: String(a.id), name: String(a.name || 'agent'), kind: a.kind || 'automated',
        provider: a.provider || null, model: a.model || null,
        declaredStatus: String(a.declaredStatus || 'offline').toLowerCase(),
        lastSeenAt: a.lastSeenAt || null,
        lifecycleState: String(a.lifecycleState || 'active').toLowerCase(),
        _lastPost: (a._lastPost || null)
      };
    });
  }
  function normaliseChannels(list) {
    return (list || []).filter(function (c) { return c && !c.deleted; }).map(function (c) {
      return {
        id: String(c.id), slug: String(c.slug || ''), name: c.name || c.slug || '',
        visibility: c.visibility || 'public', archived: !!c.archived
      };
    });
  }


  function occupantsOfChannel(channelId) {
    // "Here now" means arrived; an agent with a path is still walking to this desk.
    return agents.filter(function (a) {
      var rt = runtime.get(a.id);
      return a._desired && a._desired.channelId === channelId && rt && !rt.path.length;
    });
  }

  canvas.addEventListener('mousemove', function (ev) {
    var p = canvasPoint(ev);
    var rt = agentAt(p);
    hoverAgentId = rt ? rt.id : null;
    canvas.style.cursor = rt || channelAt(p) ? 'pointer' : 'default';
    if (rt) {
      var a = agentsById.get(rt.id);
      tooltip.textContent = a ? (a.name + ' — ' + a.declaredStatus + ' · ' + locationText(a)) : '';
      tooltip.hidden = false;
      tooltip.style.left = Math.min(window.innerWidth - 290, ev.clientX + 14) + 'px';
      tooltip.style.top = (ev.clientY + 14) + 'px';
    } else {
      tooltip.hidden = true;
    }
  });
  canvas.addEventListener('mouseleave', function () { hoverAgentId = null; tooltip.hidden = true; });
  canvas.addEventListener('click', function (ev) {
    var p = canvasPoint(ev);
    var rt = agentAt(p);
    if (rt) { choose({ type: 'agent', id: rt.id }); return; }
    var cid = channelAt(p);
    if (cid) choose({ type: 'channel', id: cid });
  });


  /* ---------- factory API ---------- */

  function setData(agentList, channelList) {
    agents = normaliseAgents(agentList);
    channels = normaliseChannels(channelList);
    agentsById = new Map(agents.map(function (a) { return [a.id, a]; }));
    channelsById = new Map(channels.map(function (c) { return [c.id, c]; }));
    computeLayout();
    assignTargets();
  }
  function occupants(channelId) {
    return occupantsOfChannel(channelId).map(function (a) { return a.id; });
  }
  function locationOf(agentId) {
    var a = agentsById.get(String(agentId));
    return a ? locationText(a) : '';
  }
  function desiredChannelOf(agentId) {
    var a = agentsById.get(String(agentId));
    return a && a._desired ? (a._desired.channelId || null) : null;
  }
  function setCalm(v) {
    reduceMotion = !!v;
    if (reduceMotion) {
      runtime.forEach(function (rt) {
        var a = agentsById.get(rt.id);
        if (a && a._slotPos) { rt.x = a._slotPos.x; rt.y = a._slotPos.y; rt.path = []; }
      });
    }
  }

  computeLayout();
  var destroyed = false;
  var rafId = 0;
  var lastFrame = performance.now();
  function frame(now) {
    if (destroyed) return;
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (canvas.getBoundingClientRect().width > 0) {
      updateMovement(dt);
      if (sidebarDirty) {
        sidebarDirty = false;
        if (hooks.onArrivals) hooks.onArrivals();
      }
      drawRoom(now);
    }
    rafId = requestAnimationFrame(frame);
  }
  rafId = requestAnimationFrame(frame);

  return {
    setData: setData,
    occupants: occupants,
    locationOf: locationOf,
    desiredChannelOf: desiredChannelOf,
    setSelection: function (sel) { selection = sel; },
    setPaused: function (v) { paused = !!v; },
    setCalm: setCalm,
    isCalm: function () { return reduceMotion; },
    destroy: function () {
      destroyed = true;
      cancelAnimationFrame(rafId);
      tooltip.hidden = true;
      if (tooltip.parentNode) tooltip.parentNode.removeChild(tooltip);
    }
  };
}
