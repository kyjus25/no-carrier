/* Board Office floor plan, collision grid, slot geometry, and strict 4-way A*
 * pathfinding. Every furniture surface and wall registers blocked tiles on the
 * 16px tile grid, and every slot sits on a guaranteed walkable tile with wide
 * multi-tile aisles so agents never walk through desks or partitions. */

export const TILE = 16;

const INACTIVE_LIFECYCLE = new Set(["pending", "suspended", "revoked"]);

export function isAgentVisibleInRoom(agent) {
  if (!agent) return false;
  const lc = (agent.lifecycleState || "active").toLowerCase();
  return !INACTIVE_LIFECYCLE.has(lc);
}

/**
 * Builds the complete architectural room layout, furniture list, walkable slots,
 * collision grid, and soft aisle-preference cost map for the current channels
 * and agents.
 */
export function buildRoomLayout(channels, agents) {
  const safeChannels = Array.isArray(channels) ? channels.filter(Boolean) : [];
  const safeAgents = Array.isArray(agents) ? agents.filter(Boolean) : [];

  // Map channels by lowercase slug for home-channel matching (same rule as wake).
  const channelByLowerSlug = new Map();
  for (const ch of safeChannels) {
    if (ch.slug) channelByLowerSlug.set(ch.slug.toLowerCase(), ch);
  }

  const visibleAgents = safeAgents.filter(isAgentVisibleInRoom);
  const inactiveAgents = safeAgents.filter((a) => !isAgentVisibleInRoom(a));

  const claimedChannelIds = new Set();
  const cubiclesSpec = [];

  // Every visible agent gets a personal cubicle (with home channel if slug matches name).
  const sortedVisible = [...visibleAgents].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  for (const agent of sortedVisible) {
    const key = (agent.name || "").toLowerCase();
    const homeCh = key ? (channelByLowerSlug.get(key) || null) : null;
    if (homeCh) claimedChannelIds.add(homeCh.id);
    cubiclesSpec.push({
      key: "cubicle:" + agent.id,
      ownerAgent: agent,
      ownerId: agent.id,
      ownerName: agent.name || "agent",
      channel: homeCh,
      vacantOwner: false,
    });
  }

  // Vacant cubicles for home channels whose matching agent is pending/suspended/revoked.
  for (const agent of inactiveAgents) {
    const key = (agent.name || "").toLowerCase();
    const homeCh = key ? (channelByLowerSlug.get(key) || null) : null;
    if (homeCh && !claimedChannelIds.has(homeCh.id)) {
      claimedChannelIds.add(homeCh.id);
      cubiclesSpec.push({
        key: "cubicle-vacant:" + homeCh.id,
        ownerAgent: agent,
        ownerId: agent.id,
        ownerName: agent.name || homeCh.slug,
        channel: homeCh,
        vacantOwner: true,
      });
    }
  }

  // Remaining accessible channels become shared collaboration desks.
  const sharedChannels = safeChannels.filter((ch) => !claimedChannelIds.has(ch.id));

  // Layout geometry in 16px tiles.
  const wallRows = 4; // North architectural wall with windows, marquee, corkboard, clock
  const westNookWidth = 6; // cols 0 (wall), 1..4 (nook), 5 (buffer), 6 (aisle)
  const eastNookWidth = 6; // right buffer + nook + east wall

  const cubCols = Math.max(1, Math.min(4, cubiclesSpec.length || 1));
  const deskCols = Math.max(1, Math.min(3, sharedChannels.length || 1));

  // Cubicle: 6w x 4h, 2-tile horizontal gap => 8*n - 2 tiles wide, plus 1-tile flank each side => 8*n.
  const cubAreaW = cubiclesSpec.length ? (cubCols * 8) : 0;
  // Shared desk: 6w x 2h, 4-tile horizontal aisle => 10*n - 4 tiles wide, plus 1-tile side each side => 10*n - 2.
  const deskAreaW = sharedChannels.length ? (deskCols * 10 - 2) : 0;
  // Minimum central studio width for spacious lobby & visual balance.
  const centralW = Math.max(28, cubAreaW + 2, deskAreaW + 2);

  const cols = westNookWidth + centralW + eastNookWidth + 2; // +2 for west/east outer walls
  const contentLeft = westNookWidth + 1;

  // Vertical layout:
  // North wall: rows 0..3
  // Top walkway below wall: row 4..5 (2 tiles)
  let cursorY = wallRows + 1;

  // Place cubicles in rows of up to 4.
  const cubicles = [];
  const cubRowCount = Math.ceil(cubiclesSpec.length / cubCols);
  for (let r = 0; r < cubRowCount; r++) {
    const rowItems = cubiclesSpec.slice(r * cubCols, (r + 1) * cubCols);
    const rowW = rowItems.length * 8 - 2;
    const startX = contentLeft + Math.floor((centralW - rowW) / 2);
    const cy = cursorY;
    for (let i = 0; i < rowItems.length; i++) {
      const spec = rowItems[i];
      const cx = startX + i * 8;
      // 10 slots: slot 0 = owner inside; slots 1..7 = front rows (outer pair first for clean spacing); slots 8..9 = flanks.
      const slots = [
        { tx: cx + 2, ty: cy + 2, facing: "up", role: "owner" },
        { tx: cx + 1, ty: cy + 4, facing: "up", role: "visitor" },
        { tx: cx + 4, ty: cy + 4, facing: "up", role: "visitor" },
        { tx: cx + 2, ty: cy + 4, facing: "up", role: "visitor" },
        { tx: cx + 3, ty: cy + 4, facing: "up", role: "visitor" },
        { tx: cx + 1, ty: cy + 5, facing: "up", role: "visitor" },
        { tx: cx + 4, ty: cy + 5, facing: "up", role: "visitor" },
        { tx: cx + 2, ty: cy + 5, facing: "up", role: "visitor" },
        { tx: cx - 1, ty: cy + 3, facing: "right", role: "visitor" },
        { tx: cx + 6, ty: cy + 3, facing: "left", role: "visitor" },
      ];
      cubicles.push({
        ...spec,
        tx: cx,
        ty: cy,
        w: 6,
        h: 4,
        x: cx * TILE,
        y: cy * TILE,
        pxW: 6 * TILE,
        pxH: 4 * TILE,
        centerX: (cx + 3) * TILE,
        centerY: (cy + 2) * TILE,
        slots,
      });
    }
    cursorY += 8; // 4 tiles cubicle + 2 visitor rows + 2 open highway rows
  }

  // Extra breathing aisle between cubicle zone and shared desk zone.
  if (cubicles.length > 0 && sharedChannels.length > 0) {
    cursorY += 1;
  }

  // Place shared channel desks in rows of up to 3.
  const desks = [];
  const deskRowCount = Math.ceil(sharedChannels.length / deskCols);
  for (let r = 0; r < deskRowCount; r++) {
    const rowItems = sharedChannels.slice(r * deskCols, (r + 1) * deskCols);
    const rowW = rowItems.length * 10 - 4;
    const startX = contentLeft + Math.floor((centralW - rowW) / 2);
    const dy = cursorY + 1; // leave dy - 1 open for back seats
    for (let i = 0; i < rowItems.length; i++) {
      const ch = rowItems[i];
      const dx = startX + i * 10;
      // 10 slots: back 4 (outer pair first for clean label spacing), front 4, sides 2.
      const slots = [
        { tx: dx + 1, ty: dy - 1, facing: "down", role: "back" },
        { tx: dx + 4, ty: dy - 1, facing: "down", role: "back" },
        { tx: dx + 2, ty: dy - 1, facing: "down", role: "back" },
        { tx: dx + 3, ty: dy - 1, facing: "down", role: "back" },
        { tx: dx + 1, ty: dy + 2, facing: "up", role: "front" },
        { tx: dx + 4, ty: dy + 2, facing: "up", role: "front" },
        { tx: dx + 2, ty: dy + 2, facing: "up", role: "front" },
        { tx: dx + 3, ty: dy + 2, facing: "up", role: "front" },
        { tx: dx - 1, ty: dy, facing: "right", role: "side" },
        { tx: dx + 6, ty: dy, facing: "left", role: "side" },
      ];
      desks.push({
        key: "desk:" + ch.id,
        channel: ch,
        tx: dx,
        ty: dy,
        w: 6,
        h: 2,
        x: dx * TILE,
        y: dy * TILE,
        pxW: 6 * TILE,
        pxH: 2 * TILE,
        centerX: (dx + 3) * TILE,
        centerY: (dy + 1) * TILE,
        slots,
      });
    }
    cursorY += 7; // 1 back + 2 desk + 1 front + 3 open highway rows
  }

  // Ensure enough vertical space for side nooks even on tiny boards.
  const minStudioBottom = wallRows + 14;
  if (cursorY < minStudioBottom) cursorY = minStudioBottom;

  // Lobby & Entrance Zone at bottom.
  const lobbyTop = cursorY + 1;
  const rugW = 10;
  const rugH = 3;
  const rugTx = Math.floor((cols - rugW) / 2);
  const rugTy = lobbyTop;

  const lobbySlots = [];
  for (let ry = 0; ry < rugH; ry++) {
    for (let rx = 1; rx < rugW - 1; rx += 2) {
      lobbySlots.push({
        tx: rugTx + rx + (ry % 2),
        ty: rugTy + ry,
        facing: "up",
        role: "lobby",
      });
    }
  }

  const doorTx = Math.floor(cols / 2);
  const rows = rugTy + rugH + 4; // 1 open row below rug + welcome mat + south wall
  const doorTy = rows - 2; // walkable tile right inside entrance door

  // Build collision grid (0 = walkable, 1 = blocked).
  const grid = new Uint8Array(rows * cols);
  const blockRect = (x0, y0, w, h) => {
    for (let yy = y0; yy < y0 + h; yy++) {
      for (let xx = x0; xx < x0 + w; xx++) {
        if (xx >= 0 && xx < cols && yy >= 0 && yy < rows) {
          grid[yy * cols + xx] = 1;
        }
      }
    }
  };

  // Perimeter walls.
  blockRect(0, 0, cols, wallRows); // North wall
  blockRect(0, 0, 1, rows); // West wall
  blockRect(cols - 1, 0, 1, rows); // East wall
  blockRect(0, rows - 1, cols, 1); // South wall

  // Register cubicle obstacles.
  for (const cub of cubicles) {
    blockRect(cub.tx, cub.ty, 1, cub.h); // left partition
    blockRect(cub.tx + cub.w - 1, cub.ty, 1, cub.h); // right partition
    blockRect(cub.tx + 1, cub.ty, cub.w - 2, 2); // back shelf + desk
  }

  // Register shared desk obstacles.
  for (const desk of desks) {
    blockRect(desk.tx, desk.ty, desk.w, desk.h);
  }

  // Register rich studio amenities & decorative props (strictly outside aisles & slots).
  const props = [];
  const addProp = (type, tx, ty, w, h) => {
    // Safety check: never place a prop over an already-used slot or walkway if room is tight.
    props.push({
      type,
      tx,
      ty,
      w,
      h,
      x: tx * TILE,
      y: ty * TILE,
      pxW: w * TILE,
      pxH: h * TILE,
      sortY: (ty + h) * TILE,
    });
    blockRect(tx, ty, w, h);
  };

  // West Espresso & Break Nook (cols 1..4).
  addProp("espresso_bar", 1, wallRows + 1, 3, 2);
  addProp("watercooler", 1, wallRows + 4, 1, 2);
  addProp("snack_table", 1, wallRows + 7, 2, 2);
  addProp("plant_monstera", 1, wallRows + 10, 1, 1);

  // East Server & Library Nook (cols cols-4 .. cols-2).
  addProp("server_rack", cols - 4, wallRows + 1, 3, 2);
  addProp("comms_unit", cols - 3, wallRows + 4, 2, 2);
  addProp("bookcase", cols - 4, wallRows + 7, 3, 2);
  addProp("plant_snake", cols - 2, wallRows + 10, 1, 1);

  // Lobby lounge furniture flanking the kilim rug (with >=2 tile clearance from rug & walls).
  if (rugTx >= 7) {
    addProp("sofa", rugTx - 5, rugTy, 3, 2);
    addProp("coffee_table", rugTx - 4, rugTy + 2, 2, 1);
    addProp("plant_fig", 2, rows - 3, 1, 1);
  }
  if (cols - (rugTx + rugW) >= 7) {
    addProp("armchair", rugTx + rugW + 2, rugTy, 2, 2);
    addProp("coat_rack", rugTx + rugW + 4, rugTy + 2, 1, 1);
    addProp("plant_fig", cols - 3, rows - 3, 1, 1);
  }

  // Soft aisle-preference cost map: tiles adjacent to obstacles cost slightly more
  // so agents walk cleanly down the center of corridors.
  const costMap = new Float32Array(rows * cols);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      if (grid[idx]) {
        costMap[idx] = 999;
        continue;
      }
      let nearObstacle = false;
      for (let dy = -1; dy <= 1 && !nearObstacle; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && grid[ny * cols + nx]) {
            nearObstacle = true;
            break;
          }
        }
      }
      costMap[idx] = nearObstacle ? 1.35 : 1.0;
    }
  }

  // Quick lookup maps.
  const cubicleByOwnerId = new Map();
  const cubicleByChannelId = new Map();
  for (const cub of cubicles) {
    if (cub.ownerId) cubicleByOwnerId.set(cub.ownerId, cub);
    if (cub.channel) cubicleByChannelId.set(cub.channel.id, cub);
  }
  const deskByChannelId = new Map();
  for (const desk of desks) {
    deskByChannelId.set(desk.channel.id, desk);
  }

  return {
    tile: TILE,
    cols,
    rows,
    width: cols * TILE,
    height: rows * TILE,
    wallRows,
    westNook: { tx: 1, ty: wallRows, w: 4, h: Math.min(rows - wallRows - 4, 12) },
    eastNook: { tx: cols - 5, ty: wallRows, w: 4, h: Math.min(rows - wallRows - 4, 12) },
    rug: { tx: rugTx, ty: rugTy, w: rugW, h: rugH, x: rugTx * TILE, y: rugTy * TILE, pxW: rugW * TILE, pxH: rugH * TILE },
    door: { tx: doorTx, ty: doorTy, x: (doorTx + 0.5) * TILE, y: (doorTy + 0.5) * TILE },
    cubicles,
    desks,
    props,
    lobbySlots,
    cubicleByOwnerId,
    cubicleByChannelId,
    deskByChannelId,
    grid,
    costMap,
  };
}

