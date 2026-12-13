/* Procedural pixel-art studio sprites, architectural backdrop, furniture, and
 * character renderers for the Board Office. Drawn in crisp logical pixels
 * (TILE = 16) with warm wood, petrol-teal wainscoting, amber BBS signage,
 * espresso & server nooks, and expressive human + retro-CRT bot figures. */

import { TILE } from "./layout.js";

export function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const CHANNEL_PALETTE = [
  "#d9a441", // amber gold
  "#4fb3a9", // petrol teal
  "#7aa2c9", // steel blue
  "#7f9c4a", // sage green
  "#d4698a", // rose
  "#9a7bc8", // violet
  "#e08a3c", // burnt orange
  "#63976b", // forest
  "#c8553d", // terracotta
];

export function channelColor(slug) {
  const h = hashStr(slug || "general");
  return CHANNEL_PALETTE[h % CHANNEL_PALETTE.length];
}

const SKIN_TONES = ["#f2cfb6", "#e4b28f", "#c98b62", "#9b6442", "#6e442b"];
const HAIR_COLORS = ["#241c17", "#4f3222", "#8e5834", "#c6924a", "#1c2430", "#7d322b"];
const OUTFIT_COLORS = [
  { main: "#c45b44", dark: "#8e3c2b", hi: "#de7962" },
  { main: "#468982", dark: "#2e5f5a", hi: "#64aba4" },
  { main: "#5476a8", dark: "#375178", hi: "#7497c9" },
  { main: "#c4943b", dark: "#8c6622", hi: "#deb35b" },
  { main: "#785ea6", dark: "#523d78", hi: "#977dc4" },
  { main: "#688c49", dark: "#47632e", hi: "#87ad66" },
  { main: "#a85675", dark: "#753850", hi: "#c77494" },
  { main: "#576570", dark: "#39444d", hi: "#768694" },
];
const BOT_CHASSIS = [
  { main: "#7e9cb8", dark: "#4f6880", hi: "#a8c4de", visor: "#5eead4" },
  { main: "#c29248", dark: "#876128", hi: "#e0b66c", visor: "#fde047" },
  { main: "#699c8c", dark: "#41695c", hi: "#92c4b4", visor: "#a7f3d0" },
  { main: "#9c82b8", dark: "#695282", hi: "#c1a8db", visor: "#f0abfc" },
  { main: "#b87462", dark: "#80493b", hi: "#db9b8a", visor: "#fdba74" },
  { main: "#8a949c", dark: "#596269", hi: "#b3bdc4", visor: "#7dd3fc" },
];

export function agentAppearance(agent) {
  const h = hashStr(agent.id || agent.name || "agent");
  const isBot = (agent.kind || "").toLowerCase() !== "human";
  return {
    isBot,
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hair: HAIR_COLORS[(h >>> 3) % HAIR_COLORS.length],
    hairStyle: (h >>> 6) % 5,
    outfit: OUTFIT_COLORS[(h >>> 9) % OUTFIT_COLORS.length],
    bot: BOT_CHASSIS[(h >>> 4) % BOT_CHASSIS.length],
    hasGlasses: ((h >>> 13) & 3) === 0,
    hasCap: ((h >>> 15) & 7) === 1,
    hasHeadphones: ((h >>> 18) & 5) === 2,
    blinkOffset: (h % 37) * 130,
  };
}

