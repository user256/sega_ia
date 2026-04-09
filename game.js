/**
 * Kessel Run — fly in any direction, dodge mines and debris, dock at the station checkpoint.
 * Ship skins use the same SVG assets as the classic build, drawn rotated for side view.
 */
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

let serenityShipImg = null;
let fireflyShipImg = null;
let starfighterShipImg = null;
let issStationImg = null;

const scoreEl = document.getElementById("score");
const levelEl = document.getElementById("level");
const hullEl = document.getElementById("hull");
const shieldHudEl = document.getElementById("shieldHud");
const statusEl = document.getElementById("status");
const restartBtn = document.getElementById("restart");
const installBtn = document.getElementById("installBtn");
const largeModeBtn = document.getElementById("largeModeBtn");
const settingsBtn = document.getElementById("settingsBtn");
const settingsPanelEl = document.getElementById("settingsPanel");
const settingsBackdropEl = document.getElementById("settingsBackdrop");
const settingsCloseBtn = document.getElementById("settingsCloseBtn");
const wikiBtn = document.getElementById("wikiBtn");
const wikiPanelEl = document.getElementById("wikiPanel");
const wikiBackdropEl = document.getElementById("wikiBackdrop");
const wikiCloseBtn = document.getElementById("wikiCloseBtn");
const shipSkinSelectEl = document.getElementById("shipSkinSelect");
const startLevelInputEl = document.getElementById("startLevelInput");
const startAtBtn = document.getElementById("startAtBtn");
const mobileLeftBtn = document.getElementById("mobileLeftBtn");
const mobileDpadUpBtn = document.getElementById("mobileDpadUpBtn");
const mobileRightBtn = document.getElementById("mobileRightBtn");
const mobileReverseBtn = document.getElementById("mobileReverseBtn");
const mobileThrottleBtn = document.getElementById("mobileThrottleBtn");
const mobileFireBtn = document.getElementById("mobileFireBtn");
const mobilePauseBtn = document.getElementById("mobilePauseBtn");
const mobileControlsEl = document.getElementById("mobileControls");
const appEl = document.querySelector(".app");

const WORLD = { width: canvas.width, height: canvas.height };
const DEFAULT_CANVAS_WIDTH = 960;
const DEFAULT_CANVAS_HEIGHT = 640;

const BASE_HULL = 100;
const MAX_HULL = 200;
const MAX_SHIELD = 200;
/** Score-based shield repair tops out here; mystery shield can still raise toward `MAX_SHIELD` (Shipwreck parity). */
const SHIELD_REGEN_CAP = 100;
const SHIELD_POWERUP_MIN_AFTER = 100;
/** Shield % restored per 1 score point while regen is unlocked and shield &lt; `SHIELD_REGEN_CAP`. */
const SHIELD_REGEN_PER_SCORE = 0.012;
/** Score when a mystery would upgrade something you already maxed (no standalone “bonus orb”). */
const MYSTERY_MAXED_BONUS = 220;
const MYSTERY_HULL_MAXED_BONUS = 333;
const ACCEL = 3000;
const DRAG_K = 6.8;
const MAX_SPEED = 420;
const INVULN_HIT = 1.25;
const MINE_DAMAGE = 26;
/** Softer than solid rock — nebula wisps (purple clouds). */
const CLOUD_DAMAGE = 14;
/** Brown gas ceiling/floor — a bit harsher than purple nebula. */
const BROWN_GAS_DAMAGE = 17;
/** Minimum gap between purple clouds, brown walls, and mystery orbs (world px). */
const HAZARD_GAP_PAD = 34;
/** Original mine base ~56 + level×9; bumped for a snappier open. */
const MINE_SPEED_BASE = 88;
const MINE_SPEED_PER_LEVEL = 9;
/** Map scrolls left under you (px/s); ship is not pushed by this. */
const AUTO_SCROLL_SPEED = 64;

/** Orbital station checkpoint (Shipwreck tuning, scaled by viewport). */
function stationScaleRef() {
  return Math.min(WORLD.width, WORLD.height) / 640;
}
function stationBodyRadius() {
  return 44 * stationScaleRef();
}
function stationDockRange() {
  return 96 * stationScaleRef();
}
function stationDrawWidth() {
  return 112 * stationScaleRef();
}
/** Keep ship inside the visible band (no damage from these edges — soft stop only). */
const VIEWPORT_EDGE_PAD = 14;

/** Rotate raster SVGs +90° so “up” in the asset becomes nose-right. Classic polygon is drawn nose-right already. */
const RASTER_SHIP_ROTATION = Math.PI / 2;

const SHIP_SKIN_OPTIONS = [
  { id: "default", label: "Classic", rasterScale: 1 },
  { id: "serenity", label: "Serenity", rasterScale: 1 },
  { id: "firefly", label: "Firefly", rasterScale: 0.88 },
  { id: "starfighter", label: "Starfighter", rasterScale: 1 },
];

const COIN_TABLE = [
  { value: 10, color: "#a76b2c" },
  { value: 25, color: "#b7b7b7" },
  { value: 50, color: "#d6d6d6" },
  { value: 100, color: "#ece27a" },
];

const KEY = Object.create(null);

const game = {
  settings: {
    largeMode: defaultLargeModeForDesktop(),
    startLevel: 1,
    shipSkin: "serenity",
  },
  player: null,
  clouds: [],
  /** Brown gas ceiling & floor bands (full-width segments, shmup-style corridor). */
  gasWalls: [],
  mines: [],
  /** Brief shockwave bursts when mines detonate (player or mine–mine). */
  mineExplosions: [],
  coins: [],
  /** Purple mystery orbs (same look as Shipwreck). */
  mysteries: [],
  overlays: [],
  cameraX: 0,
  /** Advances with map scroll; culled content lives “behind” this X. */
  worldScrollAnchor: 0,
  levelWidth: 8000,
  goalX: 0,
  /** Sector checkpoint: ISS center (y fixed; x == goalX). */
  stationY: 320,
  spawnX: 120,
  spawnY: 320,
  score: 0,
  hull: BASE_HULL,
  shield: 0,
  /** After first shield mystery: score slowly refills shield up to `SHIELD_REGEN_CAP`. */
  shieldScoreRegenUnlocked: false,
  prevScoreForShieldRegen: 0,
  level: 1,
  gameOver: false,
  won: false,
  invuln: 0,
  immunityTimer: 0,
  hasBlaster: true,
  blasterTier: 1,
  blasterCooldown: 0,
  bullets: [],
  mysterySpawnTimer: 0,
  /** Timer-driven mystery spawns this sector (capped). */
  mysteriesSpawnedFromTimer: 0,
  paused: false,
  started: false,
  lastTs: 0,
};

