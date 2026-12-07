/**
 * Rogue Robot: Survival
 * Complete 2D Single-Screen Survival Game (HTML5 Canvas + Vanilla JS)
 */

(() => {
  'use strict';

  // ==================== CANVAS & CONSTANTS ====================
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const ARENA_W = canvas.width;   // 1100
  const ARENA_H = canvas.height;  // 640
  const WALL_PAD = 18;

  const STATES = {
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    LEVEL_COMPLETE: 'LEVEL_COMPLETE',
    WIN: 'WIN',
    GAME_OVER: 'GAME_OVER'
  };

  // ==================== DOM REFERENCES ====================
  const hudEl = document.getElementById('hud');
  const hpBarEl = document.getElementById('hpBar');
  const hpValueEl = document.getElementById('hpValue');
  const energyBarEl = document.getElementById('energyBar');
  const energyValueEl = document.getElementById('energyValue');
  const levelBadgeEl = document.getElementById('levelBadge');
  const objectiveTextEl = document.getElementById('objectiveText');
  const timerValueEl = document.getElementById('timerValue');
  const scoreValueEl = document.getElementById('scoreValue');

  const screens = {
    MENU: document.getElementById('menuScreen'),
    LEVEL_COMPLETE: document.getElementById('levelCompleteScreen'),
    PAUSED: document.getElementById('pauseScreen'),
    WIN: document.getElementById('winScreen'),
    GAME_OVER: document.getElementById('gameOverScreen')
  };

  const level1StatsEl = document.getElementById('level1Stats');
  const winStatsEl = document.getElementById('winStats');
  const gameOverStatsEl = document.getElementById('gameOverStats');
  const gameOverReasonEl = document.getElementById('gameOverReason');

  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const pauseBtn = document.getElementById('pauseBtn');

  // ==================== SPRITE ASSET LOADER ====================
  const SPRITE_PATHS = {
    player: 'assets/player-robot.svg',
    patrol: 'assets/patrol-bot.svg',
    hunter: 'assets/hunter-bot.svg',
    turretBase: 'assets/turret-base.svg',
    turretBarrel: 'assets/turret-barrel.svg',
    energyCell: 'assets/energy-cell.svg',
    repairKit: 'assets/repair-kit.svg',
    switchOff: 'assets/switch-off.svg',
    switchOn: 'assets/switch-on.svg',
    controlCore: 'assets/control-core.svg',
    controlCoreDisabled: 'assets/control-core-disabled.svg'
  };

  const sprites = {};

  /** Preload all SVG sprites from the assets folder */
  function loadSprites() {
    Object.entries(SPRITE_PATHS).forEach(([key, src]) => {
      const img = new Image();
      img.ready = false;
      img.onload = () => { img.ready = true; };
      img.src = src;
      sprites[key] = img;
    });
  }

  // ==================== PROCEDURAL WEB AUDIO ====================
  const SoundFX = {
    enabled: true,
    ctx: null,

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },

    playTone(freq, endFreq, duration, type = 'sine', volume = 0.12) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    },

    dash() { this.playTone(540, 160, 0.16, 'sawtooth', 0.09); },
    pickupEnergy() {
      this.playTone(520, 880, 0.12, 'triangle', 0.12);
      setTimeout(() => this.playTone(880, 1180, 0.12, 'sine', 0.1), 60);
    },
    pickupRepair() {
      this.playTone(400, 720, 0.18, 'sine', 0.12);
    },
    switchOn() {
      this.playTone(330, 660, 0.15, 'square', 0.08);
      setTimeout(() => this.playTone(660, 990, 0.18, 'triangle', 0.1), 90);
    },
    turretShot() { this.playTone(420, 140, 0.12, 'sawtooth', 0.06); },
    hit() { this.playTone(170, 55, 0.2, 'sawtooth', 0.14); },
    doorOpen() {
      this.playTone(220, 440, 0.25, 'triangle', 0.12);
      setTimeout(() => this.playTone(440, 880, 0.3, 'sine', 0.12), 120);
    },
    victory() {
      [523, 659, 784, 1046].forEach((f, idx) => {
        setTimeout(() => this.playTone(f, f * 1.04, 0.22, 'triangle', 0.11), idx * 105);
      });
    },
    gameOver() {
      [340, 260, 180, 110].forEach((f, idx) => {
        setTimeout(() => this.playTone(f, f * 0.85, 0.25, 'sawtooth', 0.1), idx * 120);
      });
    }
  };

  // ==================== INPUT MANAGER ====================
  const keys = {};
  let interactPressed = false;
  let dashPressed = false;

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (!keys[code]) {
      if (code === 'Space') dashPressed = true;
      if (code === 'KeyE') interactPressed = true;
      if (code === 'KeyP' || code === 'Escape') handlePauseHotkey();
      if (code === 'KeyM') toggleSound();
    }
    keys[code] = true;
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  window.addEventListener('blur', () => {
    Object.keys(keys).forEach((k) => { keys[k] = false; });
  });

  function clearTransientInputs() {
    Object.keys(keys).forEach((k) => { keys[k] = false; });
    interactPressed = false;
    dashPressed = false;
  }

  // ==================== GAME STATE ====================
  const game = {
    state: STATES.MENU,
    level: 1,
    score: 0,
    totalScoreBeforeLevel: 0,
    timeLeft: 90,
    elapsedInLevel: 0,
    energyCollectedCount: 0,
    switchesActivatedCount: 0,
    controlRoomUnlocked: true,
    screenShake: 0,
    flashAlpha: 0,
    flashColor: '#00f3ff',
    lastFrameTime: 0,
    survivalScoreTick: 0,
    emergencySpawnTimer: 0,
    tutorialIndex: 0
  };

  let player = null;
  let obstacles = [];
  let controlDoors = [];
  let enemies = [];
  let turrets = [];
  let projectiles = [];
  let lasers = [];
  let collectibles = [];
  let switches = [];
  let controlCore = null;
  let particles = [];
  let floatingTexts = [];
  let afterimages = [];

  // ==================== LEVEL CONFIGURATIONS ====================
  /**
   * Builds and initializes all entities, obstacles, hazards, and objectives for the requested level.
   * @param {number} levelNum - 1 (Starter Survival) or 2 (Advanced Survival)
   */
  function loadLevel(levelNum) {
    game.level = levelNum;
    game.elapsedInLevel = 0;
    game.energyCollectedCount = 0;
    game.switchesActivatedCount = 0;
    game.survivalScoreTick = 0;
    game.emergencySpawnTimer = 0;
    game.screenShake = 0;
    game.flashAlpha = 0;

    projectiles = [];
    particles = [];
    floatingTexts = [];
    afterimages = [];
    controlDoors = [];

    if (levelNum === 1) {
      game.timeLeft = 90;
      game.controlRoomUnlocked = true;

      player = createPlayer(85, 320, {
        maxHp: 100,
        maxEnergy: 100,
        passiveDrain: 0.9,
        dashCost: 14
      });

      // Lab server racks and cover pillars
      obstacles = [
        { x: 230, y: 120, w: 46, h: 150, label: 'SERVER-A' },
        { x: 230, y: 370, w: 46, h: 150, label: 'SERVER-B' },
        { x: 520, y: 245, w: 60, h: 150, label: 'REACTOR' },
        { x: 770, y: 110, w: 48, h: 130, label: 'NODE-01' },
        { x: 770, y: 400, w: 48, h: 130, label: 'NODE-02' }
      ];

      // Starter patrol robots on predictable tracks
      enemies = [
        createEnemy('patrol', 390, 140, [
          { x: 390, y: 140 },
          { x: 390, y: 500 }
        ], 125),
        createEnemy('patrol', 660, 500, [
          { x: 660, y: 500 },
          { x: 660, y: 140 }
        ], 135)
      ];

      // 1 Guided Turret in upper-right bay
      turrets = [
        createTurret(920, 115, 2.35, 300, 440)
      ];

      // Moving lasers + 1 switch-controlled barrier protecting the core
      lasers = [
        createMovingLaser(320, 90, 320, 210, 140, 0, 1.35, 'sweep-x', 130),
        createMovingLaser(615, 430, 615, 575, 110, 0, 1.5, 'sweep-x', 110),
        {
          id: 'gate_l1',
          x1: 875, y1: 215,
          x2: 875, y2: 425,
          active: true,
          damagePerSec: 36,
          pulseMode: false,
          timer: 0,
          label: 'BARRIER'
        }
      ];

      // 1 Switch in Level 1 to introduce [E] switch mechanics cleanly
      switches = [
        createSwitch('sw_l1', 640, 320, 'Security Barrier Override', () => {
          const gate = lasers.find(l => l.id === 'gate_l1');
          if (gate) gate.active = false;
          spawnFloatingText(875, 320, 'BARRIER DISABLED!', '#00f3ff');
        })
      ];

      controlCore = {
        x: 975,
        y: 320,
        radius: 34,
        disabled: false,
        locked: false
      };

      // Generous starter pickups
      collectibles = [
        createPickup('energy', 165, 165, 28),
        createPickup('energy', 165, 475, 28),
        createPickup('energy', 455, 320, 28),
        createPickup('energy', 690, 120, 28),
        createPickup('energy', 690, 520, 28),
        createPickup('energy', 865, 525, 28),
        createPickup('repair', 455, 120, 25),
        createPickup('repair', 865, 115, 25)
      ];

    } else {
      // ==================== LEVEL 2: ADVANCED SURVIVAL ====================
      game.timeLeft = 115;
      game.controlRoomUnlocked = false;

      player = createPlayer(80, 320, {
        maxHp: 100,
        maxEnergy: 100,
        passiveDrain: 2.3, // Strict energy drain requiring planned routes
        dashCost: 18
      });

      // Lab layout with an enclosed Control Room on the right (x: 840..1082, y: 175..465)
      obstacles = [
        { x: 205, y: 110, w: 46, h: 135, label: 'CRYO-1' },
        { x: 205, y: 395, w: 46, h: 135, label: 'CRYO-2' },
        { x: 430, y: 245, w: 68, h: 150, label: 'CORE-HUB' },
        { x: 640, y: 115, w: 46, h: 120, label: 'RELAY-N' },
        { x: 640, y: 405, w: 46, h: 120, label: 'RELAY-S' },
        // Control Room reinforced perimeter walls (top, bottom, and split front walls)
        { x: 835, y: 175, w: 247, h: 20, label: 'CR-WALL' },
        { x: 835, y: 445, w: 247, h: 20, label: 'CR-WALL' },
        { x: 835, y: 195, w: 20, h: 75, label: 'CR-WALL' },
        { x: 835, y: 370, w: 20, h: 75, label: 'CR-WALL' }
      ];

      // Locked Laser Security Door blocking the Control Room entrance (x: 835, y: 270..370)
      controlDoors = [
        { x: 835, y: 270, w: 20, h: 100, locked: true }
      ];

      // More enemies: 2 fast Patrol Bots + 2 Hunter Chasers
      enemies = [
        createEnemy('patrol', 330, 95, [
          { x: 330, y: 95 },
          { x: 330, y: 545 }
        ], 165),
        createEnemy('patrol', 755, 545, [
          { x: 755, y: 545 },
          { x: 755, y: 95 }
        ], 175),
        createEnemy('hunter', 560, 120, [
          { x: 520, y: 120 },
          { x: 710, y: 120 },
          { x: 710, y: 250 },
          { x: 520, y: 250 }
        ], 150),
        createEnemy('hunter', 560, 520, [
          { x: 520, y: 520 },
          { x: 710, y: 520 },
          { x: 710, y: 390 },
          { x: 520, y: 390 }
        ], 150)
      ];

      // 3 Faster Automated Turrets
      turrets = [
        createTurret(110, 75, 1.85, 360, 480),
        createTurret(110, 565, 1.85, 360, 480),
        createTurret(745, 320, 1.65, 370, 460)
      ];

      // Multiple Moving & Pulsing Laser Traps
      lasers = [
        createMovingLaser(285, 190, 395, 190, 0, 95, 1.7, 'sweep-y', 0),
        createMovingLaser(285, 450, 395, 450, 0, 95, 1.7, 'sweep-y', 3.14),
        createMovingLaser(530, 70, 530, 225, 0, 0, 2.2, 'pulse', 0),
        createMovingLaser(530, 415, 530, 570, 0, 0, 2.2, 'pulse', 1.1)
      ];

      // 3 Environmental Switches required to open the Control Room
      switches = [
        createSwitch('sw_n', 570, 80, 'North Containment Switch', checkLevel2Unlock),
        createSwitch('sw_c', 335, 320, 'Central Reactor Switch', checkLevel2Unlock),
        createSwitch('sw_s', 570, 560, 'South Containment Switch', checkLevel2Unlock)
      ];

      controlCore = {
        x: 970,
        y: 320,
        radius: 36,
        disabled: false,
        locked: true
      };

      // Strategic Energy Cells & Repair Kits under strict resource budget
      collectibles = [
        createPickup('energy', 155, 220, 25),
        createPickup('energy', 155, 420, 25),
        createPickup('energy', 465, 85, 25),
        createPickup('energy', 465, 555, 25),
        createPickup('energy', 705, 200, 25),
        createPickup('energy', 705, 440, 25),
        createPickup('energy', 960, 95, 30),
        createPickup('energy', 960, 545, 30),
        createPickup('repair', 335, 145, 25),
        createPickup('repair', 335, 495, 25)
      ];
    }

    updateObjectiveText();
    syncHUD();
  }

  function checkLevel2Unlock() {
    const activeCount = switches.filter(s => s.activated).length;
    if (activeCount >= switches.length && !game.controlRoomUnlocked) {
      game.controlRoomUnlocked = true;
      controlDoors.forEach(d => { d.locked = false; });
      controlCore.locked = false;
      SoundFX.doorOpen();
      triggerFlash('#00f3ff', 0.3);
      spawnFloatingText(835, 320, 'CONTROL ROOM UNLOCKED!', '#00ffaa');
    }
    updateObjectiveText();
  }

  // ==================== ENTITY FACTORIES ====================
  function createPlayer(x, y, cfg) {
    return {
      x,
      y,
      vx: 0,
      vy: 0,
      radius: 19,
      angle: 0,
      speed: 255,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      energy: cfg.maxEnergy,
      maxEnergy: cfg.maxEnergy,
      passiveDrain: cfg.passiveDrain,
      dashCost: cfg.dashCost,
      dashCooldown: 0,
      dashTimer: 0,
      dashDirX: 1,
      dashDirY: 0,
      invulnTimer: 0,
      bobPhase: 0
    };
  }

  function createEnemy(type, x, y, waypoints, speed) {
    return {
      type,
      x,
      y,
      radius: type === 'hunter' ? 20 : 18,
      waypoints,
      wpIndex: 0,
      speed,
      angle: 0,
      alerted: false,
      detectRange: 255,
      damage: type === 'hunter' ? 24 : 18,
      bobPhase: Math.random() * Math.PI * 2
    };
  }

  function createTurret(x, y, fireInterval, range, projectileSpeed) {
    return {
      x,
      y,
      radius: 22,
      angle: 0,
      fireInterval,
      cooldown: fireInterval * 0.65,
      range,
      projectileSpeed,
      telegraphTime: 0.45
    };
  }

  function createMovingLaser(x1, y1, x2, y2, ampX, ampY, speed, mode, phaseOffset) {
    return {
      baseX1: x1,
      baseY1: y1,
      baseX2: x2,
      baseY2: y2,
      x1,
      y1,
      x2,
      y2,
      ampX,
      ampY,
      speed,
      mode,
      timer: phaseOffset,
      active: true,
      damagePerSec: 34
    };
  }

  function createPickup(type, x, y, amount) {
    return {
      type,
      x,
      y,
      radius: 15,
      amount,
      collected: false,
      bobPhase: Math.random() * Math.PI * 2
    };
  }

  function createSwitch(id, x, y, label, onActivate) {
    return {
      id,
      x,
      y,
      radius: 22,
      label,
      activated: false,
      onActivate
    };
  }

  // ==================== COLLISION HELPERS ====================
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  /**
   * Resolves circle vs AABB collision smoothly by pushing the circle out along the shallowest axis.
   */
  function resolveCircleRect(entity, rect) {
    const closestX = clamp(entity.x, rect.x, rect.x + rect.w);
    const closestY = clamp(entity.y, rect.y, rect.y + rect.h);
    const dx = entity.x - closestX;
    const dy = entity.y - closestY;
    const d2 = dx * dx + dy * dy;

    if (d2 < entity.radius * entity.radius) {
      const d = Math.sqrt(d2);
      if (d > 0.0001) {
        const overlap = entity.radius - d;
        entity.x += (dx / d) * overlap;
        entity.y += (dy / d) * overlap;
      } else {
        // Circle center inside rect: push out along nearest edge
        const leftPen = entity.x - rect.x;
        const rightPen = rect.x + rect.w - entity.x;
        const topPen = entity.y - rect.y;
        const bottomPen = rect.y + rect.h - entity.y;
        const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
        if (minPen === leftPen) entity.x = rect.x - entity.radius;
        else if (minPen === rightPen) entity.x = rect.x + rect.w + entity.radius;
        else if (minPen === topPen) entity.y = rect.y - entity.radius;
        else entity.y = rect.y + rect.h + entity.radius;
      }
      return true;
    }
    return false;
  }

  function pointInRect(px, py, r, pad = 0) {
    return px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad;
  }

  /** Minimum distance from point (px, py) to segment (x1, y1)-(x2, y2) */
  function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return dist(px, py, x1, y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = clamp(t, 0, 1);
    return dist(px, py, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
  }

  /** Line-of-sight check against solid obstacles & locked doors */
  function hasLineOfSight(x1, y1, x2, y2) {
    const steps = Math.ceil(dist(x1, y1, x2, y2) / 14);
    const solids = getActiveSolids();
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      for (const rect of solids) {
        if (pointInRect(px, py, rect, 2)) return false;
      }
    }
    return true;
  }

  function getActiveSolids() {
    const locked = controlDoors.filter(d => d.locked);
    return obstacles.concat(locked);
  }

  // ==================== VISUAL EFFECTS ====================
  function spawnParticles(x, y, color, count = 12, speed = 130) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.7) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 2 + Math.random() * 3.5,
        color
      });
    }
  }

  function spawnFloatingText(x, y, text, color = '#00f3ff') {
    floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.35,
      maxLife: 1.35
    });
  }

  function triggerFlash(color, alpha = 0.25) {
    game.flashColor = color;
    game.flashAlpha = alpha;
  }

  // ==================== DAMAGE & GAME END HANDLERS ====================
  function damagePlayer(amount, sourceLabel = 'Hazard') {
    if (player.invulnTimer > 0 || player.dashTimer > 0) return;
    player.hp = Math.max(0, player.hp - amount);
    player.invulnTimer = 0.75;
    game.screenShake = 9;
    SoundFX.hit();
    triggerFlash('#ff2a5f', 0.28);
    spawnParticles(player.x, player.y, '#ff2a5f', 16, 160);
    spawnFloatingText(player.x, player.y - 24, `-${Math.round(amount)} HP`, '#ff2a5f');

    if (player.hp <= 0) {
      endGameOver(`Chassis destroyed by ${sourceLabel}.`);
    }
  }

  function completeLevel1() {
    SoundFX.victory();
    const timeBonus = Math.round(game.timeLeft * 15);
    game.score += 500 + timeBonus;
    game.state = STATES.LEVEL_COMPLETE;

    level1StatsEl.innerHTML = buildSummaryHTML([
      { label: 'TIME LEFT', val: formatTime(game.timeLeft) },
      { label: 'TIME BONUS', val: `+${timeBonus}` },
      { label: 'TOTAL SCORE', val: game.score }
    ]);
    showScreen('LEVEL_COMPLETE');
  }

  function winGame() {
    SoundFX.victory();
    const timeBonus = Math.round(game.timeLeft * 20);
    game.score += 1000 + timeBonus;
    game.state = STATES.WIN;

    winStatsEl.innerHTML = buildSummaryHTML([
      { label: 'TIME LEFT', val: formatTime(game.timeLeft) },
      { label: 'TIME BONUS', val: `+${timeBonus}` },
      { label: 'FINAL SCORE', val: game.score }
    ]);
    showScreen('WIN');
  }

  function endGameOver(reason) {
    SoundFX.gameOver();
    game.state = STATES.GAME_OVER;
    gameOverReasonEl.textContent = reason;

    gameOverStatsEl.innerHTML = buildSummaryHTML([
      { label: 'LEVEL', val: `LEVEL ${game.level}` },
      { label: 'CELLS COLLECTED', val: game.energyCollectedCount },
      { label: 'SCORE', val: game.score }
    ]);
    showScreen('GAME_OVER');
  }

  function buildSummaryHTML(items) {
    return items.map(item => `
      <div class="summary-item">
        <span class="summary-label">${item.label}</span>
        <span class="summary-val">${item.val}</span>
      </div>
    `).join('');
  }

  // ==================== UPDATE LOOP ====================
  function update(dt) {
    if (game.state !== STATES.PLAYING) return;

    game.elapsedInLevel += dt;
    game.timeLeft = Math.max(0, game.timeLeft - dt);
    if (game.timeLeft <= 0) {
      endGameOver('Security lockdown timer expired before disabling the control system.');
      return;
    }

    // Score ticks up as the robot survives
    game.survivalScoreTick += dt;
    if (game.survivalScoreTick >= 1) {
      game.survivalScoreTick -= 1;
      game.score += 10;
    }

    // Emergency energy cell spawn in Level 2 if almost all cells are consumed
    if (game.level === 2) {
      game.emergencySpawnTimer += dt;
      const remainingEnergy = collectibles.filter(c => c.type === 'energy' && !c.collected).length;
      if (game.emergencySpawnTimer >= 22 && remainingEnergy < 2) {
        game.emergencySpawnTimer = 0;
        const spots = [
          { x: 280, y: 80 },
          { x: 280, y: 560 },
          { x: 690, y: 320 }
        ];
        const spot = spots[Math.floor(Math.random() * spots.length)];
        collectibles.push(createPickup('energy', spot.x, spot.y, 26));
        spawnFloatingText(spot.x, spot.y - 18, 'ENERGY CELL DROPPED', '#00f3ff');
      }
    }

    updatePlayer(dt);
    updateEnemies(dt);
    updateTurrets(dt);
    updateProjectiles(dt);
    updateLasers(dt);
    updateCollectibles(dt);
    updateInteractions();
    updateFX(dt);

    // Decay screen shake & flash
    game.screenShake = Math.max(0, game.screenShake - 28 * dt);
    game.flashAlpha = Math.max(0, game.flashAlpha - 0.9 * dt);

    // Clear single-frame action triggers
    dashPressed = false;
    interactPressed = false;

    syncHUD();
  }

  /** Updates player movement, dash dodge, passive energy drain, and wall collisions */
  function updatePlayer(dt) {
    let moveX = 0;
    let moveY = 0;
    if (keys['KeyW'] || keys['ArrowUp']) moveY -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) moveY += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      moveX /= len;
      moveY /= len;
      player.angle = Math.atan2(moveY, moveX);
      player.bobPhase += dt * 12;
    }

    // Dash cooldown & activation
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.invulnTimer = Math.max(0, player.invulnTimer - dt);

    if (dashPressed && player.dashCooldown <= 0 && player.dashTimer <= 0) {
      if (player.energy >= player.dashCost) {
        player.energy -= player.dashCost;
        player.dashTimer = 0.17;
        player.dashCooldown = 0.72;
        player.dashDirX = moveX !== 0 || moveY !== 0 ? moveX : Math.cos(player.angle);
        player.dashDirY = moveX !== 0 || moveY !== 0 ? moveY : Math.sin(player.angle);
        SoundFX.dash();
        spawnParticles(player.x, player.y, '#00f3ff', 10, 110);
      } else {
        spawnFloatingText(player.x, player.y - 24, 'LOW ENERGY!', '#ff2a5f');
      }
    }

    if (player.dashTimer > 0) {
      player.dashTimer -= dt;
      const dashSpeed = 690;
      player.x += player.dashDirX * dashSpeed * dt;
      player.y += player.dashDirY * dashSpeed * dt;
      afterimages.push({
        x: player.x,
        y: player.y,
        angle: player.angle,
        life: 0.22
      });
    } else {
      player.x += moveX * player.speed * dt;
      player.y += moveY * player.speed * dt;
    }

    // Passive energy consumption
    player.energy = Math.max(0, player.energy - player.passiveDrain * dt);
    if (player.energy <= 0) {
      endGameOver('Power core depleted. Collect energy cells to stay operational!');
      return;
    }

    // Keep player inside arena bounds & resolve obstacles
    player.x = clamp(player.x, WALL_PAD + player.radius, ARENA_W - WALL_PAD - player.radius);
    player.y = clamp(player.y, WALL_PAD + player.radius, ARENA_H - WALL_PAD - player.radius);

    const solids = getActiveSolids();
    for (const rect of solids) {
      resolveCircleRect(player, rect);
    }
  }

  /** Updates patrol & hunter robot AI and collision against player */
  function updateEnemies(dt) {
    const solids = getActiveSolids();

    for (const enemy of enemies) {
      enemy.bobPhase += dt * 8;
      let targetX, targetY;
      let moveSpeed = enemy.speed;

      if (enemy.type === 'hunter') {
        const d = dist(enemy.x, enemy.y, player.x, player.y);
        if (d < enemy.detectRange && hasLineOfSight(enemy.x, enemy.y, player.x, player.y)) {
          enemy.alerted = true;
        } else if (d > enemy.detectRange * 1.45) {
          enemy.alerted = false;
        }

        if (enemy.alerted) {
          targetX = player.x;
          targetY = player.y;
          moveSpeed = enemy.speed * 1.15;
        } else {
          const wp = enemy.waypoints[enemy.wpIndex];
          targetX = wp.x;
          targetY = wp.y;
          if (dist(enemy.x, enemy.y, targetX, targetY) < 10) {
            enemy.wpIndex = (enemy.wpIndex + 1) % enemy.waypoints.length;
          }
        }
      } else {
        const wp = enemy.waypoints[enemy.wpIndex];
        targetX = wp.x;
        targetY = wp.y;
        if (dist(enemy.x, enemy.y, targetX, targetY) < 10) {
          enemy.wpIndex = (enemy.wpIndex + 1) % enemy.waypoints.length;
        }
      }

      const dx = targetX - enemy.x;
      const dy = targetY - enemy.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        enemy.angle = Math.atan2(dy, dx);
        enemy.x += (dx / d) * moveSpeed * dt;
        enemy.y += (dy / d) * moveSpeed * dt;
      }

      enemy.x = clamp(enemy.x, WALL_PAD + enemy.radius, ARENA_W - WALL_PAD - enemy.radius);
      enemy.y = clamp(enemy.y, WALL_PAD + enemy.radius, ARENA_H - WALL_PAD - enemy.radius);
      for (const rect of solids) {
        resolveCircleRect(enemy, rect);
      }

      // Player-Enemy collision
      if (dist(player.x, player.y, enemy.x, enemy.y) < player.radius + enemy.radius - 3) {
        damagePlayer(enemy.damage, enemy.type === 'hunter' ? 'Hunter Bot' : 'Patrol Drone');
      }
    }
  }

  /** Updates automated security turrets: aiming telegraph + projectile firing */
  function updateTurrets(dt) {
    for (const turret of turrets) {
      const d = dist(turret.x, turret.y, player.x, player.y);
      const canSee = d <= turret.range && hasLineOfSight(turret.x, turret.y, player.x, player.y);

      if (canSee) {
        const desiredAngle = Math.atan2(player.y - turret.y, player.x - turret.x);
        turret.angle = desiredAngle;
        turret.cooldown -= dt;

        if (turret.cooldown <= 0) {
          turret.cooldown = turret.fireInterval;
          const muzzleDist = 26;
          projectiles.push({
            x: turret.x + Math.cos(turret.angle) * muzzleDist,
            y: turret.y + Math.sin(turret.angle) * muzzleDist,
            vx: Math.cos(turret.angle) * turret.projectileSpeed,
            vy: Math.sin(turret.angle) * turret.projectileSpeed,
            radius: 6,
            damage: 16
          });
          SoundFX.turretShot();
        }
      } else {
        turret.angle += dt * 0.7;
        turret.cooldown = Math.max(turret.telegraphTime + 0.1, turret.cooldown - dt * 0.5);
      }
    }
  }

  /** Updates plasma projectiles and checks collisions against walls and the player */
  function updateProjectiles(dt) {
    const solids = getActiveSolids();

    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Arena bounds
      if (p.x < WALL_PAD || p.x > ARENA_W - WALL_PAD || p.y < WALL_PAD || p.y > ARENA_H - WALL_PAD) {
        spawnParticles(p.x, p.y, '#ff2a5f', 6, 90);
        projectiles.splice(i, 1);
        continue;
      }

      // Solid wall collision
      let hitWall = false;
      for (const rect of solids) {
        if (pointInRect(p.x, p.y, rect, p.radius * 0.6)) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        spawnParticles(p.x, p.y, '#ff2a5f', 6, 90);
        projectiles.splice(i, 1);
        continue;
      }

      // Player collision
      if (dist(p.x, p.y, player.x, player.y) < p.radius + player.radius - 2) {
        projectiles.splice(i, 1);
        damagePlayer(p.damage, 'Turret Plasma Bolt');
      }
    }
  }

  /** Animates moving and pulsing laser barriers and applies laser contact damage */
  function updateLasers(dt) {
    for (const laser of lasers) {
      if (laser.mode) {
        laser.timer += dt * laser.speed;
        if (laser.mode === 'sweep-x') {
          const offset = Math.sin(laser.timer) * laser.ampX;
          laser.x1 = laser.baseX1 + offset;
          laser.x2 = laser.baseX2 + offset;
        } else if (laser.mode === 'sweep-y') {
          const offset = Math.sin(laser.timer) * laser.ampY;
          laser.y1 = laser.baseY1 + offset;
          laser.y2 = laser.baseY2 + offset;
        } else if (laser.mode === 'pulse') {
          laser.active = Math.sin(laser.timer) > -0.15;
        }
      }

      if (!laser.active) continue;

      const d = pointToSegmentDist(player.x, player.y, laser.x1, laser.y1, laser.x2, laser.y2);
      if (d <= player.radius + 4) {
        damagePlayer(20, 'Security Laser Beam');
      }
    }
  }

  /** Handles collection of energy cells and nano-repair kits */
  function updateCollectibles(dt) {
    for (const item of collectibles) {
      if (item.collected) continue;
      item.bobPhase += dt * 4;

      if (dist(player.x, player.y, item.x, item.y) < player.radius + item.radius) {
        item.collected = true;
        if (item.type === 'energy') {
          player.energy = Math.min(player.maxEnergy, player.energy + item.amount);
          game.score += 100;
          game.energyCollectedCount += 1;
          SoundFX.pickupEnergy();
          spawnParticles(item.x, item.y, '#00f3ff', 14, 130);
          spawnFloatingText(item.x, item.y - 16, `+${item.amount} ENERGY`, '#00f3ff');
        } else {
          player.hp = Math.min(player.maxHp, player.hp + item.amount);
          game.score += 75;
          SoundFX.pickupRepair();
          spawnParticles(item.x, item.y, '#00ffaa', 14, 130);
          spawnFloatingText(item.x, item.y - 16, `+${item.amount} HP`, '#00ffaa');
        }
      }
    }
  }

  /** Handles [E] interaction with environmental switches and the Main Control System */
  function updateInteractions() {
    if (!interactPressed) return;

    // Check nearby switches
    for (const sw of switches) {
      if (!sw.activated && dist(player.x, player.y, sw.x, sw.y) <= 58) {
        sw.activated = true;
        game.switchesActivatedCount += 1;
        game.score += 250;
        SoundFX.switchOn();
        spawnParticles(sw.x, sw.y, '#00ffaa', 18, 150);
        spawnFloatingText(sw.x, sw.y - 24, 'SWITCH ACTIVATED!', '#00ffaa');
        if (sw.onActivate) sw.onActivate();
        updateObjectiveText();
        return;
      }
    }

    // Check Control System interaction
    if (!controlCore.disabled && dist(player.x, player.y, controlCore.x, controlCore.y) <= 72) {
      if (controlCore.locked) {
        spawnFloatingText(controlCore.x, controlCore.y - 36, 'UNLOCK SWITCHES FIRST!', '#ff2a5f');
        return;
      }
      controlCore.disabled = true;
      spawnParticles(controlCore.x, controlCore.y, '#00f3ff', 32, 220);
      triggerFlash('#00ffaa', 0.35);

      if (game.level === 1) {
        completeLevel1();
      } else {
        winGame();
      }
    }
  }

  function updateFX(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 28 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    for (let i = afterimages.length - 1; i >= 0; i--) {
      afterimages[i].life -= dt;
      if (afterimages[i].life <= 0) afterimages.splice(i, 1);
    }
  }

  // ==================== HUD & SCREEN MANAGEMENT ====================
  function updateObjectiveText() {
    if (game.level === 1) {
      const swDone = switches.every(s => s.activated);
      objectiveTextEl.textContent = swDone
        ? 'Barrier Down! Reach Control Core [E]'
        : 'Flip Override Switch [E] -> Disable Core';
    } else {
      const done = switches.filter(s => s.activated).length;
      const total = switches.length;
      objectiveTextEl.textContent = game.controlRoomUnlocked
        ? 'Control Room Open! Disable Core [E]'
        : `Activate Switches (${done}/${total}) to Open Core`;
    }
  }

  function syncHUD() {
    if (!player) return;
    const hpPct = (player.hp / player.maxHp) * 100;
    hpBarEl.style.width = `${hpPct}%`;
    hpBarEl.classList.toggle('healthy', hpPct > 40);
    hpValueEl.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    const enPct = (player.energy / player.maxEnergy) * 100;
    energyBarEl.style.width = `${enPct}%`;
    energyBarEl.classList.toggle('low', enPct <= 25);
    energyValueEl.textContent = `${Math.ceil(player.energy)} / ${player.maxEnergy}`;

    levelBadgeEl.textContent = game.level === 1
      ? 'LEVEL 1: STARTER SURVIVAL'
      : 'LEVEL 2: ADVANCED SURVIVAL';

    timerValueEl.textContent = formatTime(game.timeLeft);
    timerValueEl.classList.toggle('urgent', game.timeLeft <= 15);
    scoreValueEl.textContent = game.score;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function showScreen(screenKey) {
    Object.entries(screens).forEach(([key, el]) => {
      if (el) el.classList.toggle('active', key === screenKey);
    });
    const inGame = game.state === STATES.PLAYING || game.state === STATES.PAUSED;
    hudEl.classList.toggle('hidden', !inGame);
  }

  // ==================== RENDERING ====================
  function render(nowMs) {
    ctx.save();

    if (game.screenShake > 0.2) {
      const sx = (Math.random() - 0.5) * game.screenShake;
      const sy = (Math.random() - 0.5) * game.screenShake;
      ctx.translate(sx, sy);
    }

    drawLabBackground(nowMs);

    if (game.state !== STATES.MENU) {
      drawObstacles();
      drawControlDoors(nowMs);
      drawControlCore(nowMs);
      drawSwitches(nowMs);
      drawCollectibles(nowMs);
      drawLasers(nowMs);
      drawTurrets();
      drawProjectiles();
      drawEnemies();
      drawAfterimages();
      drawPlayer();
      drawParticles();
      drawGuidedInstructions();
      drawInteractionPrompts();
      drawFloatingTexts();
    }

    if (game.flashAlpha > 0.01) {
      ctx.fillStyle = game.flashColor;
      ctx.globalAlpha = game.flashAlpha;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  function drawLabBackground(nowMs) {
    // Deep cyber-lab floor
    const bgGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, 80, ARENA_W * 0.5, ARENA_H * 0.5, 700);
    bgGrad.addColorStop(0, '#0f1630');
    bgGrad.addColorStop(1, '#060916');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Subtle sci-fi floor grid
    ctx.strokeStyle = 'rgba(0, 243, 255, 0.065)';
    ctx.lineWidth = 1;
    const gridSize = 44;
    ctx.beginPath();
    for (let x = WALL_PAD; x <= ARENA_W - WALL_PAD; x += gridSize) {
      ctx.moveTo(x, WALL_PAD);
      ctx.lineTo(x, ARENA_H - WALL_PAD);
    }
    for (let y = WALL_PAD; y <= ARENA_H - WALL_PAD; y += gridSize) {
      ctx.moveTo(WALL_PAD, y);
      ctx.lineTo(ARENA_W - WALL_PAD, y);
    }
    ctx.stroke();

    // Control Room floor zone highlight in Level 2
    if (game.level === 2) {
      ctx.fillStyle = game.controlRoomUnlocked
        ? 'rgba(0, 255, 170, 0.06)'
        : 'rgba(255, 42, 95, 0.06)';
      ctx.fillRect(845, 185, 235, 270);
      ctx.font = '700 11px Segoe UI';
      ctx.fillStyle = game.controlRoomUnlocked ? 'rgba(0, 255, 170, 0.55)' : 'rgba(255, 42, 95, 0.6)';
      ctx.textAlign = 'center';
      ctx.fillText(game.controlRoomUnlocked ? 'CONTROL ROOM // UNLOCKED' : 'CONTROL ROOM // LOCKED', 962, 212);
    }

    // Outer containment boundary frame
    ctx.strokeStyle = 'rgba(0, 243, 255, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(WALL_PAD, WALL_PAD, ARENA_W - WALL_PAD * 2, ARENA_H - WALL_PAD * 2);

    // Corner warning accents
    const pulse = 0.45 + 0.3 * Math.sin(nowMs * 0.004);
    ctx.fillStyle = `rgba(184, 41, 255, ${pulse})`;
    const corners = [
      [WALL_PAD, WALL_PAD],
      [ARENA_W - WALL_PAD - 12, WALL_PAD],
      [WALL_PAD, ARENA_H - WALL_PAD - 12],
      [ARENA_W - WALL_PAD - 12, ARENA_H - WALL_PAD - 12]
    ];
    corners.forEach(([cx, cy]) => ctx.fillRect(cx, cy, 12, 12));
  }

  function drawObstacles() {
    for (const r of obstacles) {
      ctx.fillStyle = '#121b33';
      ctx.fillRect(r.x, r.y, r.w, r.h);

      ctx.strokeStyle = '#33528a';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      // Neon purple top/left accent
      ctx.fillStyle = 'rgba(184, 41, 255, 0.35)';
      ctx.fillRect(r.x + 3, r.y + 3, r.w - 6, 4);

      if (r.w >= 46 && r.h >= 75) {
        ctx.save();
        ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.font = '700 10px Segoe UI';
        ctx.fillStyle = 'rgba(141, 164, 200, 0.65)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(r.label, 0, 0);
        ctx.restore();
      }
    }
  }

  function drawControlDoors(nowMs) {
    for (const d of controlDoors) {
      if (!d.locked) continue;
      const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.008);
      ctx.fillStyle = `rgba(255, 42, 95, ${0.28 * pulse})`;
      ctx.fillRect(d.x, d.y, d.w, d.h);

      ctx.strokeStyle = '#ff2a5f';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(d.x, d.y, d.w, d.h);

      // Laser bars across locked door
      ctx.strokeStyle = `rgba(255, 130, 160, ${pulse})`;
      ctx.beginPath();
      for (let y = d.y + 12; y < d.y + d.h; y += 18) {
        ctx.moveTo(d.x, y);
        ctx.lineTo(d.x + d.w, y);
      }
      ctx.stroke();
    }
  }

  function drawControlCore(nowMs) {
    if (!controlCore) return;
    const pulse = 1 + 0.06 * Math.sin(nowMs * 0.006);
    const size = 86 * pulse;
    const img = controlCore.disabled ? sprites.controlCoreDisabled : sprites.controlCore;

    ctx.save();
    ctx.translate(controlCore.x, controlCore.y);

    // Outer halo
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.strokeStyle = controlCore.disabled ? 'rgba(0, 255, 170, 0.5)' : 'rgba(184, 41, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (img && img.ready) {
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
    } else {
      ctx.fillStyle = controlCore.disabled ? '#00ffaa' : '#ff2a5f';
      ctx.beginPath();
      ctx.arc(0, 0, controlCore.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.font = '700 11px Segoe UI';
    ctx.textAlign = 'center';
    ctx.fillStyle = controlCore.disabled ? '#00ffaa' : '#e0aaff';
    ctx.fillText(controlCore.disabled ? 'CORE DISABLED' : 'CONTROL SYSTEM', controlCore.x, controlCore.y + 52);
  }

  function drawSwitches(nowMs) {
    for (const sw of switches) {
      const img = sw.activated ? sprites.switchOn : sprites.switchOff;
      const size = 48;

      ctx.save();
      ctx.translate(sw.x, sw.y);
      if (!sw.activated) {
        const ring = 26 + Math.sin(nowMs * 0.006) * 3;
        ctx.strokeStyle = 'rgba(184, 41, 255, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, ring, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (img && img.ready) {
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
      } else {
        ctx.fillStyle = sw.activated ? '#00ffaa' : '#b829ff';
        ctx.fillRect(-16, -16, 32, 32);
      }
      ctx.restore();

      ctx.font = '700 10px Segoe UI';
      ctx.textAlign = 'center';
      ctx.fillStyle = sw.activated ? '#00ffaa' : '#d4aaff';
      ctx.fillText(sw.activated ? 'ACTIVE' : 'SWITCH', sw.x, sw.y + 34);
    }
  }

  function drawCollectibles(nowMs) {
    for (const item of collectibles) {
      if (item.collected) continue;
      const bobY = Math.sin(item.bobPhase) * 3.5;
      const glowPulse = 0.35 + 0.2 * Math.sin(nowMs * 0.007 + item.bobPhase);
      const isEnergy = item.type === 'energy';
      const img = isEnergy ? sprites.energyCell : sprites.repairKit;

      ctx.save();
      ctx.translate(item.x, item.y + bobY);

      ctx.fillStyle = isEnergy
        ? `rgba(0, 243, 255, ${glowPulse})`
        : `rgba(0, 255, 170, ${glowPulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();

      if (img && img.ready) {
        ctx.drawImage(img, -19, -19, 38, 38);
      } else {
        ctx.fillStyle = isEnergy ? '#00f3ff' : '#00ffaa';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawLasers(nowMs) {
    for (const laser of lasers) {
      // Emitter nodes
      ctx.fillStyle = '#2c1836';
      ctx.strokeStyle = laser.active ? '#ff2a5f' : '#3a4b68';
      ctx.lineWidth = 2;
      [[laser.x1, laser.y1], [laser.x2, laser.y2]].forEach(([ex, ey]) => {
        ctx.beginPath();
        ctx.arc(ex, ey, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      if (!laser.active) {
        // Faint dashed offline guide
        ctx.save();
        ctx.setLineDash([6, 8]);
        ctx.strokeStyle = 'rgba(0, 243, 255, 0.18)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(laser.x1, laser.y1);
        ctx.lineTo(laser.x2, laser.y2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const flicker = 0.78 + 0.22 * Math.sin(nowMs * 0.025);

      // Outer neon glow
      ctx.strokeStyle = `rgba(255, 42, 95, ${0.42 * flicker})`;
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(laser.x1, laser.y1);
      ctx.lineTo(laser.x2, laser.y2);
      ctx.stroke();

      // Inner core beam
      ctx.strokeStyle = '#ff6b8f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(laser.x1, laser.y1);
      ctx.lineTo(laser.x2, laser.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(laser.x1, laser.y1);
      ctx.lineTo(laser.x2, laser.y2);
      ctx.stroke();
    }
  }

  function drawTurrets() {
    for (const t of turrets) {
      // Sight telegraph right before firing
      const d = dist(t.x, t.y, player.x, player.y);
      if (d <= t.range && t.cooldown <= t.telegraphTime && hasLineOfSight(t.x, t.y, player.x, player.y)) {
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(255, 42, 95, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(player.x, player.y);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(t.x, t.y);
      if (sprites.turretBase && sprites.turretBase.ready) {
        ctx.drawImage(sprites.turretBase, -24, -24, 48, 48);
      } else {
        ctx.fillStyle = '#251a38';
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.rotate(t.angle);
      if (sprites.turretBarrel && sprites.turretBarrel.ready) {
        ctx.drawImage(sprites.turretBarrel, -24, -24, 48, 48);
      } else {
        ctx.fillStyle = '#ff2a5f';
        ctx.fillRect(0, -4, 24, 8);
      }
      ctx.restore();
    }
  }

  function drawProjectiles() {
    for (const p of projectiles) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 42, 95, 0.45)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ff4778';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawEnemies() {
    for (const e of enemies) {
      const hover = Math.sin(e.bobPhase) * 2.5;
      const img = e.type === 'hunter' ? sprites.hunter : sprites.patrol;

      ctx.save();
      ctx.translate(e.x, e.y + hover);

      // Alert ring for Hunter Bots
      if (e.alerted) {
        ctx.strokeStyle = 'rgba(255, 42, 95, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.rotate(e.angle);
      if (img && img.ready) {
        ctx.drawImage(img, -25, -25, 50, 50);
      } else {
        ctx.fillStyle = e.type === 'hunter' ? '#ff2a5f' : '#b829ff';
        ctx.beginPath();
        ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawAfterimages() {
    for (const ai of afterimages) {
      ctx.save();
      ctx.globalAlpha = (ai.life / 0.22) * 0.45;
      ctx.translate(ai.x, ai.y);
      ctx.rotate(ai.angle);
      if (sprites.player && sprites.player.ready) {
        ctx.drawImage(sprites.player, -24, -24, 48, 48);
      } else {
        ctx.fillStyle = '#00f3ff';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawPlayer() {
    if (!player) return;
    // Invulnerability blink
    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer * 18) % 2 === 0) return;

    const bob = Math.sin(player.bobPhase) * 1.8;
    ctx.save();
    ctx.translate(player.x, player.y + bob);

    // Subtle neon cyan player aura
    ctx.fillStyle = 'rgba(0, 243, 255, 0.14)';
    ctx.beginPath();
    ctx.arc(0, 0, player.radius + 7, 0, Math.PI * 2);
    ctx.fill();

    // Dash cooldown recharge arc around player
    if (player.dashCooldown > 0) {
      const progress = 1 - Math.min(1, player.dashCooldown / 0.72);
      ctx.strokeStyle = 'rgba(0, 243, 255, 0.65)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, player.radius + 10, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(player.angle);
    if (sprites.player && sprites.player.ready) {
      ctx.drawImage(sprites.player, -25, -25, 50, 50);
    } else {
      ctx.fillStyle = '#00f3ff';
      ctx.beginPath();
      ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Renders helpful beginner-friendly instructions on Level 1 */
  function drawGuidedInstructions() {
    if (game.level !== 1) return;

    const swDone = switches.every(s => s.activated);
    let hint = '';
    if (game.elapsedInLevel < 8) {
      hint = 'GUIDE: Move with [WASD / ARROWS]  •  Press [SPACE] to Dash through hazards';
    } else if (!swDone) {
      hint = 'GUIDE: Collect Energy Cells & press [E] near the Security Switch to lower the barrier';
    } else {
      hint = 'GUIDE: Barrier disabled! Reach the Control System on the right and press [E]';
    }

    ctx.save();
    ctx.font = '700 13px Segoe UI';
    const textW = ctx.measureText(hint).width;
    const boxW = textW + 34;
    const boxX = (ARENA_W - boxW) / 2;
    const boxY = ARENA_H - 54;

    ctx.fillStyle = 'rgba(7, 13, 28, 0.85)';
    ctx.strokeStyle = 'rgba(0, 243, 255, 0.5)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, boxX, boxY, boxW, 30, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#eaf6ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hint, ARENA_W / 2, boxY + 15);
    ctx.restore();
  }

  /** Renders floating [E] prompts when player stands near switches or the Control Core */
  function drawInteractionPrompts() {
    if (!player) return;

    for (const sw of switches) {
      if (!sw.activated && dist(player.x, player.y, sw.x, sw.y) <= 58) {
        drawPromptPill(sw.x, sw.y - 36, '[E] ACTIVATE SWITCH', '#00f3ff');
      }
    }

    if (controlCore && !controlCore.disabled && dist(player.x, player.y, controlCore.x, controlCore.y) <= 72) {
      if (controlCore.locked) {
        drawPromptPill(controlCore.x, controlCore.y - 52, 'LOCKED: ACTIVATE ALL SWITCHES', '#ff2a5f');
      } else {
        drawPromptPill(controlCore.x, controlCore.y - 52, '[E] DISABLE CONTROL SYSTEM', '#00ffaa');
      }
    }
  }

  function drawPromptPill(x, y, label, color) {
    ctx.save();
    ctx.font = '800 11px Segoe UI';
    const w = ctx.measureText(label).width + 20;
    const px = clamp(x - w / 2, WALL_PAD + 6, ARENA_W - WALL_PAD - w - 6);
    ctx.fillStyle = 'rgba(5, 10, 24, 0.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    roundRect(ctx, px, y - 12, w, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + w / 2, y);
    ctx.restore();
  }

  function drawFloatingTexts() {
    for (const ft of floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = '800 13px Segoe UI';
      ctx.textAlign = 'center';
      ctx.fillStyle = ft.color;
      ctx.shadowColor = ft.color;
      ctx.shadowBlur = 8;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ==================== FLOW & UI CONTROLS ====================
  function startNewGame() {
    SoundFX.init();
    clearTransientInputs();
    game.score = 0;
    game.totalScoreBeforeLevel = 0;
    loadLevel(1);
    game.state = STATES.PLAYING;
    showScreen(null);
  }

  function startLevel2() {
    SoundFX.init();
    clearTransientInputs();
    game.totalScoreBeforeLevel = game.score;
    loadLevel(2);
    game.state = STATES.PLAYING;
    showScreen(null);
  }

  function restartCurrentLevel() {
    SoundFX.init();
    clearTransientInputs();
    game.score = game.totalScoreBeforeLevel;
    loadLevel(game.level);
    game.state = STATES.PLAYING;
    showScreen(null);
  }

  function handlePauseHotkey() {
    if (game.state === STATES.PLAYING) {
      clearTransientInputs();
      game.state = STATES.PAUSED;
      showScreen('PAUSED');
    } else if (game.state === STATES.PAUSED) {
      clearTransientInputs();
      game.state = STATES.PLAYING;
      showScreen(null);
    }
  }

  function toggleSound() {
    SoundFX.enabled = !SoundFX.enabled;
    soundToggleBtn.textContent = SoundFX.enabled ? '🔊' : '🔇';
  }

  function goToMainMenu() {
    clearTransientInputs();
    game.state = STATES.MENU;
    showScreen('MENU');
  }

  // Button event bindings
  document.getElementById('startGameBtn').addEventListener('click', startNewGame);
  document.getElementById('nextLevelBtn').addEventListener('click', startLevel2);
  document.getElementById('resumeBtn').addEventListener('click', handlePauseHotkey);
  document.getElementById('restartPauseBtn').addEventListener('click', restartCurrentLevel);
  document.getElementById('retryBtn').addEventListener('click', restartCurrentLevel);
  document.getElementById('playAgainBtn').addEventListener('click', startNewGame);

  document.getElementById('l1MenuBtn').addEventListener('click', goToMainMenu);
  document.getElementById('pauseMenuBtn').addEventListener('click', goToMainMenu);
  document.getElementById('winMenuBtn').addEventListener('click', goToMainMenu);
  document.getElementById('goMenuBtn').addEventListener('click', goToMainMenu);

  pauseBtn.addEventListener('click', handlePauseHotkey);
  soundToggleBtn.addEventListener('click', toggleSound);

  // ==================== MAIN ANIMATION LOOP ====================
  function loop(timestamp) {
    if (!game.lastFrameTime) game.lastFrameTime = timestamp;
    const dt = Math.min(0.05, (timestamp - game.lastFrameTime) / 1000);
    game.lastFrameTime = timestamp;

    update(dt);
    render(timestamp);

    requestAnimationFrame(loop);
  }

  // Boot the game
  loadSprites();
  showScreen('MENU');
  requestAnimationFrame(loop);
})();