function r(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/**
 * Draws the entire room architectural shell: exterior drop shadow, wood plank
 * floor, terrazzo side nooks, woven lobby rug, petrol-teal north wall,
 * paned windows with sun/moonlight shafts, NO-CARRIER BBS marquee, corkboard,
 * live analog wall clock, framed retro posters, and south entrance doors.
 */
export function drawRoomBackdrop(ctx, layout, time, theme, calm, channels) {
  const { width, height, wallRows, westNook, eastNook, rug, door } = layout;
  const light = theme === "light";
  const wallH = wallRows * TILE;

  // Exterior building drop shadow on the architectural studio lot.
  r(ctx, 6, 8, width, height, light ? "rgba(65,55,40,0.22)" : "rgba(0,0,0,0.55)");
  r(ctx, -2, -2, width + 4, height + 4, light ? "#3e372c" : "#1c1f21");

  // Main warm honey-oak wood plank floor.
  r(ctx, TILE, wallH, width - TILE * 2, height - wallH - TILE, "#6a4d34");
  const plankH = 4;
  const plankW = 24;
  const plankShades = ["#6d5036", "#654931", "#73553a", "#684b33"];
  for (let py = wallH; py < height - TILE; py += plankH) {
    const rowIdx = ((py - wallH) / plankH) | 0;
    const offset = (rowIdx % 2) * 12;
    for (let px = TILE - offset; px < width - TILE; px += plankW) {
      const shade = plankShades[(rowIdx * 3 + ((px / plankW) | 0)) & 3];
      const clipX = Math.max(TILE, px);
      const clipW = Math.min(width - TILE, px + plankW) - clipX;
      if (clipW > 0) {
        r(ctx, clipX, py, clipW, plankH - 1, shade);
        r(ctx, clipX, py + plankH - 1, clipW, 1, "#583f29");
        if (px >= TILE) r(ctx, px, py, 1, plankH, "#553c27");
      }
    }
  }

  // Slate-terrazzo checkerboard floor in West Espresso Nook & East Server Nook.
  const drawTerrazzo = (nook) => {
    const x0 = nook.tx * TILE;
    const y0 = nook.ty * TILE;
    const w0 = nook.w * TILE;
    const h0 = nook.h * TILE;
    for (let y = 0; y < h0; y += 8) {
      for (let x = 0; x < w0; x += 8) {
        const even = (((x >> 3) + (y >> 3)) & 1) === 0;
        r(ctx, x0 + x, y0 + y, 8, 8, even ? "#2c353a" : "#252d31");
        r(ctx, x0 + x + 2, y0 + y + 2, 1, 1, "#3b474d");
        r(ctx, x0 + x + 5, y0 + y + 5, 1, 1, "#1e2428");
      }
    }
    // Brass floor transition strip.
    r(ctx, x0, y0 + h0 - 1, w0, 1, "#8f7141");
    const edgeX = nook === westNook ? x0 + w0 - 1 : x0;
    r(ctx, edgeX, y0, 1, h0, "#8f7141");
  };
  drawTerrazzo(westNook);
  drawTerrazzo(eastNook);

  // Subtle ambient shadow cast by north wall onto floor.
  r(ctx, TILE, wallH, width - TILE * 2, 4, "rgba(0,0,0,0.22)");

  // Woven burgundy & amber kilim rug in Lobby.
  drawKilimRug(ctx, rug);

  // Subtle woven studio hallway runner between cubicle wing and shared desk wing (100% walkable).
  if (layout.cubicles.length && layout.desks.length) {
    const firstDeskY = Math.min(...layout.desks.map((d) => d.y));
    const runnerY = firstDeskY - TILE * 3;
    const runnerX = (layout.westNook.tx + layout.westNook.w + 2) * TILE;
    const runnerW = (layout.eastNook.tx - 2) * TILE - runnerX;
    if (runnerW > 64 && runnerY > wallH + 40) {
      r(ctx, runnerX, runnerY, runnerW, 18, "#293f44");
      r(ctx, runnerX + 2, runnerY + 2, runnerW - 4, 14, "#1f3236");
      r(ctx, runnerX + 4, runnerY + 4, runnerW - 8, 10, "#2c464c");
      for (let rx = runnerX + 12; rx < runnerX + runnerW - 12; rx += 20) {
        r(ctx, rx, runnerY + 8, 6, 2, "#b5843c");
      }
    }
  }

  // North architectural wall (petrol-teal plaster + darker wainscoting + walnut chair rail).
  r(ctx, 0, 0, width, wallH, "#1a2f34");
  r(ctx, TILE, 0, width - TILE * 2, 2, "#243f46");
  // Subtle plaster texture stripes.
  for (let wx = TILE; wx < width - TILE; wx += 16) {
    r(ctx, wx, 4, 1, wallH - 22, "rgba(255,255,255,0.03)");
  }
  // Lower wainscoting panels.
  const wainscotY = wallH - 22;
  r(ctx, TILE, wainscotY, width - TILE * 2, 22, "#132327");
  r(ctx, TILE, wainscotY - 2, width - TILE * 2, 2, "#5c422c"); // walnut chair rail
  r(ctx, TILE, wainscotY, width - TILE * 2, 1, "#7a593d");
  for (let px = TILE + 6; px < width - TILE - 10; px += 20) {
    r(ctx, px, wainscotY + 4, 14, 12, "#101e22");
    r(ctx, px + 1, wainscotY + 5, 12, 10, "#15272c");
  }
  // Baseboard trim.
  r(ctx, TILE, wallH - 4, width - TILE * 2, 4, "#36271a");
  r(ctx, TILE, wallH - 4, width - TILE * 2, 1, "#4f3a27");

  // Side and bottom architectural walls (dark slate-walnut cross-section).
  r(ctx, 0, 0, TILE, height, "#232629");
  r(ctx, TILE - 2, 0, 2, height, "#3c4146");
  r(ctx, width - TILE, 0, TILE, height, "#232629");
  r(ctx, width - TILE, 0, 2, height, "#3c4146");
  r(ctx, 0, height - TILE, width, TILE, "#232629");
  r(ctx, TILE, height - TILE, width - TILE * 2, 2, "#3c4146");

  // Tall paned studio windows on North wall + soft floor light shafts.
  const winPositions = [
    TILE + 22,
    width - TILE - 58,
  ];
  if (width >= 560) {
    winPositions.push(Math.round(width * 0.28), Math.round(width * 0.72) - 36);
  }
  for (const wx of winPositions) {
    drawStudioWindow(ctx, wx, 8, 36, 30, light, time, calm);
    // Soft diagonal floor light shaft beneath each window.
    ctx.save();
    ctx.fillStyle = light ? "rgba(255, 244, 204, 0.14)" : "rgba(130, 178, 214, 0.08)";
    ctx.beginPath();
    ctx.moveTo(wx + 2, wallH);
    ctx.lineTo(wx + 34, wallH);
    ctx.lineTo(wx + 44, wallH + 28);
    ctx.lineTo(wx + 12, wallH + 28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Centerpiece BBS Marquee Sign: NO-CARRIER · 9600 · 8-N-1 · LOOPBACK
  const signW = 148;
  const signX = Math.round((width - signW) / 2);
  drawBbsMarquee(ctx, signX, 9, signW, 24, time, calm);

  // Corkboard with colorful sticky notes representing active channels (left of marquee).
  const corkX = Math.max(TILE + 66, signX - 66);
  if (corkX + 54 < signX - 4) {
    drawCorkboard(ctx, corkX, 10, 52, 28, channels);
  }

  // Working analog wall clock & framed retro poster (right of marquee).
  const clockX = signX + signW + 18;
  if (clockX + 22 < width - TILE - 64) {
    drawWallClock(ctx, clockX, 20);
  }
  const posterX = clockX + 30;
  if (posterX + 26 < width - TILE - 64) {
    drawFramedPoster(ctx, posterX, 11, 24, 26);
  }

  // South Entrance Double Doors + Welcome Mat.
  const doorLeft = Math.round(door.x - 24);
  r(ctx, doorLeft, height - TILE, 48, TILE, "#4a3320");
  r(ctx, doorLeft + 2, height - TILE + 2, 21, TILE - 4, "#6b4a2f");
  r(ctx, doorLeft + 25, height - TILE + 2, 21, TILE - 4, "#6b4a2f");
  // Glass inserts in entrance doors.
  r(ctx, doorLeft + 5, height - TILE + 4, 15, 6, light ? "#a3c6d9" : "#223b47");
  r(ctx, doorLeft + 28, height - TILE + 4, 15, 6, light ? "#a3c6d9" : "#223b47");
  // Brass handles.
  r(ctx, doorLeft + 20, height - TILE + 8, 2, 3, "#d9a441");
  r(ctx, doorLeft + 26, height - TILE + 8, 2, 3, "#d9a441");

  // Doormat inside entrance.
  const matX = Math.round(door.x - 18);
  const matY = height - TILE - 12;
  r(ctx, matX, matY, 36, 11, "#855e3b");
  r(ctx, matX + 1, matY + 1, 34, 9, "#a3784d");
  r(ctx, matX + 3, matY + 3, 30, 5, "#8f663f");
  // Tiny woven pixel stripes on doormat.
  for (let mx = matX + 5; mx < matX + 31; mx += 4) {
    r(ctx, mx, matY + 5, 2, 1, "#d9a441");
  }
}

function drawStudioWindow(ctx, x, y, w, h, light, time, calm) {
  // Walnut outer frame.
  r(ctx, x - 2, y - 2, w + 4, h + 4, "#4a3523");
  r(ctx, x - 1, y - 1, w + 2, h + 2, "#694c33");
  // Sky backdrop.
  r(ctx, x, y, w, h, light ? "#8cc2de" : "#111b2b");
  r(ctx, x, y + Math.floor(h * 0.55), w, Math.ceil(h * 0.45), light ? "#b6dcf0" : "#18263b");
  if (light) {
    // Drifting sunlit clouds.
    const drift = calm ? 0 : Math.floor((time * 0.004) % w);
    r(ctx, x + ((4 + drift) % (w - 8)), y + 6, 10, 3, "#f5f8fa");
    r(ctx, x + ((6 + drift) % (w - 8)), y + 5, 6, 2, "#ffffff");
    r(ctx, x + ((20 + drift) % (w - 8)), y + 14, 8, 3, "#eef5f8");
  } else {
    // Twinkling stars + crescent moon.
    const twinkle = calm ? 0 : Math.floor(time / 900) % 3;
    r(ctx, x + 5, y + 5, 1, 1, twinkle === 0 ? "#ffffff" : "#8fb3d9");
    r(ctx, x + 15, y + 9, 1, 1, twinkle === 1 ? "#ffffff" : "#8fb3d9");
    r(ctx, x + 28, y + 6, 1, 1, twinkle === 2 ? "#ffffff" : "#8fb3d9");
    r(ctx, x + 10, y + 19, 1, 1, "#799bbd");
    r(ctx, x + 24, y + 18, 1, 1, "#799bbd");
    // Moon.
    r(ctx, x + w - 9, y + 5, 4, 4, "#f0df9e");
    r(ctx, x + w - 7, y + 5, 2, 3, "#111b2b");
  }
  // Distant city skyline silhouette at bottom of window.
  r(ctx, x, y + h - 6, 7, 6, light ? "#6a8ea6" : "#0b121c");
  r(ctx, x + 8, y + h - 9, 8, 9, light ? "#5e8299" : "#0c1420");
  r(ctx, x + 18, y + h - 5, 6, 5, light ? "#6a8ea6" : "#0b121c");
  r(ctx, x + 25, y + h - 8, 11, 8, light ? "#5a7e94" : "#0d1624");
  if (!light) {
    r(ctx, x + 10, y + h - 7, 1, 1, "#d9a441");
    r(ctx, x + 13, y + h - 5, 1, 1, "#d9a441");
    r(ctx, x + 28, y + h - 6, 1, 1, "#7fd4c9");
  }
  // Window mullions (crossbars) + sill.
  r(ctx, x + Math.floor(w / 2) - 1, y, 2, h, "#4a3523");
  r(ctx, x, y + Math.floor(h / 2) - 1, w, 2, "#4a3523");
  r(ctx, x - 3, y + h + 1, w + 6, 3, "#7a583b");
  r(ctx, x - 3, y + h + 3, w + 6, 1, "#3d2a1a");
}

function drawBbsMarquee(ctx, x, y, w, h, time, calm) {
  // Brushed brass bezel + dark CRT sign housing.
  r(ctx, x - 1, y - 1, w + 2, h + 2, "#6b522c");
  r(ctx, x, y, w, h, "#101211");
  r(ctx, x + 1, y + 1, w - 2, h - 2, "#171a18");
  // Subtle scanlines.
  for (let sy = y + 2; sy < y + h - 2; sy += 2) {
    r(ctx, x + 2, sy, w - 4, 1, "rgba(0,0,0,0.22)");
  }
  // Blinking modem status LEDs on left (TX, RX, CD).
  const phase = calm ? 0 : Math.floor(time / 420);
  const txOn = calm || (phase % 3 === 0);
  const rxOn = calm || ((phase + 1) % 4 !== 0);
  const cdOn = true;
  r(ctx, x + 5, y + 5, 3, 3, cdOn ? "#7f9c4a" : "#2a3320");
  r(ctx, x + 5, y + 10, 3, 3, txOn ? "#d9a441" : "#3b3019");
  r(ctx, x + 5, y + 15, 3, 3, rxOn ? "#4fb3a9" : "#1c3330");

  // Crisp pixel-styled amber readout (marker string "NO-CARRIER · 9600 · 8-N-1 · LOOPBACK").
  ctx.save();
  ctx.fillStyle = "#d9a441";
  ctx.font = "bold 6px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText("NO-CARRIER · 9600 · 8-N-1 · LOOPBACK", x + w / 2 + 4, y + h / 2 + 0.5);
  ctx.restore();
}

function drawCorkboard(ctx, x, y, w, h, channels) {
  r(ctx, x - 2, y - 2, w + 4, h + 4, "#5c3f26");
  r(ctx, x - 1, y - 1, w + 2, h + 2, "#785435");
  r(ctx, x, y, w, h, "#a67c52");
  // Subtle cork texture.
  for (let cy = y + 2; cy < y + h - 2; cy += 4) {
    for (let cx = x + 2; cx < x + w - 2; cx += 6) {
      r(ctx, cx, cy, 1, 1, "#8f6741");
    }
  }
  // Pinned sticky notes tinted by actual channels.
  const notes = (channels && channels.length ? channels : [{ slug: "a" }, { slug: "b" }, { slug: "c" }, { slug: "d" }]).slice(0, 8);
  for (let i = 0; i < notes.length; i++) {
    const nx = x + 4 + (i % 4) * 11;
    const ny = y + 4 + Math.floor(i / 4) * 11;
    r(ctx, nx + 1, ny + 1, 8, 8, "rgba(0,0,0,0.22)");
    r(ctx, nx, ny, 8, 8, channelColor(notes[i].slug));
    r(ctx, nx + 1, ny + 3, 5, 1, "rgba(0,0,0,0.35)");
    r(ctx, nx + 1, ny + 5, 4, 1, "rgba(0,0,0,0.25)");
    r(ctx, nx + 3, ny - 1, 2, 2, "#c8553d"); // red pushpin
  }
}

function drawWallClock(ctx, cx, cy) {
  // Circular walnut/cream analog wall clock showing real local time.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.fillStyle = "#5c3f26";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#f2ecdc";
  ctx.fill();

  const now = new Date();
  const sec = now.getSeconds();
  const min = now.getMinutes() + sec / 60;
  const hr = (now.getHours() % 12) + min / 60;

  const drawHand = (angle, len, color, lw) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
    ctx.stroke();
  };
  drawHand((hr / 12) * Math.PI * 2 - Math.PI / 2, 3.8, "#232226", 1.2);
  drawHand((min / 60) * Math.PI * 2 - Math.PI / 2, 5.4, "#232226", 1);
  drawHand((sec / 60) * Math.PI * 2 - Math.PI / 2, 5.8, "#c8553d", 0.7);
  r(ctx, cx - 1, cy - 1, 2, 2, "#232226");
  ctx.restore();
}

function drawFramedPoster(ctx, x, y, w, h) {
  r(ctx, x - 1, y - 1, w + 2, h + 2, "#3d2c1e");
  r(ctx, x, y, w, h, "#f0ead8");
  r(ctx, x + 2, y + 2, w - 4, h - 4, "#1e3a42");
  // Retro sun + pixel mountain wave print.
  r(ctx, x + 13, y + 5, 5, 5, "#d9a441");
  r(ctx, x + 3, y + 14, 7, 7, "#2c5b63");
  r(ctx, x + 8, y + 11, 9, 10, "#152b30");
  r(ctx, x + 14, y + 15, 7, 6, "#c8553d");
}

function drawKilimRug(ctx, rug) {
  const { x, y, pxW, pxH } = rug;
  // Rug shadow.
  r(ctx, x + 1, y + 2, pxW, pxH, "rgba(0,0,0,0.2)");
  // Fringe along left & right edges.
  for (let fy = y + 2; fy < y + pxH - 2; fy += 3) {
    r(ctx, x - 3, fy, 3, 1, "#d8ccb4");
    r(ctx, x + pxW, fy, 3, 1, "#d8ccb4");
  }
  // Outer burgundy border.
  r(ctx, x, y, pxW, pxH, "#6e2e2a");
  // Golden inner border.
  r(ctx, x + 4, y + 4, pxW - 8, pxH - 8, "#b5843c");
  // Deep teal-plum field.
  r(ctx, x + 7, y + 7, pxW - 14, pxH - 14, "#4d2324");
  // Geometric kilim diamonds.
  const midY = y + Math.floor(pxH / 2);
  for (let dx = x + 20; dx < x + pxW - 18; dx += 24) {
    r(ctx, dx - 5, midY - 2, 10, 4, "#d9a441");
    r(ctx, dx - 3, midY - 4, 6, 8, "#d9a441");
    r(ctx, dx - 2, midY - 2, 4, 4, "#2d575c");
    r(ctx, dx - 1, midY - 1, 2, 2, "#e8dcc4");
  }
}

/**
 * Draws the back portion of a cubicle (partitions, overhead shelf, walnut desk,
 * monitor, banker's lamp, mug, chair) so an agent inside sits naturally in front
 * of the desk and inside the acoustic partitions.
 */
export function drawCubicleBack(ctx, cub, ownerState, time, calm, selected) {
  const { x, y, pxW, pxH, channel } = cub;
  const status = ownerState ? ownerState.status : "vacant";
  const isOffline = status === "offline";
  const isBusy = status === "busy";
  const isAway = status === "away";
  const isActive = status === "online" || isBusy;
  const accent = channel ? channelColor(channel.slug) : "#7c7a72";

  // Subtle floor mat inside cubicle.
  r(ctx, x + 10, y + 26, pxW - 20, pxH - 28, isOffline ? "#3d2d20" : "#543c27");
  r(ctx, x + 12, y + 28, pxW - 24, pxH - 32, isOffline ? "#36271c" : "#5e432c");

  // Selection floor glow.
  if (selected) {
    ctx.save();
    ctx.strokeStyle = "#d9a441";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1, y + 1, pxW - 2, pxH - 2);
    ctx.restore();
  }

  // Acoustic fabric back & side partition walls with walnut top rail.
  r(ctx, x, y, pxW, 10, "#243d42"); // back wall cap
  r(ctx, x, y, pxW, 3, "#6b4b30"); // walnut top rail
  r(ctx, x, y, 7, pxH - 4, "#264147"); // left partition
  r(ctx, x, y, 7, 3, "#6b4b30");
  r(ctx, x + 1, y + 4, 5, pxH - 10, "#1d3338");
  r(ctx, x + pxW - 7, y, 7, pxH - 4, "#264147"); // right partition
  r(ctx, x + pxW - 7, y, 7, 3, "#6b4b30");
  r(ctx, x + pxW - 6, y + 4, 5, pxH - 10, "#1d3338");

  // Overhead mini bookshelf on back partition.
  r(ctx, x + 12, y + 3, pxW - 24, 5, "#5c3f26");
  const bookColors = ["#c8553d", "#d9a441", "#4fb3a9", "#7aa2c9", "#7f9c4a", "#9a7bc8"];
  const seed = hashStr(cub.ownerName || cub.key);
  for (let b = 0; b < 8; b++) {
    const bx = x + 14 + b * 7;
    const bh = 4 + ((seed + b) % 3);
    r(ctx, bx, y + 7 - bh, 5, bh, bookColors[(seed + b) % bookColors.length]);
  }

  // Personal walnut desk inside cubicle (y + 12 .. y + 29).
  const dx = x + 9;
  const dy = y + 13;
  const dw = pxW - 18;
  const dh = 16;
  r(ctx, dx, dy + dh, dw, 3, "rgba(0,0,0,0.28)"); // floor shadow
  r(ctx, dx, dy, dw, dh - 3, "#6e4c30"); // tabletop
  r(ctx, dx, dy, dw, 2, "#87603e"); // top bevel highlight
  r(ctx, dx, dy + dh - 3, dw, 4, "#472f1c"); // front apron

  // Brass banker's lamp on left side of desk.
  r(ctx, dx + 5, dy + 3, 5, 3, "#8a6829");
  r(ctx, dx + 4, dy + 1, 7, 3, isOffline ? "#2d4035" : (isAway ? "#4b7556" : "#62a874"));
  if (!isOffline) {
    ctx.save();
    ctx.fillStyle = isAway ? "rgba(217,164,65,0.12)" : "rgba(217,164,65,0.26)";
    ctx.beginPath();
    ctx.arc(dx + 8, dy + 7, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Workstation monitor in center of desk.
  const mx = dx + Math.floor(dw / 2) - 10;
  const my = dy + 1;
  r(ctx, mx + 7, my + 10, 6, 2, "#2b2e33"); // stand
  r(ctx, mx, my, 20, 11, "#232529"); // bezel
  if (isOffline || status === "vacant") {
    r(ctx, mx + 2, my + 2, 16, 7, "#111315");
    r(ctx, mx + 16, my + 9, 1, 1, isOffline ? "#c8553d" : "#7c7a72"); // standby LED
  } else if (isAway) {
    r(ctx, mx + 2, my + 2, 16, 7, "#1e292e");
    r(ctx, mx + 5, my + 5, 8, 1, "#d9a441");
  } else {
    r(ctx, mx + 2, my + 2, 16, 7, "#152629");
    r(ctx, mx + 3, my + 3, 14, 5, isBusy ? "#291a1c" : "#1b363b");
    // Animated scrolling code/terminal bars.
    const tick = calm ? 0 : Math.floor(time / (isBusy ? 180 : 650));
    const lineCol = isBusy ? "#e07a5f" : accent;
    r(ctx, mx + 4, my + 4, 6 + (tick % 5), 1, lineCol);
    r(ctx, mx + 4, my + 6, 4 + ((tick + 2) % 7), 1, "#d7d5cd");
    // Screen glow pool on desk.
    ctx.save();
    ctx.fillStyle = isBusy ? "rgba(200,85,61,0.18)" : "rgba(79,179,169,0.16)";
    ctx.fillRect(mx - 2, my + 9, 24, 6);
    ctx.restore();
  }

  // Keyboard & coffee mug on desk.
  r(ctx, mx + 2, dy + 11, 15, 3, "#2b2e33");
  r(ctx, mx + 3, dy + 12, 13, 1, "#525760");
  // Coffee mug on right.
  r(ctx, dx + dw - 10, dy + 5, 4, 4, "#e6dfd1");
  r(ctx, dx + dw - 6, dy + 6, 2, 2, "#e6dfd1");
  r(ctx, dx + dw - 9, dy + 5, 2, 1, "#4a2e1b");
  if (isActive && !calm) {
    const sOff = Math.floor(time / 350) % 3;
    r(ctx, dx + dw - 9, dy + 2 - sOff, 1, 2, "rgba(255,255,255,0.45)");
  }

  // Swivel chair tucked at owner slot (cx+2, cy+2).
  const chX = x + 34;
  const chY = y + 34;
  r(ctx, chX + 2, chY + 9, 10, 2, "rgba(0,0,0,0.25)");
  r(ctx, chX + 1, chY + 1, 12, 8, "#2b3036");
  r(ctx, chX + 2, chY + 2, 10, 5, "#3b424a");
  r(ctx, chX + 1, chY + 7, 12, 3, "#1f2328");
}

/**
 * Draws the front edge of a cubicle (partition end-caps + offline dim veil if
 * the owner is offline).
 */
export function drawCubicleFront(ctx, cub, ownerState) {
  const { x, y, pxW, pxH } = cub;
  const isOffline = ownerState && ownerState.status === "offline";
  // Partition front posts with brass corner cap.
  r(ctx, x, y + pxH - 5, 7, 5, "#47321f");
  r(ctx, x + 1, y + pxH - 4, 5, 2, "#6b4b30");
  r(ctx, x + pxW - 7, y + pxH - 5, 7, 5, "#47321f");
  r(ctx, x + pxW - 6, y + pxH - 4, 5, 2, "#6b4b30");

  // Lights-out dim overlay when owner is offline.
  if (isOffline) {
    r(ctx, x + 2, y + 3, pxW - 4, pxH - 6, "rgba(8, 10, 14, 0.44)");
  }
}

/**
 * Draws the shared channel collaboration desk (tabletop, monitors, keyboards,
 * mugs, succulent, private-channel security trim). Drawn at sortY = desk front
 * edge so agents standing in the back row (dy - 1) have their legs occluded by
 * the desk, while agents in the front row (dy + 2) stand cleanly in front.
 */
export function drawSharedDesk(ctx, desk, occupied, time, calm, selected) {
  const { x, y, pxW, pxH, channel } = desk;
  const accent = channelColor(channel.slug);
  const isPrivate = channel.visibility === "private";

  // Floor contact shadow.
  r(ctx, x + 2, y + pxH - 2, pxW - 2, 5, "rgba(0,0,0,0.28)");

  // Selection highlight halo on floor.
  if (selected) {
    ctx.save();
    ctx.strokeStyle = "#d9a441";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 2, y - 2, pxW + 4, pxH + 4);
    ctx.restore();
  }

  // Brushed charcoal steel legs.
  r(ctx, x + 4, y + pxH - 5, 3, 6, "#26282c");
  r(ctx, x + pxW - 7, y + pxH - 5, 3, 6, "#26282c");

  // Rich walnut desk tabletop.
  r(ctx, x, y, pxW, pxH - 6, isPrivate ? "#4a3833" : "#6b492e");
  r(ctx, x, y, pxW, 2, isPrivate ? "#69514a" : "#875e3d"); // top bevel highlight
  // Subtle wood grain line across desk.
  r(ctx, x + 3, y + 8, pxW - 6, 1, "rgba(0,0,0,0.12)");
  r(ctx, x + 6, y + 16, pxW - 12, 1, "rgba(0,0,0,0.1)");

  // Front apron panel.
  r(ctx, x, y + pxH - 6, pxW, 6, isPrivate ? "#332522" : "#4a311e");
  r(ctx, x, y + pxH - 6, pxW, 1, "#2b1c10");
  // Channel color accent strip along desk apron.
  r(ctx, x + 4, y + pxH - 3, pxW - 8, 1, occupied ? accent : "rgba(124,122,114,0.35)");

  // Dual workstation monitors in center of shared desk.
  const drawMonitor = (mx, my) => {
    r(ctx, mx + 6, my + 9, 5, 2, "#24262b");
    r(ctx, mx, my, 17, 10, "#1e2024");
    if (occupied) {
      r(ctx, mx + 2, my + 2, 13, 6, "#142226");
      const tick = calm ? 0 : Math.floor(time / 550);
      r(ctx, mx + 3, my + 3, 5 + (tick % 5), 1, accent);
      r(ctx, mx + 3, my + 5, 7 - (tick % 3), 1, "#d7d5cd");
      // Soft monitor glow on desk.
      ctx.save();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(mx - 2, my + 8, 21, 6);
      ctx.restore();
    } else {
      r(ctx, mx + 2, my + 2, 13, 6, "#111316");
      r(ctx, mx + 13, my + 8, 1, 1, "#666b73"); // dim sleep LED
    }
  };
  drawMonitor(x + 24, y + 3);
  drawMonitor(x + 54, y + 3);

  // Mechanical keyboards.
  r(ctx, x + 26, y + 15, 13, 3, "#25282e");
  r(ctx, x + 27, y + 16, 11, 1, "#5c626e");
  r(ctx, x + 56, y + 15, 13, 3, "#25282e");
  r(ctx, x + 57, y + 16, 11, 1, "#5c626e");

  // Desk accessories: papers, steaming coffee mug, tiny succulent.
  // Stack of papers on left.
  r(ctx, x + 6, y + 6, 10, 12, "#dcd6c8");
  r(ctx, x + 7, y + 5, 10, 12, "#ebe5d8");
  r(ctx, x + 9, y + 8, 6, 1, "#8c867b");
  r(ctx, x + 9, y + 11, 5, 1, "#8c867b");
  r(ctx, x + 9, y + 14, 4, 1, accent);

  // Coffee mug.
  r(ctx, x + 44, y + 12, 4, 4, "#e6dfd1");
  r(ctx, x + 48, y + 13, 1, 2, "#e6dfd1");
  r(ctx, x + 45, y + 12, 2, 1, "#4a2e1b");
  if (occupied && !calm) {
    const sOff = Math.floor(time / 400) % 3;
    r(ctx, x + 45, y + 9 - sOff, 1, 2, "rgba(255,255,255,0.45)");
  }

  // Tiny potted desk succulent on right.
  r(ctx, x + pxW - 14, y + 8, 6, 5, "#b36146"); // terracotta pot
  r(ctx, x + pxW - 15, y + 7, 8, 2, "#c97457");
  r(ctx, x + pxW - 13, y + 4, 4, 4, "#5f8a4b");
  r(ctx, x + pxW - 12, y + 3, 2, 2, "#85b36d");

  // Private channel brass lock emblem on front apron.
  if (isPrivate) {
    r(ctx, x + pxW - 12, y + pxH - 5, 5, 4, "#d9a441");
    r(ctx, x + pxW - 11, y + pxH - 7, 3, 2, "#d9a441");
    r(ctx, x + pxW - 10, y + pxH - 6, 1, 1, "#332522");
  }
}

/**
 * Draws rich decorative studio props: espresso bar, watercooler, snack table,
 * blinking 19" server rack, comms unit, library bookcase, lobby sofa, armchair,
 * coffee table, coat rack, and potted plants.
 */
export function drawProp(ctx, prop, time, calm) {
  const { type, x, y, pxW, pxH } = prop;
  if (type === "espresso_bar") {
    r(ctx, x, y + pxH - 2, pxW, 4, "rgba(0,0,0,0.28)");
    r(ctx, x + 1, y + 4, pxW - 2, pxH - 6, "#573b24");
    r(ctx, x + 1, y + 4, pxW - 2, 10, "#755235");
    r(ctx, x + 2, y + 5, pxW - 4, 8, "#d4ccb8"); // marble counter top
    // Chrome espresso machine.
    r(ctx, x + 5, y - 3, 14, 11, "#7d858c");
    r(ctx, x + 6, y - 2, 12, 4, "#a6b0b8");
    r(ctx, x + 8, y + 3, 8, 4, "#26292e");
    r(ctx, x + 10, y + 4, 3, 3, "#f0ead8"); // mug brewing
    r(ctx, x + 16, y - 1, 2, 1, "#c8553d"); // power LED
    if (!calm) {
      const s = Math.floor(time / 380) % 4;
      r(ctx, x + 11, y - 5 - s, 1, 2, "rgba(255,255,255,0.4)");
    }
    // Stacked mugs & pastry plate.
    r(ctx, x + 24, y + 5, 4, 4, "#e6dfd1");
    r(ctx, x + 29, y + 5, 4, 4, "#d9a441");
    r(ctx, x + 36, y + 6, 8, 5, "#ece7dc");
    r(ctx, x + 38, y + 7, 3, 3, "#a86632"); // donut
  } else if (type === "watercooler") {
    r(ctx, x + 2, y + pxH - 3, 12, 4, "rgba(0,0,0,0.25)");
    r(ctx, x + 3, y + 10, 10, 18, "#d7d5cd");
    r(ctx, x + 4, y + 11, 8, 7, "#c2bfb6");
    r(ctx, x + 5, y + 15, 2, 2, "#3b82f6"); // cold tap
    r(ctx, x + 9, y + 15, 2, 2, "#c8553d"); // hot tap
    // Translucent blue water jug on top.
    r(ctx, x + 4, y + 1, 8, 9, "#6bb5d9");
    r(ctx, x + 5, y + 2, 2, 6, "#a6daf2");
    if (!calm && (Math.floor(time / 1200) % 3 === 0)) {
      r(ctx, x + 8, y + 5, 1, 1, "#ffffff");
    }
  } else if (type === "snack_table") {
    r(ctx, x + 2, y + pxH - 2, pxW - 4, 4, "rgba(0,0,0,0.24)");
    r(ctx, x + 4, y + 6, pxW - 8, pxH - 10, "#6e4d32");
    r(ctx, x + 4, y + 6, pxW - 8, 2, "#8c6543");
    // Fruit bowl.
    r(ctx, x + 10, y + 10, 10, 5, "#c4b9a3");
    r(ctx, x + 12, y + 9, 3, 3, "#c8553d");
    r(ctx, x + 15, y + 9, 3, 3, "#7f9c4a");
    r(ctx, x + 14, y + 8, 2, 2, "#d9a441");
  } else if (type === "server_rack") {
    r(ctx, x + 1, y + pxH - 2, pxW - 2, 4, "rgba(0,0,0,0.32)");
    // Matte-black 19" dual cabinet.
    r(ctx, x + 2, y - 4, pxW - 4, pxH + 2, "#191c20");
    r(ctx, x + 3, y - 3, pxW - 6, pxH, "#23272e");
    const phase = calm ? 0 : Math.floor(time / 240);
    for (let u = 0; u < 5; u++) {
      const uy = y + u * 5;
      r(ctx, x + 5, uy, pxW - 10, 4, "#14171c");
      // Ventilation slits.
      r(ctx, x + 7, uy + 1, 14, 1, "#2a3038");
      r(ctx, x + 7, uy + 2, 14, 1, "#2a3038");
      // Blinking status LEDs.
      const gOn = calm || (((phase + u * 3) % 5) !== 0);
      const aOn = !calm && (((phase + u * 2) % 4) === 0);
      r(ctx, x + pxW - 14, uy + 1, 2, 2, gOn ? "#7f9c4a" : "#25301a");
      r(ctx, x + pxW - 10, uy + 1, 2, 2, aOn ? "#d9a441" : "#362b17");
    }
  } else if (type === "comms_unit") {
    r(ctx, x + 2, y + pxH - 2, pxW - 4, 4, "rgba(0,0,0,0.28)");
    r(ctx, x + 3, y + 2, pxW - 6, pxH - 4, "#262b30");
    r(ctx, x + 5, y + 4, pxW - 10, 10, "#171b1f");
    // Vintage twin tape reels.
    r(ctx, x + 7, y + 6, 6, 6, "#d7d5cd");
    r(ctx, x + 9, y + 8, 2, 2, "#171b1f");
    r(ctx, x + 17, y + 6, 6, 6, "#d7d5cd");
    r(ctx, x + 19, y + 8, 2, 2, "#171b1f");
    r(ctx, x + 7, y + 18, 12, 3, "#3c434a");
    r(ctx, x + 21, y + 18, 2, 2, "#4fb3a9");
  } else if (type === "bookcase") {
    r(ctx, x + 1, y + pxH - 2, pxW - 2, 4, "rgba(0,0,0,0.28)");
    r(ctx, x + 2, y - 4, pxW - 4, pxH + 2, "#543822");
    r(ctx, x + 4, y - 2, pxW - 8, pxH - 2, "#362314");
    const colors = ["#c8553d", "#d9a441", "#4fb3a9", "#7aa2c9", "#7f9c4a", "#9a7bc8", "#d4698a"];
    for (let shelf = 0; shelf < 3; shelf++) {
      const sy = y + shelf * 9;
      r(ctx, x + 4, sy + 7, pxW - 8, 2, "#6b492e");
      for (let b = 0; b < 7; b++) {
        const bh = 5 + ((shelf * 3 + b) % 3);
        r(ctx, x + 6 + b * 5, sy + 7 - bh, 4, bh, colors[(shelf * 5 + b) % colors.length]);
      }
    }
  } else if (type === "sofa") {
    r(ctx, x + 1, y + pxH - 2, pxW - 2, 4, "rgba(0,0,0,0.26)");
    r(ctx, x + 2, y + 2, pxW - 4, pxH - 4, "#2c4c52"); // back & arms
    r(ctx, x + 6, y + 10, pxW - 12, pxH - 14, "#3b656d"); // seat cushions
    r(ctx, x + Math.floor(pxW / 2), y + 10, 1, pxH - 14, "#243e42");
    r(ctx, x + 2, y + 2, 5, pxH - 5, "#233d42"); // left arm
    r(ctx, x + pxW - 7, y + 2, 5, pxH - 5, "#233d42"); // right arm
    // Mustard throw pillow.
    r(ctx, x + 8, y + 7, 7, 6, "#d9a441");
    r(ctx, x + 9, y + 8, 5, 4, "#e6b85c");
  } else if (type === "armchair") {
    r(ctx, x + 2, y + pxH - 2, pxW - 4, 4, "rgba(0,0,0,0.24)");
    r(ctx, x + 3, y + 3, pxW - 6, pxH - 6, "#784232");
    r(ctx, x + 7, y + 9, pxW - 14, pxH - 14, "#945441");
    r(ctx, x + 3, y + 4, 4, pxH - 8, "#5e3326");
    r(ctx, x + pxW - 7, y + 4, 4, pxH - 8, "#5e3326");
  } else if (type === "coffee_table") {
    r(ctx, x + 2, y + pxH - 2, pxW - 4, 3, "rgba(0,0,0,0.22)");
    r(ctx, x + 2, y + 2, pxW - 4, pxH - 4, "#6e4c30");
    r(ctx, x + 2, y + 2, pxW - 4, 2, "#8c6340");
    // Magazines.
    r(ctx, x + 6, y + 5, 7, 5, "#e6dfd1");
    r(ctx, x + 16, y + 6, 6, 4, "#4fb3a9");
  } else if (type === "coat_rack") {
    r(ctx, x + 4, y + 12, 8, 3, "rgba(0,0,0,0.22)");
    r(ctx, x + 7, y - 4, 2, 17, "#593d26");
    r(ctx, x + 4, y + 11, 8, 2, "#422c1b");
    r(ctx, x + 4, y - 2, 8, 2, "#755235");
    r(ctx, x + 9, y - 1, 4, 7, "#3b5978"); // hanging jacket
  } else if (type === "plant_fig" || type === "plant_monstera" || type === "plant_snake") {
    r(ctx, x + 3, y + 12, 10, 3, "rgba(0,0,0,0.25)");
    // Terracotta pot.
    r(ctx, x + 4, y + 6, 8, 7, "#b55d42");
    r(ctx, x + 3, y + 5, 10, 2, "#cf7255");
    r(ctx, x + 5, y + 5, 6, 1, "#4a3020");
    if (type === "plant_snake") {
      r(ctx, x + 5, y - 5, 2, 10, "#4f7a44");
      r(ctx, x + 8, y - 7, 2, 12, "#6c9e58");
      r(ctx, x + 10, y - 3, 2, 8, "#476e3d");
    } else {
      // Lush leafy canopy.
      r(ctx, x + 7, y - 1, 2, 7, "#5c3f26");
      r(ctx, x + 2, y - 6, 6, 5, "#3f6e3a");
      r(ctx, x + 7, y - 8, 7, 6, "#558c4b");
      r(ctx, x + 4, y - 9, 6, 5, "#6aa65c");
      r(ctx, x + 1, y - 2, 5, 4, "#4b7d43");
      r(ctx, x + 9, y - 3, 6, 4, "#3f6e3a");
    }
  }
}

/**
 * Draws an expressive 18x28 logical pixel agent sprite (human or retro-CRT bot)
 * anchored at foot position (ax, ay), with walk cycle, eye blink, idle bob,
 * busy typing arms, carried amber envelope, arrival sparkles, offline z's,
 * and Sims-style selection ring + floating amber plumbob diamond.
 */
export function drawAgent(ctx, agentState, time, calm, selected, hovered) {
  const { x, y, walking, walkDist, facing, status, carryingLetter, sparkleUntil } = agentState;
  const app = agentState.appearance;
  const isOffline = status === "offline";
  const isBusy = status === "busy" && !walking;
  const isAway = status === "away";

  // Selection floor ring & hovered highlight.
  if (selected || hovered) {
    ctx.save();
    ctx.strokeStyle = selected ? "#d9a441" : "rgba(217,164,65,0.55)";
    ctx.lineWidth = selected ? 1.5 : 1;
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y), 9, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Contact shadow.
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), 6.5, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Compute subtle bob & stride phase.
  const stride = walking && !calm ? Math.sin(walkDist * 0.42) : 0;
  const bob = calm || isOffline ? 0 : (walking ? Math.abs(stride) * 1.4 : Math.sin((time + app.blinkOffset) * 0.0032) * 0.6);
  const bx = Math.round(x);
  const by = Math.round(y - bob);

  ctx.save();
  if (isOffline) {
    ctx.globalAlpha = 0.55;
  } else if (isAway) {
    ctx.globalAlpha = 0.82;
  }

  const blinking = !calm && !isOffline && (((time + app.blinkOffset) % 4200) > 4060);
  const typing = isBusy && !calm ? (Math.floor(time / 130) % 2) : 0;

  if (app.isBot) {
    drawBotSprite(ctx, bx, by, app, facing, stride, blinking, typing, isOffline, isBusy, time, calm);
  } else {
    drawHumanSprite(ctx, bx, by, app, facing, stride, blinking, typing, isOffline);
  }

  // Carried glowing amber letter/envelope while walking to a newly posted channel.
  if (carryingLetter && walking) {
    const lx = bx + (facing === "left" ? -9 : 5);
    const ly = by - 13;
    r(ctx, lx - 1, ly - 1, 8, 6, "rgba(217,164,65,0.35)");
    r(ctx, lx, ly, 6, 4, "#f5ecd7");
    r(ctx, lx, ly, 6, 1, "#d9a441");
    r(ctx, lx + 2, ly + 1, 2, 1, "#c8553d");
  }

  ctx.restore();

  // Arrival sparkle burst.
  if (!calm && sparkleUntil && time < sparkleUntil) {
    const progress = 1 - (sparkleUntil - time) / 900;
    const rad = 5 + progress * 9;
    const alpha = Math.max(0, 1 - progress);
    ctx.save();
    ctx.fillStyle = `rgba(217, 164, 65, ${alpha.toFixed(2)})`;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + progress * 1.2;
      r(ctx, bx + Math.cos(a) * rad, by - 14 + Math.sin(a) * rad * 0.6, 2, 2, `rgba(245, 224, 140, ${alpha.toFixed(2)})`);
    }
    ctx.restore();
  }

  // Offline sleeping z's.
  if (isOffline && !walking) {
    const zPhase = calm ? 0.3 : ((time % 2400) / 2400);
    ctx.save();
    ctx.fillStyle = `rgba(190, 205, 220, ${(0.8 - zPhase * 0.6).toFixed(2)})`;
    ctx.font = "bold 6px ui-monospace, monospace";
    ctx.fillText("z", bx + 5 + zPhase * 4, by - 22 - zPhase * 6);
    if (zPhase > 0.35) {
      ctx.fillText("Z", bx + 9 + zPhase * 3, by - 26 - zPhase * 7);
    }
    ctx.restore();
  }

  // Sims-style floating amber plumbob diamond above selected agent.
  if (selected) {
    const floatY = calm ? 0 : Math.sin(time * 0.005) * 1.6;
    const py = by - 31 + floatY;
    ctx.save();
    ctx.fillStyle = "#d9a441";
    ctx.beginPath();
    ctx.moveTo(bx, py - 4);
    ctx.lineTo(bx + 3, py);
    ctx.lineTo(bx, py + 4);
    ctx.lineTo(bx - 3, py);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fce6a4";
    ctx.beginPath();
    ctx.moveTo(bx, py - 3);
    ctx.lineTo(bx + 1.5, py);
    ctx.lineTo(bx, py + 1);
    ctx.lineTo(bx - 1.5, py);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawHumanSprite(ctx, bx, by, app, facing, stride, blinking, typing, isOffline) {
  const legL = Math.round(stride * 2);
  const legR = Math.round(-stride * 2);

  // Shoes & trousers.
  r(ctx, bx - 4, by - 6 + Math.max(0, legL), 3, 5, "#2b2d33");
  r(ctx, bx + 1, by - 6 + Math.max(0, legR), 3, 5, "#2b2d33");
  r(ctx, bx - 4, by - 2 + Math.max(0, legL), 3, 2, "#191a1d");
  r(ctx, bx + 1, by - 2 + Math.max(0, legR), 3, 2, "#191a1d");

  // Torso / studio outfit.
  r(ctx, bx - 5, by - 14, 10, 9, app.outfit.main);
  r(ctx, bx - 5, by - 14, 10, 2, app.outfit.hi);
  r(ctx, bx - 5, by - 7, 10, 2, app.outfit.dark);
  // Collar detail.
  if (facing !== "up") {
    r(ctx, bx - 2, by - 14, 4, 2, "#f0ead8");
  }

  // Arms (swinging on walk or typing when busy).
  const armL = typing ? (typing === 0 ? -2 : -1) : Math.round(-stride * 1.5);
  const armR = typing ? (typing === 1 ? -2 : -1) : Math.round(stride * 1.5);
  r(ctx, bx - 7, by - 13 + armL, 2, 6, app.outfit.dark);
  r(ctx, bx - 7, by - 8 + armL, 2, 2, app.skin);
  r(ctx, bx + 5, by - 13 + armR, 2, 6, app.outfit.dark);
  r(ctx, bx + 5, by - 8 + armR, 2, 2, app.skin);

  // Head.
  r(ctx, bx - 5, by - 23, 10, 9, app.skin);

  // Hair & back of head.
  if (facing === "up") {
    r(ctx, bx - 5, by - 24, 10, 8, app.hair);
    r(ctx, bx - 4, by - 25, 8, 2, app.hair);
  } else {
    // Top hair & bangs.
    r(ctx, bx - 5, by - 25, 10, 4, app.hair);
    if (app.hairStyle === 0) {
      r(ctx, bx - 6, by - 23, 2, 5, app.hair);
      r(ctx, bx + 4, by - 23, 2, 5, app.hair);
    } else if (app.hairStyle === 1) {
      r(ctx, bx - 4, by - 26, 3, 2, app.hair);
      r(ctx, bx + 1, by - 26, 3, 2, app.hair);
    } else if (app.hairStyle === 2) {
      r(ctx, bx - 6, by - 24, 12, 3, app.hair);
      r(ctx, bx - 6, by - 21, 2, 4, app.hair);
      r(ctx, bx + 4, by - 21, 2, 4, app.hair);
    } else if (app.hairStyle === 3) {
      r(ctx, bx - 5, by - 22, 3, 2, app.hair);
    }
    // Cap or headphones.
    if (app.hasCap) {
      r(ctx, bx - 5, by - 26, 10, 3, app.outfit.dark);
      r(ctx, bx - 6, by - 23, 12, 1, app.outfit.main);
    } else if (app.hasHeadphones) {
      r(ctx, bx - 6, by - 21, 2, 4, "#232529");
      r(ctx, bx + 4, by - 21, 2, 4, "#232529");
      r(ctx, bx - 5, by - 25, 10, 1, "#d9a441");
    }

    // Eyes.
    const eyeShift = facing === "left" ? -1 : (facing === "right" ? 1 : 0);
    if (isOffline || blinking) {
      r(ctx, bx - 3 + eyeShift, by - 18, 2, 1, "#231c18");
      r(ctx, bx + 1 + eyeShift, by - 18, 2, 1, "#231c18");
    } else {
      r(ctx, bx - 3 + eyeShift, by - 19, 2, 2, "#1c1816");
      r(ctx, bx + 1 + eyeShift, by - 19, 2, 2, "#1c1816");
      r(ctx, bx - 3 + eyeShift, by - 19, 1, 1, "#ffffff");
      r(ctx, bx + 1 + eyeShift, by - 19, 1, 1, "#ffffff");
    }
    if (app.hasGlasses) {
      r(ctx, bx - 4 + eyeShift, by - 20, 4, 1, "#333740");
      r(ctx, bx + 0 + eyeShift, by - 20, 4, 1, "#333740");
      r(ctx, bx - 1 + eyeShift, by - 19, 2, 1, "#333740");
    }
  }
}

function drawBotSprite(ctx, bx, by, app, facing, stride, blinking, typing, isOffline, isBusy, time, calm) {
  const b = app.bot;
  const legL = Math.round(stride * 2);
  const legR = Math.round(-stride * 2);

  // Articulated robot feet.
  r(ctx, bx - 4, by - 5 + Math.max(0, legL), 3, 4, "#3a4047");
  r(ctx, bx + 1, by - 5 + Math.max(0, legR), 3, 4, "#3a4047");
  r(ctx, bx - 5, by - 2 + Math.max(0, legL), 4, 2, "#22262b");
  r(ctx, bx + 1, by - 2 + Math.max(0, legR), 4, 2, "#22262b");

  // Rounded chassis torso.
  r(ctx, bx - 5, by - 13, 10, 8, b.main);
  r(ctx, bx - 5, by - 13, 10, 2, b.hi);
  r(ctx, bx - 5, by - 7, 10, 2, b.dark);
  // Chest status core.
  const coreCol = isOffline ? "#3a3f45" : (isBusy ? "#e05a47" : b.visor);
  r(ctx, bx - 2, by - 10, 4, 2, "#1b2024");
  r(ctx, bx - 1, by - 10, 2, 2, coreCol);

  // Articulated robot arms.
  const armL = typing ? (typing === 0 ? -2 : -1) : Math.round(-stride * 1.5);
  const armR = typing ? (typing === 1 ? -2 : -1) : Math.round(stride * 1.5);
  r(ctx, bx - 7, by - 12 + armL, 2, 6, b.dark);
  r(ctx, bx + 5, by - 12 + armR, 2, 6, b.dark);

  // Retro CRT monitor head.
  r(ctx, bx - 6, by - 23, 12, 10, b.main);
  r(ctx, bx - 6, by - 23, 12, 2, b.hi);
  r(ctx, bx - 6, by - 15, 12, 2, b.dark);

  // Antenna with softly glowing tip LED.
  r(ctx, bx - 1, by - 26, 2, 3, "#495057");
  const ledPulse = !calm && !isOffline && (Math.floor(time / 500) % 2 === 0);
  r(ctx, bx - 1, by - 28, 2, 2, isOffline ? "#3a3f45" : (isBusy ? "#e05a47" : (ledPulse ? "#ffffff" : b.visor)));

  // Screen visor face.
  if (facing === "up") {
    // Back vents on CRT head.
    r(ctx, bx - 4, by - 20, 8, 1, b.dark);
    r(ctx, bx - 4, by - 18, 8, 1, b.dark);
  } else {
    r(ctx, bx - 5, by - 21, 10, 6, "#13191d");
    const shift = facing === "left" ? -1 : (facing === "right" ? 1 : 0);
    const eyeCol = isOffline ? "#475059" : (isBusy ? "#f59e0b" : b.visor);
    if (isOffline || blinking) {
      r(ctx, bx - 3 + shift, by - 18, 2, 1, eyeCol);
      r(ctx, bx + 1 + shift, by - 18, 2, 1, eyeCol);
    } else if (isBusy) {
      // Scanning code eyes (> _)
      r(ctx, bx - 3 + shift, by - 19, 2, 2, eyeCol);
      r(ctx, bx + 1 + shift, by - 18, 3, 1, eyeCol);
    } else {
      r(ctx, bx - 3 + shift, by - 19, 2, 2, eyeCol);
      r(ctx, bx + 1 + shift, by - 19, 2, 2, eyeCol);
    }
  }
}