function defaultLargeModeForDesktop() {
  const touch = navigator.maxTouchPoints > 0;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const narrow = window.innerWidth <= 900;
  return !((coarse || narrow) && touch);
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function mulberry32(seed) {
  return function mul() {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randf(a, b) {
  return a + Math.random() * (b - a);
}

function rectsOverlapPad(ax, ay, aw, ah, bx, by, bw, bh, pad) {
  return (
    ax + aw + pad > bx - pad &&
    ax - pad < bx + bw + pad &&
    ay + ah + pad > by - pad &&
    ay - pad < by + bh + pad
  );
}

function cloudOverlapsGasWall(cx, cy, cw, ch, walls) {
  for (const w of walls) {
    if (rectsOverlapPad(cx, cy, cw, ch, w.x, w.y, w.w, w.h, HAZARD_GAP_PAD)) return true;
  }
  return false;
}

function cloudOverlapsCloud(cx, cy, cw, ch, clouds) {
  for (const c of clouds) {
    if (rectsOverlapPad(cx, cy, cw, ch, c.x, c.y, c.w, c.h, HAZARD_GAP_PAD)) return true;
  }
  return false;
}

function mysteryClearOfHazards(mx, my, mr, clouds, walls) {
  const d = mr * 2;
  for (const w of walls) {
    if (rectsOverlapPad(mx - mr, my - mr, d, d, w.x, w.y, w.w, w.h, HAZARD_GAP_PAD)) return false;
  }
  for (const c of clouds) {
    if (rectsOverlapPad(mx - mr, my - mr, d, d, c.x, c.y, c.w, c.h, HAZARD_GAP_PAD)) return false;
  }
  return true;
}

function applyPlayfieldLayout() {
  WORLD.width = canvas.width;
  WORLD.height = canvas.height;
}

function getStartLevel() {
  if (!startLevelInputEl) return game.settings.startLevel;
  const n = Number.parseInt(startLevelInputEl.value, 10);
  return clamp(Number.isNaN(n) ? 1 : n, 1, 99);
}

function normalizeShipSkin() {
  if (!SHIP_SKIN_OPTIONS.some((o) => o.id === game.settings.shipSkin)) {
    game.settings.shipSkin = "serenity";
  }
}

function initShipSkinSelect() {
  if (!shipSkinSelectEl) return;
  shipSkinSelectEl.replaceChildren();
  for (const opt of SHIP_SKIN_OPTIONS) {
    const el = document.createElement("option");
    el.value = opt.id;
    el.textContent = opt.label;
    shipSkinSelectEl.appendChild(el);
  }
  normalizeShipSkin();
  shipSkinSelectEl.value = game.settings.shipSkin;
}

function preloadShipImages() {
  if (!serenityShipImg) {
    serenityShipImg = new Image();
    serenityShipImg.src = "./assets/serenity.svg";
  }
  if (!fireflyShipImg) {
    fireflyShipImg = new Image();
    fireflyShipImg.src = "./assets/firefly.svg";
  }
  if (!starfighterShipImg) {
    starfighterShipImg = new Image();
    starfighterShipImg.src = "./assets/starfighter.svg";
  }
  ensureIssStationImg();
}

function ensureIssStationImg() {
  if (!issStationImg) {
    issStationImg = new Image();
    issStationImg.src = "./assets/iss-station.svg";
  }
}

function playerInCheckpointRange() {
  const p = game.player;
  if (!p) return false;
  return Math.hypot(p.x - game.goalX, p.y - game.stationY) < stationDockRange();
}

function getShipSkinOption() {
  return (
    SHIP_SKIN_OPTIONS.find((o) => o.id === game.settings.shipSkin) ??
    SHIP_SKIN_OPTIONS.find((o) => o.id === "serenity") ??
    SHIP_SKIN_OPTIONS[0]
  );
}

function getPlayerShipImage() {
  const skin = game.settings.shipSkin;
  if (skin === "serenity" && serenityShipImg?.complete && serenityShipImg.naturalWidth) return serenityShipImg;
  if (skin === "firefly" && fireflyShipImg?.complete && fireflyShipImg.naturalWidth) return fireflyShipImg;
  if (skin === "starfighter" && starfighterShipImg?.complete && starfighterShipImg.naturalWidth)
    return starfighterShipImg;
  return null;
}

function buildLevel(sector) {
  const H = WORLD.height;
  const rng = mulberry32(sector * 100003 + 7);
  const W = 2 * (5200 + sector * 750 + Math.floor(rng() * 500));
  game.levelWidth = W;
  game.goalX = W - 95;
  game.stationY = H * 0.5;
  game.spawnX = 115;
  game.spawnY = H * 0.5;
  game.worldScrollAnchor = 0;

  const gasWalls = [];
  let gx = 0;
  const minFlyGap = H * 0.44;
  while (gx < W - 40) {
    const segW = 88 + rng() * 125;
    let topH = 26 + rng() * (H * 0.2);
    let botH = 28 + rng() * (H * 0.2);
    if (topH + botH > H - minFlyGap) {
      const s = (H - minFlyGap) / (topH + botH);
      topH *= s;
      botH *= s;
    }
    const jagPad = 14;
    topH += jagPad;
    botH += jagPad;
    if (topH + botH > H - minFlyGap) {
      const s = (H - minFlyGap) / (topH + botH);
      topH *= s;
      botH *= s;
    }
    const sTop = Math.floor(rng() * 1e9);
    const sBot = Math.floor(rng() * 1e9);
    gasWalls.push({
      x: gx,
      y: 0,
      w: segW,
      h: topH,
      seed: sTop,
      drift: rng() * Math.PI * 2,
      band: "top",
    });
    gasWalls.push({
      x: gx,
      y: H - botH,
      w: segW,
      h: botH,
      seed: sBot,
      drift: rng() * Math.PI * 2,
      band: "bottom",
    });
    gx += segW;
  }

  const clouds = [];
  const mines = [];
  const coins = [];
  const mysteries = [];
  let x = 320;
  while (x < W - 450) {
    const span = 120 + rng() * 150;

    if (rng() < 0.4) {
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const cw = 70 + rng() * 130;
        const ch = 48 + rng() * 95;
        const cx = clamp(x + rng() * (span + 200), 30, W - cw - 30);
        const cy = 36 + rng() * (H - ch - 48);
        if (
          !cloudOverlapsGasWall(cx, cy, cw, ch, gasWalls) &&
          !cloudOverlapsCloud(cx, cy, cw, ch, clouds)
        ) {
          clouds.push({
            x: cx,
            y: cy,
            w: cw,
            h: ch,
            seed: Math.floor(rng() * 1e9),
            drift: rng() * Math.PI * 2,
          });
          break;
        }
      }
    }
    if (rng() < (0.52 + Math.min(0.12, sector * 0.006)) * 0.5) {
      const speed = MINE_SPEED_BASE + sector * MINE_SPEED_PER_LEVEL + randf(-6, 9);
      mines.push({
        x: x + rng() * 200,
        y: 48 + rng() * (H - 96),
        radius: 10,
        vx: 0,
        vy: 0,
        speed,
      });
    }
    if (rng() < 0.38) {
      const pick = COIN_TABLE[Math.min(COIN_TABLE.length - 1, Math.floor(rng() * rng() * 5))];
      coins.push({
        x: x + rng() * 200,
        y: 50 + rng() * (H - 100),
        r: 7 + rng() * 2,
        value: pick.value,
        color: pick.color,
        taken: false,
      });
    }
    if (rng() < 0.11) {
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const mr = 12;
        const mx = x + 70 + rng() * (span + 120);
        const my = 55 + rng() * (H - 110);
        if (mysteryClearOfHazards(mx, my, mr, clouds, gasWalls)) {
          mysteries.push({
            x: mx,
            y: my,
            radius: mr,
            life: 9.5,
            maxLife: 9.5,
            color: "#8b5cff",
            kind: "mystery",
          });
          break;
        }
      }
    }
    x += span;
  }

  game.gasWalls = gasWalls;
  game.clouds = clouds;
  game.mines = mines;
  game.mineExplosions = [];
  game.coins = coins;
  game.mysteries = mysteries;
  game.mysteriesSpawnedFromTimer = 0;
  game.mysterySpawnTimer = randf(9, 15);
  game.bullets = [];
}

function getMysteryTimerSpawnCap() {
  return 4 + Math.floor(game.level / 3);
}

function spawnMysteryAhead() {
  const p = game.player;
  if (!p) return;
  const r = 12;
  const margin = 50;
  const minX = Math.max(margin, game.worldScrollAnchor + 120);
  let x = clamp(p.x + randf(180, 420), minX, game.levelWidth - margin);
  let y = randf(margin, WORLD.height - margin);
  for (let k = 0; k < 16; k += 1) {
    if (mysteryClearOfHazards(x, y, r, game.clouds, game.gasWalls)) break;
    x = clamp(p.x + randf(120, 500), minX, game.levelWidth - margin);
    y = randf(margin, WORLD.height - margin);
  }
  game.mysteries.push({
    x,
    y,
    radius: r,
    life: 9.5,
    maxLife: 9.5,
    color: "#8b5cff",
    kind: "mystery",
  });
}

/** Blaster upgrade, hull, immunity, or shield — no standalone credit prize. */
function rollMysteryPowerupKind() {
  const r = Math.random();
  if (r < 0.36) return 0;
  if (r < 0.6) return 1;
  if (r < 0.8) return 2;
  return 3;
}

function absorbDamage(amount) {
  if (game.shield <= 0) {
    game.hull -= amount;
    return;
  }
  const fromShield = Math.min(game.shield, amount);
  game.shield -= fromShield;
  game.hull -= amount - fromShield;
}

/** Shipwreck-style: score ticks add shield only up to `SHIELD_REGEN_CAP` after first shield orb. */
function applyShieldRegenFromScoreDelta(dScore) {
  if (dScore <= 0 || !game.shieldScoreRegenUnlocked || game.shield >= SHIELD_REGEN_CAP) return;
  const add = dScore * SHIELD_REGEN_PER_SCORE;
  game.shield = Math.min(SHIELD_REGEN_CAP, game.shield + add);
}

/** Shift the whole sector left; advance scroll anchor; sync camera to horizon; cull content that left the frontier. */
function applyMapScrollAndCull(dt) {
  const dx = AUTO_SCROLL_SPEED * dt;
  game.goalX -= dx;
  game.worldScrollAnchor += dx;

  for (const cl of game.clouds) cl.x -= dx;
  for (const gw of game.gasWalls) gw.x -= dx;
  for (const m of game.mines) m.x -= dx;
  for (const c of game.coins) {
    if (!c.taken) c.x -= dx;
  }
  for (const t of game.mysteries) t.x -= dx;
  for (const ex of game.mineExplosions) ex.x -= dx;
  for (const b of game.bullets) b.x -= dx;

  const ax = game.worldScrollAnchor;
  const cullPad = 160;
  game.clouds = game.clouds.filter((cl) => cl.x + cl.w > ax - cullPad);
  game.gasWalls = game.gasWalls.filter((gw) => gw.x + gw.w > ax - cullPad);
  game.mines = game.mines.filter((m) => m.x + m.radius > ax - cullPad);
  game.coins = game.coins.filter((c) => c.taken || c.x + c.r > ax - cullPad);
  game.mysteries = game.mysteries.filter((t) => t.x + t.radius > ax - cullPad);
  game.mineExplosions = game.mineExplosions.filter((ex) => ex.x + ex.baseR * 4 > ax - cullPad);
  game.bullets = game.bullets.filter((b) => b.x + b.radius > ax - cullPad);

  const maxCam = Math.max(0, game.levelWidth - WORLD.width);
  game.cameraX = clamp(game.worldScrollAnchor, 0, maxCam);
}

/** Shipwreck-style default hull: browns/tan, already in side view (nose +X). */
function drawDefaultClassicShip(ctx, r, flash, bank) {
  ctx.rotate(bank);
  ctx.globalAlpha = flash ? 0.45 : 1;
  ctx.fillStyle = "#6b5038";
  ctx.strokeStyle = "#2a1d14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(r * 1.85, 0);
  ctx.lineTo(-r * 1.12, -r * 0.88);
  ctx.lineTo(-r * 0.72, 0);
  ctx.lineTo(-r * 1.12, r * 0.88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#c4b59a";
  ctx.fillRect(-r * 0.52, -r * 0.34, r * 0.95, r * 0.68);
  ctx.fillStyle = "#4d3928";
  ctx.fillRect(r * 0.06, -r * 0.22, r * 0.64, r * 0.44);
  ctx.strokeStyle = "#3d2e24";
  ctx.lineWidth = 1;
  ctx.strokeRect(r * 0.06, -r * 0.22, r * 0.64, r * 0.44);
}

function applyMysteryPowerup() {
  const roll = rollMysteryPowerupKind();
  if (roll === 0) {
    if (!game.hasBlaster) {
      game.hasBlaster = true;
      game.blasterTier = 1;
      game.blasterCooldown = 0;
      statusEl.textContent = "Mystery prize: blaster online (F / Enter / Insert)!";
      addOverlay("POWERUP: Blaster Online", "#ffc38d");
    } else if (game.blasterTier === 1) {
      game.blasterTier = 2;
      game.blasterCooldown = 0;
      statusEl.textContent = "Mystery prize: blaster triple spread!";
      addOverlay("POWERUP: Blaster Spread", "#ffc38d");
    } else if (game.blasterTier === 2) {
      game.blasterTier = 3;
      game.blasterCooldown = 0;
      statusEl.textContent = "Mystery prize: rear blaster batteries!";
      addOverlay("POWERUP: Blaster Aft", "#ffc38d");
    } else {
      game.score += MYSTERY_MAXED_BONUS;
      statusEl.textContent = `Mystery prize: blaster already max — +${MYSTERY_MAXED_BONUS} credits.`;
      addOverlay(`POWERUP: Bonus +${MYSTERY_MAXED_BONUS}`, "#f2e2a0");
    }
  } else if (roll === 1) {
    const repairPowers = [25, 50, 100];
    const heal = repairPowers[Math.floor(randf(0, repairPowers.length))];
    if (game.hull >= MAX_HULL) {
      game.score += MYSTERY_HULL_MAXED_BONUS;
      statusEl.textContent = `Mystery prize: hull already full — +${MYSTERY_HULL_MAXED_BONUS} credits.`;
      addOverlay(`POWERUP: Bonus +${MYSTERY_HULL_MAXED_BONUS}`, "#f2e2a0");
    } else {
      game.hull = Math.min(MAX_HULL, game.hull + heal);
      statusEl.textContent = `Mystery prize: hull repair +${heal}%`;
      addOverlay(`POWERUP: Hull +${heal}%`, "#a9ffbc");
    }
  } else if (roll === 2) {
    if (game.immunityTimer >= 5.2) {
      game.score += MYSTERY_MAXED_BONUS;
      statusEl.textContent = `Mystery prize: immunity already up — +${MYSTERY_MAXED_BONUS} credits.`;
      addOverlay(`POWERUP: Bonus +${MYSTERY_MAXED_BONUS}`, "#f2e2a0");
    } else {
      game.immunityTimer = Math.max(game.immunityTimer, 5.5);
      game.invuln = Math.max(game.invuln, 1.2);
      statusEl.textContent = "Mystery prize: temporary immunity!";
      addOverlay("POWERUP: Temporary Immunity", "#bfc8ff");
    }
  } else if (roll === 3) {
    if (game.shield >= MAX_SHIELD) {
      game.score += MYSTERY_MAXED_BONUS;
      statusEl.textContent = `Mystery prize: shield already max — +${MYSTERY_MAXED_BONUS} credits.`;
      addOverlay(`POWERUP: Bonus +${MYSTERY_MAXED_BONUS}`, "#f2e2a0");
    } else {
      game.shieldScoreRegenUnlocked = true;
      const boosted = game.shield + 75;
      game.shield = Math.min(MAX_SHIELD, Math.max(SHIELD_POWERUP_MIN_AFTER, boosted));
      statusEl.textContent = "Mystery prize: shield strengthened!";
      addOverlay(`POWERUP: Shield ${Math.round(game.shield)}%`, "#90d5ff");
    }
  }
}

function updatePlayer(dt) {
  const p = game.player;
  game.immunityTimer = Math.max(0, game.immunityTimer - dt);
  game.blasterCooldown = Math.max(0, game.blasterCooldown - dt);

  const ix = (KEY.KeyD || KEY.ArrowRight ? 1 : 0) - (KEY.KeyA || KEY.ArrowLeft ? 1 : 0);
  const iy = (KEY.KeyS || KEY.ArrowDown ? 1 : 0) - (KEY.KeyW || KEY.ArrowUp ? 1 : 0);
  const len = Math.hypot(ix, iy);
  const accel = ACCEL;
  const maxSp = MAX_SPEED;
  if (len > 0) {
    p.vx += (ix / len) * accel * dt;
    p.vy += (iy / len) * accel * dt;
  }
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > maxSp) {
    const s = maxSp / sp;
    p.vx *= s;
    p.vy *= s;
  }
  p.vx *= Math.exp(-DRAG_K * dt);
  p.vy *= Math.exp(-DRAG_K * dt);

  p.x += p.vx * dt;
  p.y += p.vy * dt;

  const m = 24;
  p.y = clamp(p.y, m, WORLD.height - m);

  game.invuln = Math.max(0, game.invuln - dt);

  const canHit = game.invuln <= 0 && game.immunityTimer <= 0;

  if (canHit) {
    for (let mi = game.mines.length - 1; mi >= 0; mi -= 1) {
      const h = game.mines[mi];
      const rr = p.r + h.radius;
      if (Math.hypot(p.x - h.x, p.y - h.y) < rr) {
        spawnMineExplosion(h.x, h.y, h.radius);
        game.mines.splice(mi, 1);
        absorbDamage(MINE_DAMAGE);
        game.invuln = INVULN_HIT;
        addOverlay("Mine hit!", "#ff7a7a");
        p.vx *= -0.4;
        p.vy *= -0.4;
        if (game.hull <= 0) game.gameOver = true;
        break;
      }
    }
    for (const cl of game.clouds) {
      const insetX = cl.w * 0.22;
      const insetY = cl.h * 0.22;
      const cx = cl.x + insetX;
      const cy = cl.y + insetY;
      const cw = cl.w - insetX * 2;
      const ch = cl.h - insetY * 2;
      if (p.x + p.r > cx && p.x - p.r < cx + cw && p.y + p.r > cy && p.y - p.r < cy + ch) {
        absorbDamage(CLOUD_DAMAGE);
        game.invuln = INVULN_HIT * 0.65;
        addOverlay("Nebula burn!", "#d4b8ff");
        const mx = cx + cw * 0.5;
        const my = cy + ch * 0.5;
        const nx = p.x - mx;
        const ny = p.y - my;
        const nlen = Math.hypot(nx, ny) || 1;
        p.x = mx + (nx / nlen) * (p.r + Math.min(cw, ch) * 0.35 + 6);
        p.y = my + (ny / nlen) * (p.r + Math.min(cw, ch) * 0.35 + 6);
        p.vx *= -0.25;
        p.vy *= -0.25;
        if (game.hull <= 0) game.gameOver = true;
        break;
      }
    }
    for (const gw of game.gasWalls) {
      const insetX = gw.w * 0.18;
      const insetY = gw.h * 0.18;
      const cx = gw.x + insetX;
      const cy = gw.y + insetY;
      const cw = gw.w - insetX * 2;
      const ch = gw.h - insetY * 2;
      if (p.x + p.r > cx && p.x - p.r < cx + cw && p.y + p.r > cy && p.y - p.r < cy + ch) {
        absorbDamage(BROWN_GAS_DAMAGE);
        game.invuln = INVULN_HIT * 0.7;
        addOverlay("Brown gas!", "#d4a574");
        const mx = cx + cw * 0.5;
        const my = cy + ch * 0.5;
        const nx = p.x - mx;
        const ny = p.y - my;
        const nlen = Math.hypot(nx, ny) || 1;
        p.x = mx + (nx / nlen) * (p.r + Math.min(cw, ch) * 0.35 + 6);
        p.y = my + (ny / nlen) * (p.r + Math.min(cw, ch) * 0.35 + 6);
        p.vx *= -0.28;
        p.vy *= -0.28;
        if (game.hull <= 0) game.gameOver = true;
        break;
      }
    }
  }

  for (const c of game.coins) {
    if (c.taken) continue;
    if (Math.hypot(p.x - c.x, p.y - c.y) < c.r + p.r * 0.9) {
      c.taken = true;
      game.score += c.value;
    }
  }

  game.mysteries = game.mysteries.filter((t) => {
    const rr = p.r + t.radius;
    if (Math.hypot(p.x - t.x, p.y - t.y) < rr) {
      applyMysteryPowerup();
      return false;
    }
    return true;
  });

  if (!game.won && playerInCheckpointRange()) {
    game.won = true;
    game.paused = true;
    const bonus = 220 + game.level * 90;
    game.score += bonus;
    addOverlay(`Station checkpoint! +${bonus}`, "#9dff9d");
    statusEl.textContent = "Sector clear — Space or tap for next sector.";
  }

  /** Viewport slides only with scroll — ship stays inside it; edges do not deal damage. */
  const cam = game.cameraX;
  const leftX = cam + p.r + VIEWPORT_EDGE_PAD;
  const rightX = Math.min(game.levelWidth - m, cam + WORLD.width - p.r - VIEWPORT_EDGE_PAD);
  p.x = clamp(p.x, leftX, rightX);
  if (p.x <= leftX + 0.5 && p.vx < 0) p.vx = 0;
  if (p.x >= rightX - 0.5 && p.vx > 0) p.vx = 0;
}

function updateMines(dt) {
  const p = game.player;
  const H = WORLD.height;
  const Wl = game.levelWidth;
  const lvl = game.level;
  const homing = clamp(0.95 + lvl * 0.02, 0.9, 1.22);

  for (const m of game.mines) {
    const dx = p.x - m.x;
    const dy = p.y - m.y;
    const len = Math.hypot(dx, dy) || 1;
    const targetVx = (dx / len) * m.speed;
    const targetVy = (dy / len) * m.speed;
    m.vx += (targetVx - m.vx) * homing * dt;
    m.vy += (targetVy - m.vy) * homing * dt;
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.x = clamp(m.x, m.radius + 8, Wl - m.radius - 8);
    m.y = clamp(m.y, m.radius + 16, H - m.radius - 16);
  }

  const alive = new Array(game.mines.length).fill(true);
  for (let i = 0; i < game.mines.length; i += 1) {
    if (!alive[i]) continue;
    for (let j = i + 1; j < game.mines.length; j += 1) {
      if (!alive[j]) continue;
      const a = game.mines[i];
      const b = game.mines[j];
      const rr = a.radius + b.radius;
      if (Math.hypot(a.x - b.x, a.y - b.y) < rr) {
        spawnMineExplosion(a.x, a.y, a.radius);
        spawnMineExplosion(b.x, b.y, b.radius);
        alive[i] = false;
        alive[j] = false;
      }
    }
  }
  game.mines = game.mines.filter((_, idx) => alive[idx]);
}

function getPlayerBlasterAngle(p) {
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > 42) return Math.atan2(p.vy, p.vx);
  return 0;
}