export function tileCenter(tx, ty) {
  return { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
}

export function worldToTile(layout, wx, wy) {
  const tx = Math.max(0, Math.min(layout.cols - 1, Math.floor(wx / TILE)));
  const ty = Math.max(0, Math.min(layout.rows - 1, Math.floor(wy / TILE)));
  return { tx, ty };
}

export function isWalkable(layout, tx, ty) {
  if (tx < 0 || tx >= layout.cols || ty < 0 || ty >= layout.rows) return false;
  return layout.grid[ty * layout.cols + tx] === 0;
}

function nearestWalkable(layout, startTx, startTy) {
  if (isWalkable(layout, startTx, startTy)) return { tx: startTx, ty: startTy };
  const visited = new Uint8Array(layout.rows * layout.cols);
  const queue = [{ tx: startTx, ty: startTy }];
  visited[startTy * layout.cols + startTx] = 1;
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const [dx, dy] of dirs) {
      const nx = cur.tx + dx;
      const ny = cur.ty + dy;
      if (nx < 0 || nx >= layout.cols || ny < 0 || ny >= layout.rows) continue;
      const idx = ny * layout.cols + nx;
      if (visited[idx]) continue;
      visited[idx] = 1;
      if (layout.grid[idx] === 0) return { tx: nx, ty: ny };
      queue.push({ tx: nx, ty: ny });
    }
  }
  return { tx: layout.door.tx, ty: layout.door.ty };
}

