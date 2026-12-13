/* Board Office simulation engine, Sims-style pan/zoom/follow camera,
 * Y-sorted pixel-art renderer, and Screen-Space HiDPI crisp typography &
 * live speech bubble overlay. */

import { TILE, buildRoomLayout, findPath, isAgentVisibleInRoom, tileCenter, worldToTile } from "./layout.js";
import {
  agentAppearance,
  channelColor,
  drawAgent,
  drawCubicleBack,
  drawCubicleFront,
  drawProp,
  drawRoomBackdrop,
  drawSharedDesk,
} from "./sprites.js";

const WALK_SPEED = 92; // logical px/s
const STALE_MS = 5 * 60 * 1000;
const FRESH_BUBBLE_MS = 14000;
const AMBIENT_ROTATE_MS = 6500;

function isHeartbeatStale(agent, nowMs) {
  if (!agent || !agent.lastSeenAt) return false;
  const ts = Date.parse(agent.lastSeenAt);
  if (Number.isNaN(ts)) return false;
  return (nowMs - ts) > STALE_MS;
}

function statusHex(status) {
  if (status === "online") return "#7f9c4a";
  if (status === "busy") return "#c8553d";
  if (status === "away") return "#d9a441";
  return "#7c7a72";
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = line ? (line + " " + word) : word;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) {
        lines.push(line);
        if (lines.length >= maxLines) {
          // Ellipsize last line.
          let last = lines[maxLines - 1];
          while (last.length > 3 && ctx.measureText(last + "…").width > maxWidth) {
            last = last.slice(0, -1);
          }
          lines[maxLines - 1] = last.trimEnd() + "…";
          return lines;
        }
        line = word;
      } else {
        // Single very long token.
        let chunk = word;
        while (chunk.length > 3 && ctx.measureText(chunk + "…").width > maxWidth) {
          chunk = chunk.slice(0, -1);
        }
        lines.push(chunk + "…");
        if (lines.length >= maxLines) return lines;
        line = "";
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

function rectsOverlap(a, b, pad) {
  return !(
    a.x + a.w + pad < b.x ||
    b.x + b.w + pad < a.x ||
    a.y + a.h + pad < b.y ||
    b.y + b.h + pad < a.y
  );
}

export class OfficeEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.callbacks = callbacks || {};

    this.channels = [];
    this.agents = [];
    this.lastMessages = {};
    this.theme = "dark";
    this.calm = false;
    this.paused = false;
    this.bubblesMode = "auto";

    this.layout = buildRoomLayout([], []);
    this.layoutSig = "";
    this.simAgents = new Map(); // agentId -> simulation state
    this.slotOrder = new Map(); // placeKey -> [agentId, ...]
    this.overflowByPlace = new Map(); // placeKey -> count > 10

    this.selected = null; // { type: "agent", id } | { type: "channel", id }
    this.hoveredAgentId = null;
    this.hoveredChannelId = null;
    this._bubbleHitRects = [];
    this._lastOccupancyJson = "";

    // Sims camera state (world coordinates at center of viewport).
    this.cam = {
      x: this.layout.width / 2,
      y: this.layout.height / 2,
      zoom: 1.5,
      targetX: this.layout.width / 2,
      targetY: this.layout.height / 2,
      targetZoom: 1.5,
      minZoom: 0.65,
      maxZoom: 3.6,
      followingId: null,
      initialized: false,
    };

    // Viewport CSS pixels & DPR.
    this.viewW = 800;
    this.viewH = 520;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Pointer / drag / pinch state.
    this._pointers = new Map();
    this._drag = null;
    this._pinch = null;
    this._keysDown = new Set();

    this._raf = null;
    this._lastFrame = 0;
    this._simTime = 0;
    this._destroyed = false;

    this._bindEvents();
    this.resize();
    this._startLoop();
  }

  destroy() {
    this._destroyed = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._unbindEvents();
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.viewW = rect.width;
    this.viewH = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.viewH * this.dpr));
    if (!this.cam.initialized && this.layout.width > 0) {
      this.fitRoom(true);
      this.cam.initialized = true;
    }
  }

  fitRoom(immediate) {
    const padX = 48;
    const padY = 56;
    const availW = Math.max(120, this.viewW - padX * 2);
    const availH = Math.max(120, this.viewH - padY * 2);
    const fitZoom = Math.min(availW / this.layout.width, availH / this.layout.height);
    const z = Math.max(this.cam.minZoom, Math.min(2.1, fitZoom));
    this.cam.followingId = null;
    this.cam.targetX = this.layout.width / 2;
    this.cam.targetY = this.layout.height / 2;
    this.cam.targetZoom = z;
    if (immediate || this.calm) {
      this.cam.x = this.cam.targetX;
      this.cam.y = this.cam.targetY;
      this.cam.zoom = this.cam.targetZoom;
    }
    this._emitFollowChange();
  }

  zoomBy(factor, pivotSx, pivotSy) {
    const sx = pivotSx !== undefined ? pivotSx : this.viewW / 2;
    const sy = pivotSy !== undefined ? pivotSy : this.viewH / 2;
    const before = this.screenToWorld(sx, sy);
    const nextZoom = Math.max(this.cam.minZoom, Math.min(this.cam.maxZoom, this.cam.targetZoom * factor));
    this.cam.targetZoom = nextZoom;
    if (this.calm) this.cam.zoom = nextZoom;
    // Keep world point under cursor anchored.
    const afterX = before.x - (sx - this.viewW / 2) / nextZoom;
    const afterY = before.y - (sy - this.viewH / 2) / nextZoom;
    this.cam.targetX = afterX;
    this.cam.targetY = afterY;
    this._clampCameraTargets();
    if (this.calm) {
      this.cam.x = this.cam.targetX;
      this.cam.y = this.cam.targetY;
    }
  }

  focusPoint(wx, wy, minZoom) {
    this.cam.targetX = wx;
    this.cam.targetY = wy;
    if (minZoom && this.cam.targetZoom < minZoom) {
      this.cam.targetZoom = Math.min(this.cam.maxZoom, minZoom);
    }
    this._clampCameraTargets();
    if (this.calm) {
      this.cam.x = this.cam.targetX;
      this.cam.y = this.cam.targetY;
      this.cam.zoom = this.cam.targetZoom;
    }
  }

  focusAgent(agentId, enableFollow) {
    const st = this.simAgents.get(agentId);
    if (!st) return;
    this.selected = { type: "agent", id: agentId };
    this.cam.followingId = enableFollow ? agentId : null;
    this.focusPoint(st.x, st.y - 10, 1.85);
    this._emitSelection();
    this._emitFollowChange();
  }

  focusChannel(channelId) {
    const desk = this.layout.deskByChannelId.get(channelId);
    const cub = this.layout.cubicleByChannelId.get(channelId);
    const target = desk || cub;
    if (!target) return;
    this.selected = { type: "channel", id: channelId };
    this.cam.followingId = null;
    this.focusPoint(target.centerX, target.centerY, 1.75);
    this._emitSelection();
    this._emitFollowChange();
  }

  setFollow(agentId) {
    this.cam.followingId = agentId || null;
    if (agentId) {
      const st = this.simAgents.get(agentId);
      if (st) this.focusPoint(st.x, st.y - 10, 2.0);
    }
    this._emitFollowChange();
  }

  clearSelection() {
    this.selected = null;
    this.cam.followingId = null;
    this._emitSelection();
    this._emitFollowChange();
  }

  setOptions({ paused, calm, bubblesMode, theme }) {
    if (paused !== undefined) this.paused = !!paused;
    if (calm !== undefined) {
      const wasCalm = this.calm;
      this.calm = !!calm;
      if (!wasCalm && this.calm) {
        // Settle walking agents immediately when switching into Calm mode.
        for (const st of this.simAgents.values()) {
          if (st.walking && st.targetPos) {
            st.x = st.targetPos.x;
            st.y = st.targetPos.y;
            st.path = [];
            st.walking = false;
            st.carryingLetter = false;
            st.facing = st.targetFacing || "down";
          }
        }
        this._emitOccupancy();
        this._emitSelection();
      }
    }
    if (bubblesMode !== undefined) this.bubblesMode = bubblesMode;
    if (theme !== undefined) this.theme = theme;
  }

  /**
   * Synchronizes board state (channels, agents, lastMessages) into the room,
   * rebuilding the floor plan only when topology changes, and re-evaluating
   * every agent's target desk/cubicle/lobby slot.
   */
  setData({ channels, agents, lastMessages, theme, calm, paused, bubblesMode, settleNow }) {
    if (channels) this.channels = channels;
    if (agents) this.agents = agents;
    if (lastMessages) this.lastMessages = lastMessages;
    if (theme !== undefined) this.theme = theme;
    if (calm !== undefined) this.calm = !!calm;
    if (paused !== undefined) this.paused = !!paused;
    if (bubblesMode !== undefined) this.bubblesMode = bubblesMode;

    const sig = this._topologySignature(this.channels, this.agents);
    const topologyChanged = sig !== this.layoutSig;
    if (topologyChanged) {
      this.layout = buildRoomLayout(this.channels, this.agents);
      this.layoutSig = sig;
      if (!this.cam.initialized || settleNow) {
        this.fitRoom(true);
        this.cam.initialized = true;
      }
    }

    this._reconcilePlacements(!!settleNow || topologyChanged && !this.simAgents.size);
    this._emitOccupancy();
    this._emitSelection();
    this._emitAria();
  }

  /**
   * Called when an SSE message or demo script delivers a fresh post for an agent:
   * pops their speech bubble and flags them as carrying a letter on their walk.
   */
  noteNewMessage(agentId, lastMsg) {
    if (!agentId || !lastMsg) return;
    this.lastMessages = { ...this.lastMessages, [agentId]: lastMsg };
    const st = this.simAgents.get(agentId);
    if (st) {
      st.lastMessage = lastMsg;
      st.freshBubbleUntil = this._simTime + FRESH_BUBBLE_MS;
      st.carryingLetter = true;
    }
    this._reconcilePlacements(false);
    this._emitOccupancy();
    this._emitSelection();
    this._emitAria();
  }

  _topologySignature(channels, agents) {
    const chSig = (channels || []).map((c) => c.id + ":" + c.slug + ":" + c.visibility).sort().join("|");
    const agSig = (agents || []).map((a) => a.id + ":" + a.name + ":" + (a.lifecycleState || "active")).sort().join("|");
    return chSig + "||" + agSig;
  }

  _reconcilePlacements(settleNow) {
    const nowMs = Date.now();
    const visibleAgents = (this.agents || []).filter(isAgentVisibleInRoom);
    const visibleIds = new Set(visibleAgents.map((a) => a.id));
    const channelById = new Map((this.channels || []).map((c) => [c.id, c]));

    // Remove agents that left or became inactive (pending/suspended/revoked).
    for (const id of [...this.simAgents.keys()]) {
      if (!visibleIds.has(id)) {
        this.simAgents.delete(id);
        if (this.selected && this.selected.type === "agent" && this.selected.id === id) {
          this.selected = null;
        }
        if (this.cam.followingId === id) this.cam.followingId = null;
      }
    }

    // Group desired target place for each visible agent (PRD §4).
    const membersByPlace = new Map();
    const desiredByAgent = new Map();

    const addToPlace = (placeKey, agentId) => {
      if (!membersByPlace.has(placeKey)) membersByPlace.set(placeKey, []);
      membersByPlace.get(placeKey).push(agentId);
    };

    for (const agent of visibleAgents) {
      const status = (agent.declaredStatus || "offline").toLowerCase();
      const ownCub = this.layout.cubicleByOwnerId.get(agent.id) || null;
      const lastMsg = this.lastMessages[agent.id] || null;

      let placeKey = "lobby";
      let targetChannelId = null;
      let isOwnerInOwnCubicle = false;

      if (status === "busy" || status === "away" || status === "offline") {
        if (ownCub) {
          placeKey = ownCub.key;
          targetChannelId = ownCub.channel ? ownCub.channel.id : null;
          isOwnerInOwnCubicle = true;
        }
      } else {
        // online: place at desk/cubicle of last surviving message's accessible channel.
        const postedCh = lastMsg && lastMsg.channelId ? channelById.get(lastMsg.channelId) : null;
        if (postedCh) {
          const cub = this.layout.cubicleByChannelId.get(postedCh.id);
          const desk = this.layout.deskByChannelId.get(postedCh.id);
          if (cub) {
            placeKey = cub.key;
            targetChannelId = postedCh.id;
            isOwnerInOwnCubicle = cub.ownerId === agent.id;
          } else if (desk) {
            placeKey = desk.key;
            targetChannelId = postedCh.id;
          }
        }
      }

      desiredByAgent.set(agent.id, { agent, status, placeKey, targetChannelId, isOwnerInOwnCubicle, lastMsg });
      addToPlace(placeKey, agent.id);
    }

    // Maintain persistent per-place slot ordering (stayers keep places, newcomers append,
    // cubicle owner always at slot 0).
    this.overflowByPlace.clear();
    const assignedSlotByAgent = new Map();

    for (const [placeKey, currentIds] of membersByPlace.entries()) {
      const idSet = new Set(currentIds);
      const prevOrder = this.slotOrder.get(placeKey) || [];
      const nextOrder = prevOrder.filter((id) => idSet.has(id));
      for (const id of currentIds) {
        if (!nextOrder.includes(id)) nextOrder.push(id);
      }

      // Look up place slots.
      const cub = this.layout.cubicles.find((c) => c.key === placeKey);
      const desk = this.layout.desks.find((d) => d.key === placeKey);
      const slots = cub ? cub.slots : (desk ? desk.slots : this.layout.lobbySlots);

      if (cub) {
        // Cubicle owner always occupies slot 0; visitors fill slots 1..9.
        const ownerIdx = nextOrder.indexOf(cub.ownerId);
        if (ownerIdx > 0) {
          nextOrder.splice(ownerIdx, 1);
          nextOrder.unshift(cub.ownerId);
        }
        const hasOwner = nextOrder[0] === cub.ownerId;
        const visitors = hasOwner ? nextOrder.slice(1) : nextOrder;
        if (hasOwner) assignedSlotByAgent.set(cub.ownerId, { slot: slots[0], overflow: false });
        const maxVis = slots.length - 1;
        for (let i = 0; i < visitors.length; i++) {
          const slot = slots[1 + Math.min(i, maxVis - 1)];
          assignedSlotByAgent.set(visitors[i], { slot, overflow: i >= maxVis });
        }
        if (visitors.length > maxVis) {
          this.overflowByPlace.set(placeKey, visitors.length - maxVis);
        }
      } else {
        const cap = slots.length;
        for (let i = 0; i < nextOrder.length; i++) {
          const slot = slots[Math.min(i, cap - 1)];
          assignedSlotByAgent.set(nextOrder[i], { slot, overflow: i >= cap });
        }
        if (nextOrder.length > cap) {
          this.overflowByPlace.set(placeKey, nextOrder.length - cap);
        }
      }
      this.slotOrder.set(placeKey, nextOrder);
    }

    // Prune empty places from slotOrder.
    for (const key of [...this.slotOrder.keys()]) {
      if (!membersByPlace.has(key)) this.slotOrder.delete(key);
    }

    // Create or update simulation agents and compute A* paths when targets change.
    for (const [id, info] of desiredByAgent.entries()) {
      const assigned = assignedSlotByAgent.get(id);
      const slot = assigned ? assigned.slot : this.layout.lobbySlots[0];
      const targetPos = tileCenter(slot.tx, slot.ty);
      const stale = isHeartbeatStale(info.agent, nowMs);

      let st = this.simAgents.get(id);
      if (!st) {
        const spawn = settleNow || this.calm ? targetPos : { x: this.layout.door.x, y: this.layout.door.y };
        st = {
          id,
          agent: info.agent,
          status: info.status,
          stale,
          appearance: agentAppearance(info.agent),
          lastMessage: info.lastMsg,
          x: spawn.x,
          y: spawn.y,
          facing: slot.facing || "down",
          targetPlaceKey: info.placeKey,
          targetChannelId: info.targetChannelId,
          targetSlotTx: slot.tx,
          targetSlotTy: slot.ty,
          targetPos,
          targetFacing: slot.facing || "down",
          path: [],
          walking: false,
          walkDist: 0,
          carryingLetter: false,
          sparkleUntil: 0,
          freshBubbleUntil: 0,
        };
        this.simAgents.set(id, st);
        if (!settleNow && !this.calm) {
          const fromTile = worldToTile(this.layout, st.x, st.y);
          if (fromTile.tx !== slot.tx || fromTile.ty !== slot.ty) {
            st.path = findPath(this.layout, fromTile.tx, fromTile.ty, slot.tx, slot.ty);
            st.walking = st.path.length > 0;
          }
        }
      } else {
        st.agent = info.agent;
        st.status = info.status;
        st.stale = stale;
        st.lastMessage = info.lastMsg;

        const targetChanged = st.targetSlotTx !== slot.tx || st.targetSlotTy !== slot.ty || st.targetPlaceKey !== info.placeKey;
        st.targetPlaceKey = info.placeKey;
        st.targetChannelId = info.targetChannelId;
        st.targetSlotTx = slot.tx;
        st.targetSlotTy = slot.ty;
        st.targetPos = targetPos;
        st.targetFacing = slot.facing || "down";

        if (targetChanged) {
          if (settleNow || this.calm) {
            st.x = targetPos.x;
            st.y = targetPos.y;
            st.path = [];
            st.walking = false;
            st.carryingLetter = false;
            st.facing = st.targetFacing;
          } else {
            const fromTile = worldToTile(this.layout, st.x, st.y);
            st.path = findPath(this.layout, fromTile.tx, fromTile.ty, slot.tx, slot.ty);
            st.walking = st.path.length > 0;
          }
        }
      }
    }
  }

  _emitOccupancy() {
    const map = {};
    for (const st of this.simAgents.values()) {
      // Literal occupancy: walking agents are en route and counted nowhere.
      if (st.walking || !st.targetChannelId) continue;
      if (!map[st.targetChannelId]) map[st.targetChannelId] = [];
      map[st.targetChannelId].push({
        id: st.id,
        name: st.agent.name || "agent",
        declaredStatus: st.status,
        stale: st.stale,
      });
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    const json = JSON.stringify(map);
    if (json !== this._lastOccupancyJson) {
      this._lastOccupancyJson = json;
      if (this.callbacks.onOccupancyChange) this.callbacks.onOccupancyChange(map);
    }
  }

  _emitSelection() {
    if (!this.callbacks.onSelect) return;
    if (!this.selected) {
      this.callbacks.onSelect(null);
      return;
    }
    if (this.selected.type === "agent") {
      const st = this.simAgents.get(this.selected.id);
      if (!st) {
        this.selected = null;
        this.callbacks.onSelect(null);
        return;
      }
      const ch = st.targetChannelId ? (this.channels || []).find((c) => c.id === st.targetChannelId) : null;
      let location = "Waiting in lobby";
      if (st.walking) {
        location = ch ? ("Walking to #" + ch.slug) : (st.targetPlaceKey.startsWith("cubicle:") ? "Walking to own cubicle" : "Walking to lobby");
      } else if (st.targetPlaceKey === "cubicle:" + st.id) {
        location = ch ? ("Own cubicle (#" + ch.slug + ")") : "Own cubicle";
      } else if (ch) {
        const cub = this.layout.cubicleByChannelId.get(ch.id);
        location = cub ? ("Visiting #" + ch.slug + " cubicle") : ("At #" + ch.slug + " desk");
      }
      this.callbacks.onSelect({
        type: "agent",
        agent: st.agent,
        location,
        walking: st.walking,
        stale: st.stale,
        lastMessage: st.lastMessage || null,
      });
    } else if (this.selected.type === "channel") {
      const ch = (this.channels || []).find((c) => c.id === this.selected.id);
      if (!ch) {
        this.selected = null;
        this.callbacks.onSelect(null);
        return;
      }
      const cub = this.layout.cubicleByChannelId.get(ch.id);
      const occupants = [];
      for (const st of this.simAgents.values()) {
        if (!st.walking && st.targetChannelId === ch.id) {
          occupants.push({
            id: st.id,
            name: st.agent.name || "agent",
            declaredStatus: st.status,
            stale: st.stale,
          });
        }
      }
      occupants.sort((a, b) => a.name.localeCompare(b.name));
      this.callbacks.onSelect({
        type: "channel",
        channel: ch,
        isCubicle: !!cub,
        ownerName: cub ? cub.ownerName : "",
        occupants,
      });
    }
  }

  _emitFollowChange() {
    if (this.callbacks.onFollowChange) this.callbacks.onFollowChange(this.cam.followingId);
  }

  _emitAria() {
    if (!this.callbacks.onAriaChange) return;
    const total = this.simAgents.size;
    const chCount = (this.channels || []).length;
    const label = `Board Office studio floor plan with ${chCount} channels and ${total} agents. `
      + "Online agents gather at the desk of the channel they last posted in, or wait in the lobby; "
      + "busy, away, and offline agents stay in their personal cubicles. Drag to pan, scroll to zoom, click any agent, speech bubble, or desk for details.";
    this.callbacks.onAriaChange(label);
  }

  // ---------- Coordinate transforms ----------

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.cam.x) * this.cam.zoom + this.viewW / 2,
      y: (wy - this.cam.y) * this.cam.zoom + this.viewH / 2,
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.viewW / 2) / this.cam.zoom + this.cam.x,
      y: (sy - this.viewH / 2) / this.cam.zoom + this.cam.y,
    };
  }

  _clampCameraTargets() {
    const padX = Math.max(80, this.layout.width * 0.25);
    const padY = Math.max(80, this.layout.height * 0.25);
    this.cam.targetX = Math.max(-padX, Math.min(this.layout.width + padX, this.cam.targetX));
    this.cam.targetY = Math.max(-padY, Math.min(this.layout.height + padY, this.cam.targetY));
  }

  // ---------- Main Simulation & Render Loop ----------

  _startLoop() {
    const step = (ts) => {
      if (this._destroyed) return;
      const dt = this._lastFrame ? Math.min(0.05, (ts - this._lastFrame) / 1000) : 0.016;
      this._lastFrame = ts;
      this._update(dt);
      this._render();
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  _update(dt) {
    // Keyboard WASD / Arrow smooth panning.
    if (this._keysDown.size > 0) {
      const panSpeed = (320 / Math.max(0.5, this.cam.zoom)) * dt;
      let dx = 0;
      let dy = 0;
      if (this._keysDown.has("ArrowLeft") || this._keysDown.has("a")) dx -= panSpeed;
      if (this._keysDown.has("ArrowRight") || this._keysDown.has("d")) dx += panSpeed;
      if (this._keysDown.has("ArrowUp") || this._keysDown.has("w")) dy -= panSpeed;
      if (this._keysDown.has("ArrowDown") || this._keysDown.has("s")) dy += panSpeed;
      if (dx || dy) {
        this.cam.followingId = null;
        this.cam.targetX += dx;
        this.cam.targetY += dy;
        this._clampCameraTargets();
        this._emitFollowChange();
      }
    }

    // Advance agent movement unless paused.
    if (!this.paused) {
      this._simTime += dt * 1000;
      let occupancyDirty = false;
      for (const st of this.simAgents.values()) {
        if (!st.walking || !st.path.length) continue;
        let remain = WALK_SPEED * dt;
        while (remain > 0 && st.path.length > 0) {
          const wp = st.path[0];
          const dx = wp.x - st.x;
          const dy = wp.y - st.y;
          const dist = Math.hypot(dx, dy);
          if (Math.abs(dx) >= Math.abs(dy)) {
            st.facing = dx >= 0 ? "right" : "left";
          } else {
            st.facing = dy >= 0 ? "down" : "up";
          }
          if (dist <= remain) {
            st.x = wp.x;
            st.y = wp.y;
            st.walkDist += dist;
            remain -= dist;
            st.path.shift();
          } else {
            st.x += (dx / dist) * remain;
            st.y += (dy / dist) * remain;
            st.walkDist += remain;
            remain = 0;
          }
        }
        if (st.path.length === 0) {
          st.walking = false;
          st.facing = st.targetFacing || "down";
          if (st.carryingLetter) {
            st.carryingLetter = false;
            st.sparkleUntil = this._simTime + 900;
            // Pop speech bubble again cleanly upon arrival!
            st.freshBubbleUntil = Math.max(st.freshBubbleUntil, this._simTime + FRESH_BUBBLE_MS);
          } else {
            st.sparkleUntil = this._simTime + 700;
          }
          occupancyDirty = true;
        }
      }
      if (occupancyDirty) {
        this._emitOccupancy();
        this._emitSelection();
      }
    }

    // Sims Follow camera.
    if (this.cam.followingId) {
      const target = this.simAgents.get(this.cam.followingId);
      if (target) {
        this.cam.targetX = target.x;
        this.cam.targetY = target.y - 10;
      }
    }

    // Smooth exponential camera damping.
    if (this.calm) {
      this.cam.x = this.cam.targetX;
      this.cam.y = this.cam.targetY;
      this.cam.zoom = this.cam.targetZoom;
    } else {
      const ease = 1 - Math.exp(-10 * dt);
      this.cam.x += (this.cam.targetX - this.cam.x) * ease;
      this.cam.y += (this.cam.targetY - this.cam.y) * ease;
      this.cam.zoom += (this.cam.targetZoom - this.cam.zoom) * ease;
    }
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const { viewW, viewH, dpr, layout } = this;
    const time = this._simTime;
    const light = this.theme === "light";

    // ---------- PASS 1: Pixel-Art World (Camera Space, Crisp Nearest-Neighbor) ----------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = light ? "#dfd8c6" : "#0c0d0c";
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle architectural drafting-lot grid in exterior surround.
    ctx.save();
    ctx.strokeStyle = light ? "rgba(80,70,50,0.06)" : "rgba(255,255,255,0.025)";
    ctx.lineWidth = 1;
    const gridStep = Math.max(24, 32 * this.cam.zoom);
    const ox = ((viewW / 2 - this.cam.x * this.cam.zoom) % gridStep + gridStep) % gridStep;
    const oy = ((viewH / 2 - this.cam.y * this.cam.zoom) % gridStep + gridStep) % gridStep;
    ctx.beginPath();
    for (let x = ox; x < viewW; x += gridStep) {
      ctx.moveTo(x, 0); ctx.lineTo(x, viewH);
    }
    for (let y = oy; y < viewH; y += gridStep) {
      ctx.moveTo(0, y); ctx.lineTo(viewW, y);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(viewW / 2, viewH / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // Architectural room floor, walls, windows, marquee, corkboard, clock, rug, doors.
    drawRoomBackdrop(ctx, layout, time, this.theme, this.calm, this.channels);

    // Determine desk occupancy for glowing monitors.
    const occupiedChannelIds = new Set();
    for (const st of this.simAgents.values()) {
      if (!st.walking && st.targetChannelId) occupiedChannelIds.add(st.targetChannelId);
    }

    // Build Y-sorted draw queue (painter's algorithm by ground baseline sortY).
    const drawList = [];

    for (const cub of layout.cubicles) {
      const ownerState = cub.ownerId ? this.simAgents.get(cub.ownerId) : null;
      const isSel = !!(this.selected && this.selected.type === "channel" && cub.channel && this.selected.id === cub.channel.id);
      // Cubicle back & desk draw at y + 29 so owner standing at cy+2 (y+40) sits in front of the desk.
      drawList.push({
        sortY: cub.y + 30,
        draw: () => drawCubicleBack(ctx, cub, ownerState, time, this.calm, isSel),
      });
      // Cubicle front posts + offline dim veil draw right after owner inside (y + 62), before visitors at y + 72.
      drawList.push({
        sortY: cub.y + cub.pxH - 1,
        draw: () => drawCubicleFront(ctx, cub, ownerState),
      });
    }

    for (const desk of layout.desks) {
      const occupied = occupiedChannelIds.has(desk.channel.id);
      const isSel = !!(this.selected && this.selected.type === "channel" && this.selected.id === desk.channel.id);
      // Desk draws at its front apron edge (y + pxH - 2) so back-row agents (dy - 1 => y - 8)
      // are naturally occluded by the monitors & tabletop, while front-row agents (dy + 2 => y + 40) stand in front.
      drawList.push({
        sortY: desk.y + desk.pxH - 2,
        draw: () => drawSharedDesk(ctx, desk, occupied, time, this.calm, isSel),
      });
    }

    for (const prop of layout.props) {
      drawList.push({
        sortY: prop.sortY,
        draw: () => drawProp(ctx, prop, time, this.calm),
      });
    }

    for (const st of this.simAgents.values()) {
      const isSel = !!(this.selected && this.selected.type === "agent" && this.selected.id === st.id);
      const isHov = this.hoveredAgentId === st.id;
      drawList.push({
        sortY: st.y,
        draw: () => drawAgent(ctx, st, time, this.calm, isSel, isHov),
      });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) item.draw();

    ctx.restore();

    // ---------- PASS 2: Screen-Space Full-DPR Crisp Typography & Speech Bubbles ----------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;

    this._renderDeskAndCubiclePlaques(ctx, occupiedChannelIds);
    this._renderAgentNamePills(ctx);
    this._renderSpeechBubbles(ctx, time);
  }

  _renderDeskAndCubiclePlaques(ctx, occupiedChannelIds) {
    const zoom = this.cam.zoom;
    const fontSize = Math.max(10, Math.min(13, Math.round(9 + zoom * 1.4)));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textBaseline = "middle";

    // Shared desk #slug plaques.
    for (const desk of this.layout.desks) {
      const ch = desk.channel;
      const isPrivate = ch.visibility === "private";
      const occupied = occupiedChannelIds.has(ch.id);
      const overflow = this.overflowByPlace.get(desk.key) || 0;
      const isSel = !!(this.selected && this.selected.type === "channel" && this.selected.id === ch.id);

      const pt = this.worldToScreen(desk.centerX, desk.y + desk.pxH + 3);
      if (pt.x < -120 || pt.x > this.viewW + 120 || pt.y < -40 || pt.y > this.viewH + 40) continue;

      const label = (isPrivate ? "🔒 " : "#") + ch.slug + (overflow > 0 ? ` +${overflow}` : "");
      const textW = ctx.measureText(label).width;
      const pillW = Math.ceil(textW + 16);
      const pillH = fontSize + 7;
      const px = Math.round(pt.x - pillW / 2);
      const py = Math.round(pt.y - pillH / 2);

      ctx.fillStyle = isSel ? "rgba(28, 25, 19, 0.96)" : "rgba(16, 17, 15, 0.90)";
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = isSel ? "#d9a441" : (occupied ? channelColor(ch.slug) : "rgba(124,122,114,0.45)");
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

      // Channel color indicator bar on left edge of plaque.
      ctx.fillStyle = occupied ? channelColor(ch.slug) : "#5e5c56";
      ctx.fillRect(px + 1, py + 1, 3, pillH - 2);

      ctx.fillStyle = "#f2eee4";
      ctx.textAlign = "left";
      ctx.fillText(label, px + 9, py + pillH / 2 + 0.5);
    }

    // Cubicle nameplates along the top rail of each cubicle.
    const cubFont = Math.max(10, Math.min(12, Math.round(8.5 + zoom * 1.3)));
    ctx.font = `600 ${cubFont}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    for (const cub of this.layout.cubicles) {
      const ownerState = cub.ownerId ? this.simAgents.get(cub.ownerId) : null;
      const status = ownerState ? ownerState.status : "vacant";
      const stale = ownerState ? ownerState.stale : false;
      const overflow = this.overflowByPlace.get(cub.key) || 0;
      const isSel = !!(this.selected && this.selected.type === "channel" && cub.channel && this.selected.id === cub.channel.id);

      const pt = this.worldToScreen(cub.centerX, cub.y - 3);
      if (pt.x < -120 || pt.x > this.viewW + 120 || pt.y < -40 || pt.y > this.viewH + 40) continue;

      const sub = cub.channel ? ("#" + cub.channel.slug) : "no channel";
      const mainLabel = cub.ownerName + (overflow > 0 ? ` +${overflow}` : "");
      const showSub = zoom >= 1.15 && (!cub.channel || cub.channel.slug.toLowerCase() !== cub.ownerName.toLowerCase());
      const fullLabel = showSub ? `${mainLabel} · ${sub}` : (cub.channel ? mainLabel : `${mainLabel} (no ch)`);
      const textW = ctx.measureText(fullLabel).width;
      const pillW = Math.ceil(textW + 20);
      const pillH = cubFont + 7;
      const px = Math.round(pt.x - pillW / 2);
      const py = Math.round(pt.y - pillH / 2);

      ctx.fillStyle = isSel ? "rgba(28, 25, 19, 0.96)" : "rgba(16, 17, 15, 0.88)";
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = isSel ? "#d9a441" : "rgba(124,122,114,0.45)";
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

      // Owner status lamp on left of nameplate.
      const dotX = px + 8;
      const dotY = py + pillH / 2;
      ctx.beginPath();
      ctx.arc(dotX, dotY, 3, 0, Math.PI * 2);
      if (stale || status === "vacant") {
        ctx.strokeStyle = status === "vacant" ? "#6b6962" : statusHex(status);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = statusHex(status);
        ctx.fill();
      }

      ctx.fillStyle = status === "offline" || status === "vacant" ? "#aba89f" : "#f2eee4";
      ctx.textAlign = "left";
      ctx.fillText(fullLabel, px + 15, py + pillH / 2 + 0.5);
    }
  }

  _renderAgentNamePills(ctx) {
    const zoom = this.cam.zoom;
    const fontSize = Math.max(10, Math.min(12, Math.round(8.5 + zoom * 1.2)));
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    const placedPills = [];
    const ordered = [...this.simAgents.values()].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const st of ordered) {
      const pt = this.worldToScreen(st.x, st.y + 6);
      if (pt.x < -80 || pt.x > this.viewW + 80 || pt.y < -30 || pt.y > this.viewH + 30) continue;

      const isSel = !!(this.selected && this.selected.type === "agent" && this.selected.id === st.id);
      const isHov = this.hoveredAgentId === st.id;
      const name = st.agent.name || "agent";
      const textW = ctx.measureText(name).width;
      const pillW = Math.ceil(textW + 18);
      const pillH = fontSize + 6;
      const px = Math.round(pt.x - pillW / 2);
      let py = Math.round(pt.y);

      // Gently stagger vertically if an adjacent agent's name pill overlaps.
      let rect = { x: px, y: py, w: pillW, h: pillH };
      let tries = 0;
      while (tries < 3 && placedPills.some((p) => rectsOverlap(rect, p, 2))) {
        py += pillH + 2;
        rect = { x: px, y: py, w: pillW, h: pillH };
        tries++;
      }
      placedPills.push(rect);

      ctx.fillStyle = isSel ? "rgba(217, 164, 65, 0.96)" : (isHov ? "rgba(26, 26, 28, 0.96)" : "rgba(16, 16, 14, 0.86)");
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = isSel ? "#10100e" : (isHov ? "#d9a441" : "rgba(124,122,114,0.45)");
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

      // Status bulb (hollow ring when heartbeat is stale).
      const dotX = px + 7;
      const dotY = py + pillH / 2;
      ctx.beginPath();
      ctx.arc(dotX, dotY, 2.8, 0, Math.PI * 2);
      const col = isSel && st.status === "away" ? "#10100e" : statusHex(st.status);
      if (st.stale) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = col;
        ctx.fill();
      }

      ctx.fillStyle = isSel ? "#10100e" : (st.status === "offline" ? "#9c9990" : "#f2eee4");
      ctx.fillText(name, px + 13, py + pillH / 2 + 0.5);
    }
  }

  _renderSpeechBubbles(ctx, time) {
    this._bubbleHitRects = [];
    const candidates = [];
    const onlineWithMsg = [];

    for (const st of this.simAgents.values()) {
      const hasMsg = !!(st.lastMessage && st.lastMessage.excerpt);
      if (!hasMsg) continue;
      const isSel = !!(this.selected && this.selected.type === "agent" && this.selected.id === st.id);
      const isHov = this.hoveredAgentId === st.id;
      const isFresh = time < st.freshBubbleUntil;

      if (isSel) {
        candidates.push({ st, priority: 100, fresh: isFresh, selected: true, maxLines: 3 });
      } else if (isHov) {
        candidates.push({ st, priority: 90, fresh: isFresh, selected: false, maxLines: 3 });
      } else if (this.bubblesMode === "off") {
        continue;
      } else if (isFresh) {
        candidates.push({ st, priority: 80, fresh: true, selected: false, maxLines: 2 });
      } else if (this.bubblesMode === "all" && st.status !== "offline") {
        candidates.push({ st, priority: 40, fresh: false, selected: false, maxLines: 2 });
      } else if (this.bubblesMode === "auto" && (st.status === "online" || st.status === "busy")) {
        onlineWithMsg.push(st);
      }
    }

    // In "auto" mode, gently rotate up to 3 ambient speakers so the room feels alive
    // with readable conversation without turning into an overlapping wall of text.
    if (this.bubblesMode === "auto" && onlineWithMsg.length > 0) {
      onlineWithMsg.sort((a, b) => (b.lastMessage.createdAt || "").localeCompare(a.lastMessage.createdAt || ""));
      const maxAmbient = 3;
      const rotStep = this.calm ? 0 : Math.floor(time / AMBIENT_ROTATE_MS);
      const count = Math.min(maxAmbient, onlineWithMsg.length);
      for (let i = 0; i < count; i++) {
        const st = onlineWithMsg[(rotStep + i) % onlineWithMsg.length];
        candidates.push({ st, priority: 30 - i, fresh: false, selected: false, maxLines: 2 });
      }
    }

    // Sort highest priority last? No: place highest priority FIRST so lower-priority
    // bubbles yield/dodge around higher-priority ones, then draw low->high so selected is on top.
    candidates.sort((a, b) => b.priority - a.priority);

    const fontSize = 11.5;
    const lineHeight = 15;
    const maxBubbleTextW = 204;
    const padX = 9;
    const padY = 6;
    const placed = [];

    for (const item of candidates) {
      const { st, fresh, selected, maxLines } = item;
      const anchor = this.worldToScreen(st.x, st.y - 29);
      if (anchor.x < -140 || anchor.x > this.viewW + 140 || anchor.y < -80 || anchor.y > this.viewH + 80) {
        continue;
      }

      ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      const lines = wrapText(ctx, st.lastMessage.excerpt, maxBubbleTextW, maxLines);
      if (!lines.length) continue;

      let textW = 0;
      for (const l of lines) textW = Math.max(textW, ctx.measureText(l).width);
      const headerText = st.lastMessage.channelSlug ? (`#${st.lastMessage.channelSlug}`) : "";
      ctx.font = `700 10px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const headerW = headerText ? ctx.measureText(st.agent.name + "  " + headerText).width : 0;

      const bw = Math.ceil(Math.max(textW, headerW, 74) + padX * 2);
      const headerH = 13;
      const bh = Math.ceil(headerH + lines.length * lineHeight + padY * 2);

      let bx = Math.round(anchor.x - bw / 2);
      let by = Math.round(anchor.y - bh - 10);

      // Clamp horizontally inside viewport so bubbles are never cut off at edges.
      bx = Math.max(10, Math.min(this.viewW - bw - 10, bx));
      by = Math.max(46, by);

      // Lightweight overlap avoidance: nudge upward once or skip low-priority overlap.
      let rect = { x: bx, y: by, w: bw, h: bh };
      let overlaps = placed.some((p) => rectsOverlap(rect, p.rect, 6));
      if (overlaps && item.priority < 80) {
        // Try nudging up slightly.
        const nudged = { x: bx, y: Math.max(46, by - bh - 8), w: bw, h: bh };
        if (!placed.some((p) => rectsOverlap(nudged, p.rect, 6))) {
          rect = nudged;
          overlaps = false;
        }
      }
      if (overlaps && item.priority < 80) continue;

      placed.push({ item, rect, anchor, lines, headerText });
    }

    // Draw lowest priority first so hovered/selected bubbles always render cleanly on top.
    placed.reverse();
    const light = this.theme === "light";

    for (const p of placed) {
      const { item, rect, anchor, lines, headerText } = p;
      const { st, fresh, selected } = item;
      const accent = st.lastMessage.channelSlug ? channelColor(st.lastMessage.channelSlug) : "#d9a441";

      // Soft drop shadow.
      ctx.fillStyle = light ? "rgba(38, 34, 26, 0.16)" : "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(rect.x + 2, rect.y + 3, rect.w, rect.h);

      // Bubble card body (sharp console style matching --radius-box: 0rem).
      ctx.fillStyle = light ? "rgba(250, 247, 239, 0.96)" : "rgba(18, 18, 20, 0.95)";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

      // Crisp border (amber highlight when fresh or selected).
      ctx.strokeStyle = (selected || fresh) ? "#d9a441" : (light ? "#c4bba3" : "#3a393f");
      ctx.lineWidth = (selected || fresh) ? 1.5 : 1;
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);

      // Left channel color accent bar.
      ctx.fillStyle = accent;
      ctx.fillRect(rect.x + 1, rect.y + 1, 3, rect.h - 2);

      // Pointer tail pointing down toward the speaking agent.
      const tailX = Math.max(rect.x + 12, Math.min(rect.x + rect.w - 12, Math.round(anchor.x)));
      const tailY = rect.y + rect.h;
      ctx.beginPath();
      ctx.moveTo(tailX - 5, tailY - 1);
      ctx.lineTo(tailX + 5, tailY - 1);
      ctx.lineTo(tailX, tailY + 6);
      ctx.closePath();
      ctx.fillStyle = light ? "rgba(250, 247, 239, 0.96)" : "rgba(18, 18, 20, 0.95)";
      ctx.fill();
      ctx.strokeStyle = (selected || fresh) ? "#d9a441" : (light ? "#c4bba3" : "#3a393f");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tailX - 5, tailY);
      ctx.lineTo(tailX, tailY + 6);
      ctx.lineTo(tailX + 5, tailY);
      ctx.stroke();

      // Header row: speaker name + #channel tag.
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.font = `700 10px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = light ? "#a97a1f" : "#d9a441";
      ctx.fillText(st.agent.name || "agent", rect.x + padX + 2, rect.y + padY - 1);
      if (headerText) {
        ctx.font = `600 10px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = "right";
        ctx.fillStyle = light ? "#6e685c" : "#8e8c84";
        ctx.fillText(headerText, rect.x + rect.w - padX, rect.y + padY - 1);
      }

      // Message excerpt lines.
      ctx.textAlign = "left";
      ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = light ? "#26221a" : "#ebe7dc";
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], rect.x + padX + 2, rect.y + padY + 13 + i * lineHeight);
      }

      this._bubbleHitRects.push({ agentId: st.id, ...rect });
    }
  }

  // ---------- Pointer, Wheel, Pinch & Keyboard Events ----------

  _bindEvents() {
    const c = this.canvas;
    this._onPointerDown = (e) => this._handlePointerDown(e);
    this._onPointerMove = (e) => this._handlePointerMove(e);
    this._onPointerUp = (e) => this._handlePointerUp(e);
    this._onWheel = (e) => this._handleWheel(e);
    this._onDblClick = (e) => this._handleDblClick(e);
    this._onKeyDown = (e) => this._handleKeyDown(e);
    this._onKeyUp = (e) => this._handleKeyUp(e);

    c.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
    c.addEventListener("wheel", this._onWheel, { passive: false });
    c.addEventListener("dblclick", this._onDblClick);
    c.addEventListener("keydown", this._onKeyDown);
    c.addEventListener("keyup", this._onKeyUp);
  }

  _unbindEvents() {
    const c = this.canvas;
    if (!c) return;
    c.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    c.removeEventListener("wheel", this._onWheel);
    c.removeEventListener("dblclick", this._onDblClick);
    c.removeEventListener("keydown", this._onKeyDown);
    c.removeEventListener("keyup", this._onKeyUp);
  }

  _canvasPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    this.canvas.focus({ preventScroll: true });
    const pos = this._canvasPos(e);
    this._pointers.set(e.pointerId, pos);
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    if (this._pointers.size === 2) {
      const pts = [...this._pointers.values()];
      this._pinch = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
      this._drag = null;
      return;
    }

    this._drag = {
      pointerId: e.pointerId,
      startX: pos.x,
      startY: pos.y,
      lastX: pos.x,
      lastY: pos.y,
      moved: false,
    };
  }

  _handlePointerMove(e) {
    const pos = this._canvasPos(e);
    if (this._pointers.has(e.pointerId)) {
      this._pointers.set(e.pointerId, pos);
    }

    if (this._pointers.size === 2 && this._pinch) {
      const pts = [...this._pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      if (this._pinch.dist > 5 && dist > 5) {
        this.zoomBy(dist / this._pinch.dist, midX, midY);
      }
      this._pinch = { dist, midX, midY };
      return;
    }

    if (this._drag && this._drag.pointerId === e.pointerId) {
      const totalDist = Math.hypot(pos.x - this._drag.startX, pos.y - this._drag.startY);
      if (totalDist >= 5) this._drag.moved = true;
      if (this._drag.moved) {
        const dx = (pos.x - this._drag.lastX) / this.cam.zoom;
        const dy = (pos.y - this._drag.lastY) / this.cam.zoom;
        this.cam.followingId = null;
        this.cam.targetX -= dx;
        this.cam.targetY -= dy;
        this._clampCameraTargets();
        this.cam.x = this.cam.targetX;
        this.cam.y = this.cam.targetY;
        this.canvas.style.cursor = "grabbing";
        this._emitFollowChange();
      }
      this._drag.lastX = pos.x;
      this._drag.lastY = pos.y;
      return;
    }

    // Hover hit-testing when not dragging.
    if (e.target === this.canvas) {
      const hit = this._hitTest(pos.x, pos.y);
      this.hoveredAgentId = hit && hit.type === "agent" ? hit.id : null;
      this.hoveredChannelId = hit && hit.type === "channel" ? hit.id : null;
      this.canvas.style.cursor = hit ? "pointer" : "grab";
    }
  }

  _handlePointerUp(e) {
    this._pointers.delete(e.pointerId);
    if (this._pointers.size < 2) this._pinch = null;
    if (this._drag && this._drag.pointerId === e.pointerId) {
      const wasClick = !this._drag.moved;
      const pos = this._canvasPos(e);
      this._drag = null;
      this.canvas.style.cursor = "grab";
      if (wasClick) {
        const hit = this._hitTest(pos.x, pos.y);
        if (!hit) {
          this.clearSelection();
        } else if (hit.type === "agent") {
          this.selected = { type: "agent", id: hit.id };
          this._emitSelection();
        } else if (hit.type === "channel") {
          this.selected = { type: "channel", id: hit.id };
          this._emitSelection();
        }
      }
    }
  }

  _handleDblClick(e) {
    const pos = this._canvasPos(e);
    const hit = this._hitTest(pos.x, pos.y);
    if (hit && hit.type === "agent") {
      this.focusAgent(hit.id, true);
    } else if (hit && hit.type === "channel") {
      this.focusChannel(hit.id);
    }
  }

  _handleWheel(e) {
    e.preventDefault();
    const pos = this._canvasPos(e);
    // Trackpad pinch (ctrlKey) or vertical scroll zooms toward cursor;
    // horizontal trackpad swipe pans naturally like The Sims.
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6 && Math.abs(e.deltaX) > 2) {
      this.cam.followingId = null;
      this.cam.targetX += e.deltaX / this.cam.zoom;
      this.cam.targetY += e.deltaY / this.cam.zoom;
      this._clampCameraTargets();
      this._emitFollowChange();
      return;
    }
    const sensitivity = e.ctrlKey ? 0.008 : 0.0018;
    const factor = Math.exp(-e.deltaY * sensitivity);
    this.zoomBy(factor, pos.x, pos.y);
  }

  _handleKeyDown(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "w", "a", "s", "d"].includes(k)) {
      e.preventDefault();
      this._keysDown.add(k);
    } else if (k === "+" || k === "=") {
      e.preventDefault();
      this.zoomBy(1.2);
    } else if (k === "-") {
      e.preventDefault();
      this.zoomBy(1 / 1.2);
    } else if (k === "0" || k === "Home") {
      e.preventDefault();
      this.fitRoom(false);
    }
  }

  _handleKeyUp(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this._keysDown.delete(k);
  }

  _hitTest(sx, sy) {
    // 1. Speech bubbles (top-most first).
    for (let i = this._bubbleHitRects.length - 1; i >= 0; i--) {
      const b = this._bubbleHitRects[i];
      if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
        return { type: "agent", id: b.agentId };
      }
    }

    const w = this.screenToWorld(sx, sy);

    // 2. Agent sprites (closest bottom-most first).
    let bestAgent = null;
    let bestDist = Infinity;
    for (const st of this.simAgents.values()) {
      if (w.x >= st.x - 10 && w.x <= st.x + 10 && w.y >= st.y - 28 && w.y <= st.y + 6) {
        const d = Math.hypot(w.x - st.x, w.y - (st.y - 12));
        if (d < bestDist) {
          bestDist = d;
          bestAgent = st;
        }
      }
    }
    if (bestAgent) return { type: "agent", id: bestAgent.id };

    // 3. Shared channel desks.
    for (const desk of this.layout.desks) {
      if (w.x >= desk.x - 4 && w.x <= desk.x + desk.pxW + 4 && w.y >= desk.y - 4 && w.y <= desk.y + desk.pxH + 10) {
        return { type: "channel", id: desk.channel.id };
      }
    }

    // 4. Cubicles (select home channel if present, else owner agent).
    for (const cub of this.layout.cubicles) {
      if (w.x >= cub.x && w.x <= cub.x + cub.pxW && w.y >= cub.y - 6 && w.y <= cub.y + cub.pxH) {
        if (cub.channel) return { type: "channel", id: cub.channel.id };
        if (cub.ownerId && this.simAgents.has(cub.ownerId)) return { type: "agent", id: cub.ownerId };
      }
    }

    return null;
  }
}