function canShootBlaster() {
  return (
    game.hasBlaster &&
    game.blasterCooldown <= 0 &&
    !game.paused &&
    game.started &&
    !game.gameOver &&
    !game.won
  );
}

function fireBlasterVolley() {
  if (!canShootBlaster()) return;
  const p = game.player;
  const bulletSpeed = 520;
  const spread = 0.2;
  const tier = Math.max(1, game.blasterTier || 1);
  const spawnBullet = (ang) => {
    game.bullets.push({
      x: p.x + Math.cos(ang) * (p.r + 8),
      y: p.y + Math.sin(ang) * (p.r + 8),
      vx: Math.cos(ang) * bulletSpeed,
      vy: Math.sin(ang) * bulletSpeed,
      radius: 4,
      life: 1.05,
    });
  };
  const ang0 = getPlayerBlasterAngle(p);
  if (tier === 1) {
    spawnBullet(ang0);
  } else if (tier === 2) {
    spawnBullet(ang0 - spread);
    spawnBullet(ang0);
    spawnBullet(ang0 + spread);
  } else {
    spawnBullet(ang0 - spread);
    spawnBullet(ang0);
    spawnBullet(ang0 + spread);
    const back = ang0 + Math.PI;
    spawnBullet(back - spread);
    spawnBullet(back);
    spawnBullet(back + spread);
  }
  game.blasterCooldown = 0.18;
}