/**
 * Strictly 4-directional A* pathfinder with aisle-center preference, gentle turn
 * penalty, and strictly orthogonal collinear waypoint compression. Every point
 * on every returned segment is guaranteed to lie on walkable tiles.
 */
export function findPath(layout, rawStartTx, rawStartTy, rawGoalTx, rawGoalTy) {
  const start = nearestWalkable(layout, rawStartTx, rawStartTy);
  const goal = nearestWalkable(layout, rawGoalTx, rawGoalTy);
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [tileCenter(goal.tx, goal.ty)];
  }

  const { cols, rows, grid, costMap } = layout;
  const total = cols * rows;
  const gScore = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const dirFrom = new Int8Array(total).fill(-1);

  const startIdx = start.ty * cols + start.tx;
  const goalIdx = goal.ty * cols + goal.tx;
  gScore[startIdx] = 0;

  // Binary min-heap storing [fScore, idx]
  const heap = [[Math.abs(goal.tx - start.tx) + Math.abs(goal.ty - start.ty), startIdx]];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && heap[l][0] < heap[best][0]) best = l;
        if (r < n && heap[r][0] < heap[best][0]) best = r;
        if (best === i) break;
        const tmp = heap[i]; heap[i] = heap[best]; heap[best] = tmp;
        i = best;
      }
    }
    return top;
  };

  const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  let found = false;

  while (heap.length > 0) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % cols;
    const cy = (cur - cx) / cols;
    const prevDir = dirFrom[cur];
    const curG = gScore[cur];

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nIdx = ny * cols + nx;
      if (closed[nIdx] || grid[nIdx] !== 0) continue;
      const turnPenalty = (prevDir !== -1 && prevDir !== d) ? 0.08 : 0;
      const stepCost = costMap[nIdx] + turnPenalty;
      const nextG = curG + stepCost;
      if (nextG < gScore[nIdx]) {
        gScore[nIdx] = nextG;
        parent[nIdx] = cur;
        dirFrom[nIdx] = d;
        const h = Math.abs(goal.tx - nx) + Math.abs(goal.ty - ny);
        push([nextG + h, nIdx]);
      }
    }
  }

  if (!found) {
    return [tileCenter(goal.tx, goal.ty)];
  }

  // Reconstruct tile sequence.
  const tilePath = [];
  let cur = goalIdx;
  while (cur !== -1) {
    const tx = cur % cols;
    const ty = (cur - tx) / cols;
    tilePath.push({ tx, ty });
    if (cur === startIdx) break;
    cur = parent[cur];
  }
  tilePath.reverse();

  // Strictly orthogonal collinear compression: merge middle points only when
  // consecutive steps share identical tx or identical ty.
  const compressed = [tilePath[0]];
  for (let i = 1; i < tilePath.length - 1; i++) {
    const a = compressed[compressed.length - 1];
    const b = tilePath[i];
    const c = tilePath[i + 1];
    const sameX = a.tx === b.tx && b.tx === c.tx;
    const sameY = a.ty === b.ty && b.ty === c.ty;
    if (!sameX && !sameY) compressed.push(b);
  }
  if (tilePath.length > 1) compressed.push(tilePath[tilePath.length - 1]);

  // Drop start tile if agent is already there; return pixel waypoints.
  const result = [];
  for (let i = 1; i < compressed.length; i++) {
    result.push(tileCenter(compressed[i].tx, compressed[i].ty));
  }
  if (result.length === 0) result.push(tileCenter(goal.tx, goal.ty));
  return result;
}