function updateBullets(dt) {
  const H = WORLD.height;
  for (const b of game.bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
  }
  game.bullets = game.bullets.filter(
    (b) => b.life > 0 && b.y > -50 && b.y < H + 50 && b.x < game.levelWidth + 80
  );
}

function handleBulletMineHits() {
  if (game.bullets.length === 0 || game.mines.length === 0) return;
  const aliveMines = new Array(game.mines.length).fill(true);
  const aliveBullets = new Array(game.bullets.length).fill(true);
  for (let bi = 0; bi < game.bullets.length; bi += 1) {
    if (!aliveBullets[bi]) continue;
    const b = game.bullets[bi];
    for (let mi = 0; mi < game.mines.length; mi += 1) {
      if (!aliveMines[mi]) continue;
      const m = game.mines[mi];
      const rr = b.radius + m.radius;
      if (Math.hypot(b.x - m.x, b.y - m.y) < rr) {
        spawnMineExplosion(m.x, m.y, m.radius);
        aliveBullets[bi] = false;
        aliveMines[mi] = false;
        break;
      }
    }
  }
  game.bullets = game.bullets.filter((_, idx) => aliveBullets[idx]);
  game.mines = game.mines.filter((_, idx) => aliveMines[idx]);
}

function spawnMineExplosion(x, y, baseR) {
  game.mineExplosions.push({
    x,
    y,
    baseR: Math.max(6, baseR),
    t: 0,
    maxT: 0.5,
    rot: Math.random() * Math.PI * 2,
  });
}

function updateMineExplosions(dt) {
  for (const ex of game.mineExplosions) ex.t += dt;
  game.mineExplosions = game.mineExplosions.filter((ex) => ex.t < ex.maxT);
}

function drawMineExplosionsWorld() {
  for (const ex of game.mineExplosions) {
    const u = ex.t / ex.maxT;
    const fade = 1 - u;
    const br = ex.baseR;
    ctx.save();
    ctx.translate(ex.x, ex.y);
    ctx.rotate(ex.rot);
    ctx.globalAlpha = 0.4 * fade;
    ctx.fillStyle = "#ffd4a8";
    ctx.beginPath();
    ctx.arc(0, 0, br * (0.35 + u * 2.8), 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 3; k += 1) {
      const rk = br * (0.85 + u * (3.2 + k * 1.35));
      ctx.globalAlpha = (0.52 - k * 0.13) * fade;
      ctx.strokeStyle = k === 0 ? "#ff5c3d" : "#ff9648";
      ctx.lineWidth = Math.max(1, 3.2 - k * 0.85);
      ctx.beginPath();
      ctx.arc(0, 0, rk, 0, Math.PI * 2);
      ctx.stroke();
    }
    const spikes = 7;
    for (let s = 0; s < spikes; s += 1) {
      const ang = (s / spikes) * Math.PI * 2 + ex.rot * 0.35;
      const len = br * (1.05 + u * 4.8) * fade;
      ctx.globalAlpha = 0.5 * fade;
      ctx.strokeStyle = "#ff7840";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * br * 0.25, Math.sin(ang) * br * 0.25);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function updateMysteries(dt) {
  for (const t of game.mysteries) t.life -= dt;
  game.mysteries = game.mysteries.filter((t) => t.life > 0);
}

function updateMysterySpawns(dt) {
  const cap = getMysteryTimerSpawnCap();
  game.mysterySpawnTimer -= dt;
  if (game.mysterySpawnTimer > 0) return;
  if (game.mysteriesSpawnedFromTimer < cap && game.mysteries.length < 3) {
    spawnMysteryAhead();
    game.mysteriesSpawnedFromTimer += 1;
  }
  game.mysterySpawnTimer = randf(10.5, 15.5);
}

function addOverlay(text, color = "#fff1be") {
  game.overlays.push({ text, color, life: 1.85, maxLife: 1.85 });
}

function updateOverlays(dt) {
  for (const o of game.overlays) o.life -= dt;
  game.overlays = game.overlays.filter((o) => o.life > 0);
}

function updateHud() {
  scoreEl.textContent = String(game.score);
  levelEl.textContent = String(game.level);
  hullEl.textContent = `${Math.max(0, Math.round(game.hull))}%`;
  if (shieldHudEl) {
    if (game.shield > 0) {
      shieldHudEl.hidden = false;
      shieldHudEl.textContent = `(Shield: ${Math.round(game.shield)}%)`;
    } else {
      shieldHudEl.hidden = true;
    }
  }
}

function drawEffectText() {
  const effects = [];
  if (game.immunityTimer > 0) effects.push(`Immunity ${game.immunityTimer.toFixed(1)}s`);
  if (game.shield > 0) {
    const capNote =
      game.shieldScoreRegenUnlocked && game.shield < SHIELD_REGEN_CAP
        ? ` (regen→${SHIELD_REGEN_CAP}%)`
        : "";
    effects.push(`Shield ${Math.ceil(game.shield)}%${capNote}`);
  }
  if (game.hasBlaster) {
    const bl =
      game.blasterTier >= 3 ? "Blaster x6" : game.blasterTier === 2 ? "Blaster x3" : "Blaster";
    effects.push(`${bl} (F)`);
  }
  if (effects.length === 0) return;
  ctx.save();
  ctx.textAlign = "left";
  ctx.font = "bold 18px Trebuchet MS, sans-serif";
  ctx.fillStyle = "#d6f0ff";
  ctx.fillText(effects.join("  |  "), 16, WORLD.height - 18);
  ctx.restore();
}

function drawBackdrop() {
  const g = ctx.createLinearGradient(0, 0, 0, WORLD.height);
  g.addColorStop(0, "#0a0618");
  g.addColorStop(0.5, "#1a1240");
  g.addColorStop(1, "#050a14");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);

  const scroll = game.cameraX * 0.08;
  ctx.fillStyle = "rgba(40, 28, 80, 0.25)";
  for (let i = 0; i < 24; i += 1) {
    const sx = ((i * 211 - scroll) % (WORLD.width + 120)) - 60;
    const sy = (i * 47) % (WORLD.height - 40);
    ctx.fillRect(sx, sy, 2, 2);
  }
}

function jaggedTunnelEdgeY(px, wall, t, isTopBand) {
  const s = wall.seed * 0.00017;
  const w1 = Math.sin(px * 0.071 + s + t * 0.95) * (wall.h * 0.26);
  const w2 = Math.sin(px * 0.19 + wall.drift + t * 0.55) * (wall.h * 0.15);
  const w3 = Math.sin(px * 0.38 + s * 3.1) * (wall.h * 0.085);
  if (isTopBand) {
    return clamp(wall.h + w1 + w2 + w3, wall.h * 0.38, wall.h + 22);
  }
  const yTop = wall.y + wall.h * 0.1 + w1 + w2 + w3;
  return clamp(yTop, wall.y + 5, wall.y + wall.h * 0.82);
}

function drawBrownGasWalls() {
  const t = game.lastTs * 0.00082;
  const stepsFor = (w) => clamp(Math.floor(w.w / 10), 10, 48);

  for (const wall of game.gasWalls) {
    if (wall.band === "top") {
      const steps = stepsFor(wall);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(wall.x, 0);
      ctx.lineTo(wall.x + wall.w, 0);
      for (let i = steps; i >= 0; i -= 1) {
        const u = i / steps;
        const px = wall.x + u * wall.w;
        const py = jaggedTunnelEdgeY(px, wall, t, true);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      const gy = ctx.createLinearGradient(wall.x, 0, wall.x, wall.h + 40);
      gy.addColorStop(0, "rgba(95, 62, 38, 0.92)");
      gy.addColorStop(0.45, "rgba(130, 88, 52, 0.55)");
      gy.addColorStop(0.78, "rgba(175, 120, 72, 0.35)");
      gy.addColorStop(1, "rgba(210, 150, 88, 0.12)");
      ctx.fillStyle = gy;
      ctx.fill();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.35;
      for (let k = 0; k < 5; k += 1) {
        const ox = wall.x + ((k + 0.4) / 5) * wall.w;
        const oy = wall.h * (0.25 + (k % 3) * 0.18);
        const rg = ctx.createRadialGradient(ox, oy, 0, ox, oy, wall.h * 0.55);
        rg.addColorStop(0, "rgba(255, 200, 140, 0.22)");
        rg.addColorStop(0.5, "rgba(160, 100, 60, 0.08)");
        rg.addColorStop(1, "rgba(40, 25, 15, 0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(ox, oy, wall.h * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (wall.band === "bottom") {
      const steps = stepsFor(wall);
      const yBot = wall.y + wall.h;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(wall.x, yBot);
      ctx.lineTo(wall.x + wall.w, yBot);
      for (let i = 0; i <= steps; i += 1) {
        const u = i / steps;
        const px = wall.x + u * wall.w;
        const py = jaggedTunnelEdgeY(px, wall, t, false);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      const gy = ctx.createLinearGradient(wall.x, wall.y - 20, wall.x, yBot);
      gy.addColorStop(0, "rgba(210, 150, 88, 0.14)");
      gy.addColorStop(0.22, "rgba(165, 110, 68, 0.38)");
      gy.addColorStop(0.55, "rgba(115, 75, 45, 0.62)");
      gy.addColorStop(1, "rgba(72, 48, 30, 0.94)");
      ctx.fillStyle = gy;
      ctx.fill();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.32;
      for (let k = 0; k < 5; k += 1) {
        const ox = wall.x + ((k + 0.35) / 5) * wall.w;
        const oy = wall.y + wall.h * (0.55 + (k % 3) * 0.12);
        const rg = ctx.createRadialGradient(ox, oy, 0, ox, oy, wall.h * 0.5);
        rg.addColorStop(0, "rgba(255, 190, 130, 0.2)");
        rg.addColorStop(0.55, "rgba(130, 82, 48, 0.1)");
        rg.addColorStop(1, "rgba(30, 18, 10, 0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(ox, oy, wall.h * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      const bump = Math.sin(t + wall.drift) * 4 + Math.cos(t * 0.64 + wall.seed * 0.001) * 2.5;
      ctx.save();
      const blobs = [
        { ox: 0.16, oy: 0.34, r: 0.5 },
        { ox: 0.54, oy: 0.26, r: 0.44 },
        { ox: 0.4, oy: 0.6, r: 0.42 },
        { ox: 0.7, oy: 0.48, r: 0.34 },
      ];
      for (const b of blobs) {
        const bx = wall.x + b.ox * wall.w + bump * 0.28;
        const by = wall.y + b.oy * wall.h + bump * 0.16;
        const rad = Math.min(wall.w, wall.h) * b.r * 0.98;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
        g.addColorStop(0, "rgba(150, 102, 62, 0.5)");
        g.addColorStop(0.38, "rgba(92, 62, 40, 0.34)");
        g.addColorStop(0.68, "rgba(48, 34, 22, 0.22)");
        g.addColorStop(1, "rgba(22, 15, 10, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function drawGaseousClouds() {
  const t = game.lastTs * 0.00085;
  for (const cl of game.clouds) {
    const bump = Math.sin(t + cl.drift) * 5 + Math.cos(t * 0.7 + cl.seed * 0.001) * 3;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const blobs = [
      { ox: 0.22, oy: 0.38, r: 0.44 },
      { ox: 0.58, oy: 0.3, r: 0.4 },
      { ox: 0.4, oy: 0.65, r: 0.38 },
      { ox: 0.75, oy: 0.52, r: 0.3 },
      { ox: 0.48, oy: 0.22, r: 0.26 },
    ];
    for (const b of blobs) {
      const bx = cl.x + b.ox * cl.w + bump * 0.35;
      const by = cl.y + b.oy * cl.h + bump * 0.2;
      const rad = Math.min(cl.w, cl.h) * b.r;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
      g.addColorStop(0, "rgba(210, 175, 255, 0.42)");
      g.addColorStop(0.35, "rgba(140, 100, 210, 0.28)");
      g.addColorStop(0.65, "rgba(80, 50, 140, 0.12)");
      g.addColorStop(1, "rgba(40, 25, 80, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** Shipwreck `drawMines` — open-sky palette (`spaceMode` branch). */
function drawMinesWorld() {
  const bodyFill = "#9fd4f0";
  const spikeStroke = "#c43d52";
  for (const m of game.mines) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.fillStyle = bodyFill;
    ctx.beginPath();
    ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = spikeStroke;
    ctx.lineWidth = 2;
    const r = m.radius;
    ctx.beginPath();
    ctx.moveTo(-3, -r - 4);
    ctx.lineTo(3, -r - 11);
    ctx.moveTo(r + 4, -3);
    ctx.lineTo(r + 11, 3);
    ctx.moveTo(-3, r + 4);
    ctx.lineTo(3, r + 11);
    ctx.moveTo(-r - 4, -3);
    ctx.lineTo(-r - 11, 3);
    ctx.stroke();
    ctx.restore();
  }
}

/** Shipwreck-style ISS; `goalX` / `stationY` are world center (scroll with map). */
function drawCheckpointStation() {
  ensureIssStationImg();
  const sx = game.goalX;
  const sy = game.stationY;
  const w = stationDrawWidth();
  const aspect =
    issStationImg && issStationImg.naturalWidth > 0
      ? issStationImg.naturalHeight / issStationImg.naturalWidth
      : 0.63;
  const h = w * aspect;
  const br = stationBodyRadius();
  const dockR = stationDockRange();

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = 0.92;
  if (issStationImg && issStationImg.complete && issStationImg.naturalWidth > 0) {
    ctx.drawImage(issStationImg, -w * 0.5, -h * 0.5, w, h);
  } else {
    ctx.fillStyle = "rgba(180, 200, 230, 0.35)";
    ctx.beginPath();
    ctx.arc(0, 0, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 210, 255, 0.7)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (
    game.player &&
    game.started &&
    !game.gameOver &&
    !game.won &&
    playerInCheckpointRange()
  ) {
    ctx.strokeStyle = "rgba(120, 220, 255, 0.55)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, dockR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/** Shield + immunity rings (Shipwreck `drawPlayer` logic), with pulse on shield. */
function drawShieldImmunityRingsWorld(p) {
  const t = game.lastTs;
  ctx.save();
  ctx.translate(p.x, p.y);

  if (game.shield > 0) {
    const shieldRatio = clamp(game.shield / MAX_SHIELD, 0, 1);
    const pulse = 0.88 + Math.sin(t * 0.0045) * 0.12;
    const alpha = (0.25 + shieldRatio * 0.55) * pulse;
    const wobble = Math.sin(t * 0.011) * 1.25;
    ctx.strokeStyle = `rgba(130, 214, 255, ${alpha})`;
    ctx.lineWidth = 2 + shieldRatio * 3 + wobble;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(160, 230, 255, ${0.35 * pulse * shieldRatio})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 14 + Math.sin(t * 0.0075) * 3.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (game.immunityTimer > 0 && Math.floor(t / 120) % 2 === 0) {
    ctx.strokeStyle = "#8fd6ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawMysteriesWorld() {
  for (const t of game.mysteries) {
    const ratio = clamp(t.life / t.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.35 + ratio * 0.65;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#f2d6ff";
    ctx.stroke();
    ctx.fillStyle = "#fff4ab";
    ctx.beginPath();
    ctx.arc(t.x, t.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawWorld() {
  if (!game.player) return;
  ctx.save();
  ctx.translate(-game.cameraX, 0);

  drawGaseousClouds();
  drawBrownGasWalls();

  for (const c of game.coins) {
    if (c.taken) continue;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fillStyle = c.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawMysteriesWorld();
  drawMinesWorld();
  drawMineExplosionsWorld();

  ctx.save();
  ctx.fillStyle = "#ffbf7d";
  for (const b of game.bullets) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  drawCheckpointStation();

  const p = game.player;
  const img = getPlayerShipImage();
  const opt = getShipSkinOption();
  const bank = clamp(p.vy / MAX_SPEED, -1, 1) * 0.22;
  const flash = game.invuln > 0 && Math.floor(game.lastTs / 70) % 2 === 0;

  ctx.save();
  ctx.translate(p.x, p.y);
  if (img) {
    ctx.rotate(RASTER_SHIP_ROTATION + bank);
    ctx.globalAlpha = flash ? 0.45 : 1;
    const base = Math.max(img.naturalWidth, img.naturalHeight);
    const target = p.r * 4.2 * (opt.rasterScale ?? 1);
    const sc = target / base;
    ctx.scale(sc, sc);
    ctx.drawImage(img, -img.naturalWidth * 0.5, -img.naturalHeight * 0.5);
  } else {
    drawDefaultClassicShip(ctx, p.r, flash, bank);
  }
  ctx.restore();

  const blinkOut =
    game.invuln > 0 && game.immunityTimer <= 0 && Math.floor(game.lastTs / 80) % 2 === 0;
  if (!blinkOut) drawShieldImmunityRingsWorld(p);

  ctx.restore();
}

function drawOverlays() {
  let i = 0;
  for (const ov of game.overlays) {
    const t = ov.life / ov.maxLife;
    ctx.save();
    ctx.globalAlpha = clamp(t * 1.4, 0, 1);
    ctx.fillStyle = ov.color;
    ctx.font = "bold 22px Trebuchet MS, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(ov.text, WORLD.width * 0.5, 68 + i * 26);
    ctx.restore();
    i += 1;
  }
}

function applyCanvasSize() {
  const oldW = WORLD.width;
  const oldH = WORLD.height;
  let newW = DEFAULT_CANVAS_WIDTH;
  let newH = DEFAULT_CANVAS_HEIGHT;
  if (game.settings.largeMode) {
    newW = Math.max(980, Math.floor(window.innerWidth * 0.95));
    newH = Math.max(620, Math.floor(window.innerHeight * 0.78));
  }
  canvas.width = newW;
  canvas.height = newH;
  if (appEl) appEl.style.width = game.settings.largeMode ? "min(100vw, 99vw)" : "min(100vw, 980px)";
  if (largeModeBtn) largeModeBtn.textContent = game.settings.largeMode ? "Large Mode: On" : "Large Mode: Off";

  applyPlayfieldLayout();

  if (oldW > 0 && oldH > 0 && (oldW !== WORLD.width || oldH !== WORLD.height)) {
    const sx = WORLD.width / oldW;
    const sy = WORLD.height / oldH;
    game.levelWidth *= sx;
    game.goalX *= sx;
    game.stationY *= sy;
    game.spawnX *= sx;
    game.spawnY *= sy;
    game.worldScrollAnchor *= sx;
    game.cameraX *= sx;
    for (const cl of game.clouds) {
      cl.x *= sx;
      cl.y *= sy;
      cl.w *= sx;
      cl.h *= sy;
    }
    for (const gw of game.gasWalls) {
      gw.x *= sx;
      gw.y *= sy;
      gw.w *= sx;
      gw.h *= sy;
    }
    for (const h of game.mines) {
      h.x *= sx;
      h.y *= sy;
      h.radius *= (sx + sy) * 0.5;
      h.vx *= sx;
      h.vy *= sy;
      h.speed *= (sx + sy) * 0.5;
    }
    for (const ex of game.mineExplosions) {
      ex.x *= sx;
      ex.y *= sy;
      ex.baseR *= (sx + sy) * 0.5;
    }
    for (const t of game.mysteries) {
      t.x *= sx;
      t.y *= sy;
      t.radius *= (sx + sy) * 0.5;
    }
    for (const c of game.coins) {
      c.x *= sx;
      c.y *= sy;
      c.r *= (sx + sy) * 0.5;
    }
    const vScale = (sx + sy) * 0.5;
    for (const b of game.bullets) {
      b.x *= sx;
      b.y *= sy;
      b.vx *= sx;
      b.vy *= sy;
      b.radius *= vScale;
    }
    if (game.player) {
      game.player.x *= sx;
      game.player.y *= sy;
      game.player.r *= (sx + sy) * 0.5;
      game.player.vx *= sx;
      game.player.vy *= sy;
    }
  }
}

function resetGame() {
  game.settings.startLevel = getStartLevel();
  game.level = game.settings.startLevel;
  applyPlayfieldLayout();
  buildLevel(game.level);
  const pr = 13 * ((WORLD.width / DEFAULT_CANVAS_WIDTH + WORLD.height / DEFAULT_CANVAS_HEIGHT) * 0.5);
  game.player = {
    x: game.spawnX,
    y: game.spawnY,
    vx: 0,
    vy: 0,
    r: pr,
  };
  game.score = 0;
  game.hull = BASE_HULL;
  game.shield = 0;
  game.shieldScoreRegenUnlocked = false;
  game.prevScoreForShieldRegen = 0;
  game.immunityTimer = 0;
  game.hasBlaster = true;
  game.blasterTier = 1;
  game.blasterCooldown = 0;
  game.bullets = [];
  game.gameOver = false;
  game.won = false;
  game.invuln = 0;
  game.overlays = [];
  game.paused = false;
  game.started = false;
  game.cameraX = 0;
  game.lastTs = performance.now();
  statusEl.textContent = `Sector ${game.level} — click to start.`;
  updateHud();
}

function togglePause() {
  if (game.gameOver || !game.started) return;
  if (game.won) return;
  game.paused = !game.paused;
  statusEl.textContent = game.paused ? "Paused. Space to resume." : "Flying.";
}

function resumeFromWin() {
  if (!game.won) return;
  game.level += 1;
  game.won = false;
  game.paused = false;
  game.score += 60;
  buildLevel(game.level);
  const p = game.player;
  p.x = game.spawnX;
  p.y = game.spawnY;
  p.vx = 0;
  p.vy = 0;
  game.invuln = 1.2;
  game.lastTs = performance.now();
  statusEl.textContent = `Sector ${game.level} — go!`;
  updateHud();
}

function setSettingsOpen(isOpen) {
  if (!settingsPanelEl || !settingsBackdropEl) return;
  if (isOpen && wikiPanelEl && wikiBackdropEl) {
    wikiPanelEl.hidden = true;
    wikiBackdropEl.hidden = true;
  }
  settingsPanelEl.hidden = !isOpen;
  settingsBackdropEl.hidden = !isOpen;
}

function setWikiOpen(isOpen) {
  if (!wikiPanelEl || !wikiBackdropEl) return;
  if (isOpen && settingsPanelEl && settingsBackdropEl) {
    settingsPanelEl.hidden = true;
    settingsBackdropEl.hidden = true;
  }
  wikiPanelEl.hidden = !isOpen;
  wikiBackdropEl.hidden = !isOpen;
  if (isOpen) requestAnimationFrame(() => wikiPanelEl.focus({ preventScroll: true }));
  else if (wikiBtn) wikiBtn.focus({ preventScroll: true });
}

function isMobileLikeDevice() {
  const hasCoarse = window.matchMedia("(pointer: coarse)").matches;
  const noHover = window.matchMedia("(hover: none)").matches;
  const narrow = window.innerWidth <= 900;
  const touchCapable = navigator.maxTouchPoints > 0;
  return (hasCoarse || noHover || narrow) && touchCapable;
}

function updateMobileControlsVisibility() {
  if (!mobileControlsEl) return;
  mobileControlsEl.hidden = !isMobileLikeDevice();
}

function frame(ts) {
  const dt = clamp((ts - game.lastTs) / 1000, 0, 0.034);
  game.lastTs = ts;

  if (!game.gameOver && !game.paused && game.started) {
    applyMapScrollAndCull(dt);
    updateMysteries(dt);
    updateMysterySpawns(dt);
    updatePlayer(dt);
    updateMines(dt);
    updateBullets(dt);
    handleBulletMineHits();
    updateOverlays(dt);
    updateHud();
    const dScore = game.score - game.prevScoreForShieldRegen;
    if (dScore > 0) applyShieldRegenFromScoreDelta(dScore);
    game.prevScoreForShieldRegen = game.score;
  } else {
    updateOverlays(dt);
  }
  if (game.started) updateMineExplosions(dt);

  drawBackdrop();
  drawWorld();
  drawOverlays();
  if (game.started && !game.gameOver) drawEffectText();

  if (game.gameOver) {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = "#fff8ec";
    ctx.textAlign = "center";
    ctx.font = "bold 38px Trebuchet MS, sans-serif";
    ctx.fillText("GAME OVER", WORLD.width * 0.5, WORLD.height * 0.46);
    ctx.font = "20px Trebuchet MS, sans-serif";
    ctx.fillText(`Score: ${game.score}  ·  Sector ${game.level}`, WORLD.width * 0.5, WORLD.height * 0.54);
    ctx.fillText("Restart or click to try again", WORLD.width * 0.5, WORLD.height * 0.62);
  } else if (game.paused && game.started && !game.won) {
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = "#fff8ec";
    ctx.textAlign = "center";
    ctx.font = "bold 36px Trebuchet MS, sans-serif";
    ctx.fillText("PAUSED", WORLD.width * 0.5, WORLD.height * 0.5);
    ctx.font = "18px Trebuchet MS, sans-serif";
    ctx.fillText("Space to resume", WORLD.width * 0.5, WORLD.height * 0.56);
  }

  if (!game.started && !game.gameOver) {
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    ctx.fillStyle = "#fff8ec";
    ctx.textAlign = "center";
    ctx.font = "bold 36px Trebuchet MS, sans-serif";
    ctx.fillText("CLICK TO START", WORLD.width * 0.5, WORLD.height * 0.36);
    ctx.font = "17px Trebuchet MS, sans-serif";
    ctx.fillStyle = "#c8d8f0";
    ctx.fillText(
      "The view drifts with the scroll — you fly inside it. The back edge stops you; it doesn’t hurt.",
      WORLD.width * 0.5,
      WORLD.height * 0.44
    );
    ctx.fillText(
      "Purple nebulae, brown gas ceiling/floor tunnel, homing mines. Blaster from the start (F). Shield regen after first shield orb.",
      WORLD.width * 0.5,
      WORLD.height * 0.5
    );
    ctx.font = "18px Trebuchet MS, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(
      "Move: WASD or arrows  ·  Pause: Space  ·  Blaster: F / Enter / Insert",
      WORLD.width * 0.5,
      WORLD.height * 0.58
    );
  }

  requestAnimationFrame(frame);
}

window.addEventListener("keydown", (e) => {
  const wikiOpen = wikiPanelEl && !wikiPanelEl.hidden;
  if (wikiOpen) {
    if (e.code === "Escape") {
      e.preventDefault();
      setWikiOpen(false);
    }
    return;
  }
  const settingsOpen = settingsPanelEl && !settingsPanelEl.hidden;
  if (settingsOpen) {
    if (e.code === "Escape") {
      e.preventDefault();
      setSettingsOpen(false);
    }
    return;
  }

  if (e.code === "Space") {
    e.preventDefault();
    if (!game.started && !game.gameOver) return;
    if (game.gameOver) return;
    if (game.won) {
      resumeFromWin();
      return;
    }
    togglePause();
    return;
  }

  if (e.code === "KeyF" || e.code === "Enter" || e.code === "Insert") {
    if (game.started && !game.gameOver && !game.paused && !game.won) {
      e.preventDefault();
      fireBlasterVolley();
    }
    return;
  }

  KEY[e.code] = true;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
});

window.addEventListener("keyup", (e) => {
  KEY[e.code] = false;
});

window.addEventListener("click", (e) => {
  if (e.target.closest(".ui-no-start")) return;
  if (game.gameOver) {
    resetGame();
    return;
  }
  if (!game.started) {
    game.started = true;
    game.paused = false;
    game.lastTs = performance.now();
    statusEl.textContent = `Sector ${game.level} — good luck.`;
    return;
  }
  if (game.won) resumeFromWin();
});

restartBtn.addEventListener("click", () => resetGame());

if (largeModeBtn) {
  largeModeBtn.addEventListener("click", () => {
    game.settings.largeMode = !game.settings.largeMode;
    applyCanvasSize();
    statusEl.textContent = game.settings.largeMode ? "Large mode on." : "Large mode off.";
  });
}

if (settingsBtn) settingsBtn.addEventListener("click", () => setSettingsOpen(true));
if (settingsCloseBtn) settingsCloseBtn.addEventListener("click", () => setSettingsOpen(false));
if (settingsBackdropEl) settingsBackdropEl.addEventListener("click", () => setSettingsOpen(false));
if (wikiBtn) wikiBtn.addEventListener("click", () => setWikiOpen(true));
if (wikiCloseBtn) wikiCloseBtn.addEventListener("click", () => setWikiOpen(false));
if (wikiBackdropEl) wikiBackdropEl.addEventListener("click", () => setWikiOpen(false));

if (shipSkinSelectEl) {
  shipSkinSelectEl.addEventListener("change", () => {
    game.settings.shipSkin = shipSkinSelectEl.value;
    normalizeShipSkin();
    shipSkinSelectEl.value = game.settings.shipSkin;
    preloadShipImages();
    const label = getShipSkinOption().label;
    statusEl.textContent = `Ship: ${label}`;
  });
}

if (startAtBtn && startLevelInputEl) {
  startAtBtn.addEventListener("click", () => {
    game.settings.startLevel = getStartLevel();
    resetGame();
  });
}

function bindHoldButton(el, keyCode) {
  if (!el) return;
  const press = (ev) => {
    ev.preventDefault();
    KEY[keyCode] = true;
  };
  const release = (ev) => {
    ev.preventDefault();
    KEY[keyCode] = false;
  };
  el.addEventListener("pointerdown", press);
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("pointerleave", release);
}

bindHoldButton(mobileLeftBtn, "KeyA");
bindHoldButton(mobileRightBtn, "KeyD");
bindHoldButton(mobileDpadUpBtn, "KeyW");
bindHoldButton(mobileReverseBtn, "KeyS");
bindHoldButton(mobileThrottleBtn, "KeyW");
bindHoldButton(mobileFireBtn, "KeyS");

if (mobilePauseBtn) {
  mobilePauseBtn.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    togglePause();
  });
}

let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installBtn) installBtn.hidden = false;
});
if (installBtn) {
  installBtn.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

function applyModeFromQueryString() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("size") === "large") game.settings.largeMode = true;
    if (params.get("size") === "small") game.settings.largeMode = false;
    const levelParam = params.get("level");
    if (levelParam !== null && levelParam !== "") {
      const n = Number.parseInt(levelParam, 10);
      if (!Number.isNaN(n)) game.settings.startLevel = clamp(n, 1, 99);
    }
    const shipParam = params.get("ship");
    if (
      shipParam === "serenity" ||
      shipParam === "firefly" ||
      shipParam === "starfighter" ||
      shipParam === "default"
    ) {
      game.settings.shipSkin = shipParam;
    }
  } catch (_) {
    /* ignore */
  }
}

applyModeFromQueryString();
normalizeShipSkin();
initShipSkinSelect();
preloadShipImages();
if (startLevelInputEl) startLevelInputEl.value = String(game.settings.startLevel);
applyCanvasSize();
resetGame();
updateMobileControlsVisibility();
window.addEventListener("resize", () => {
  if (game.settings.largeMode) applyCanvasSize();
  updateMobileControlsVisibility();
});

requestAnimationFrame(frame);
