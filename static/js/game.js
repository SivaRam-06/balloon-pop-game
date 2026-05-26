(() => {
  const qs = (s) => document.querySelector(s);

  const gameArea = qs("#gameArea");
  const balloonLayer = qs("#balloonLayer");
  const particleLayer = qs("#particleLayer");
  const timeProgress = qs("#timeProgress");

  const welcomeScreen = qs("#welcomeScreen");
  const pausedOverlay = qs("#pausedOverlay");
  const gameOverScreen = qs("#gameOverScreen");

  const startBtn = qs("#startBtn");
  const pauseBtn = qs("#pauseBtn");
  const resumeBtn = qs("#resumeBtn");
  const restartBtnFromPause = qs("#restartBtnFromPause");
  const restartBtn = qs("#restartBtn");
  const backToWelcomeBtn = qs("#backToWelcomeBtn");

  const scoreEl = qs("#score");
  const bestScoreEl = qs("#bestScore");
  const finalScoreEl = qs("#finalScore");
  const finalBestEl = qs("#finalBest");

  const timeLeftEl = qs("#timeLeft");
  const welcomeTimeEl = qs("#welcomeTime");
  const welcomeBestEl = qs("#welcomeBest");

  const leaderboardList = qs("#leaderboardList");
  const leaderboardListOver = qs("#leaderboardListOver");

  const themeToggle = qs("#themeToggle");
  const themeToggleText = qs("#themeToggleText");
  const soundToggle = qs("#soundToggle");
  const soundToggleText = qs("#soundToggleText");

  // UI helpers
  function setText(el, val) {
    if (!el) return;
    el.textContent = String(val);
  }

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function formatShortTime(ts) {
    if (!ts) return "";
    try {
      const d = new Date(ts * 1000);
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function buildLeaderboardItem(idx, row) {
    const li = document.createElement("li");
    li.className = "lbRow";

    const left = document.createElement("div");
    left.style.display = "flex";
    left.style.alignItems = "baseline";
    left.style.gap = "10px";

    const k = document.createElement("div");
    k.className = "lbIdx";
    k.textContent = `#${idx + 1}`;

    const s = document.createElement("div");
    s.className = "lbScore";
    s.textContent = row.score;

    left.appendChild(k);
    left.appendChild(s);

    const ts = document.createElement("div");
    ts.className = "lbTs";
    ts.textContent = formatShortTime(row.ts);

    li.appendChild(left);
    li.appendChild(ts);
    return li;
  }

  async function fetchLeaderboard() {
    try {
      const res = await fetch("/api/leaderboard", { headers: { "Accept": "application/json" } });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  function renderLeaderboard(listEl, topRows) {
    if (!listEl) return;
    listEl.innerHTML = "";
    (topRows || []).forEach((row, idx) => {
      listEl.appendChild(buildLeaderboardItem(idx, row));
    });
    if (!topRows || topRows.length === 0) {
      const li = document.createElement("li");
      li.className = "lbRow";
      li.style.justifyContent = "center";
      li.style.color = "var(--muted)";
      li.textContent = "No scores yet. Pop a balloon!";
      listEl.appendChild(li);
    }
  }

  async function refreshLeaderboard() {
    const data = await fetchLeaderboard();
    if (!data) return;
    const best = data.best ?? 0;
    setText(bestScoreEl, best);
    setText(welcomeBestEl, best);
    renderLeaderboard(leaderboardList, data.top || []);
    renderLeaderboard(leaderboardListOver, data.top || []);
  }

  // Theme
  function applyTheme(theme) {
    document.body.classList.toggle("light", theme === "light");
    const label = theme === "light" ? "Light" : "Dark";
    setText(themeToggleText, label);
    localStorage.setItem("bpg_theme", theme);
  }

  function initTheme() {
    const saved = localStorage.getItem("bpg_theme");
    if (saved === "light" || saved === "dark") {
      applyTheme(saved);
      return;
    }
    // Default: dark
    applyTheme("dark");
  }

  // Sound
  function applySoundUI() {
    const on = localStorage.getItem("bpg_sound") !== "0";
    setText(soundToggleText, on ? "Sound" : "Muted");
    soundToggle.setAttribute("aria-pressed", on ? "true" : "false");
    if (window.BPGAudio) window.BPGAudio.setSound(on);
  }

  function applyMusicFromSound() {
    const musicOn = localStorage.getItem("bpg_music") === "1";
    if (window.BPGAudio) window.BPGAudio.setMusic(musicOn);
  }

  function initAudioControls() {
    applySoundUI();
    applyMusicFromSound();
  }

  // Game engine
  const config = {
    durationSec: 60,
    baseCount: 7,
    maxExtraCount: 12, // additional up to ~20
    maxBalloons: 24,
    baseSpeed: 80, // px/sec at difficulty=0
    maxSpeed: 260, // px/sec at difficulty=1
    spawnPaddingTries: 14,
    minDistanceFactor: 0.7,
    timeBonusOnSlowPop: 4,
    comboWindowMs: 950,
    comboStep: 0.18, // extra multiplier per combo level
    bombDeduct: 6,
    bombGameOver: true
  };

  const balloons = [];
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  // Map key letter -> balloon object for fast keyboard popping.
  const letterToBalloon = new Map();
  const usedLetters = new Set();
  let rafId = 0;
  let running = false;
  let paused = false;
  let lastTs = 0;
  let score = 0;
  let timeLeftMs = config.durationSec * 1000;
  let combo = 0;
  let lastPopAt = 0;
  let bestScore = 0;

  function allocateKeyLetter() {
    for (const ch of alphabet) {
      if (!usedLetters.has(ch)) return ch;
    }
    return null;
  }

  function getGameBounds() {
    const rect = gameArea.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function hueColor(h) {
    // Returns CSS gradient-friendly colors.
    const c1 = `hsla(${h}, 95%, 62%, 1)`;
    const c2 = `hsla(${(h + 45) % 360}, 95%, 60%, 1)`;
    const glow = `hsla(${h}, 95%, 60%, .40)`;
    return { c1, c2, glow };
  }

  function balloonSizeForType(type) {
    if (type === "bomb") return rand(28, 46);
    if (type === "bonus") return rand(30, 50);
    if (type === "slow") return rand(30, 52);
    return rand(26, 44);
  }

  function shouldSpawnSpecial(difficulty01) {
    // As difficulty increases, special rates slightly increase.
    const bonusRate = 0.10 + 0.08 * difficulty01; // 10-18%
    const slowRate = 0.06 + 0.05 * difficulty01;
    const bombRate = 0.045 + 0.05 * difficulty01;
    const r = Math.random();
    if (r < bombRate) return "bomb";
    if (r < bombRate + bonusRate) return "bonus";
    if (r < bombRate + bonusRate + slowRate) return "slow";
    return "normal";
  }

  function createBalloon(type, x, y, difficulty01, sizeOverride, keyLetter) {
    // size is determined by the spawner to keep overlap logic consistent
    const size = sizeOverride ?? balloonSizeForType(type);
    const el = document.createElement("div");
    el.className = "balloon";
    el.style.setProperty("--size", `${size}px`);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const hue = type === "bomb" ? 350 : type === "bonus" ? 48 : type === "slow" ? 190 : rand(0, 360);
    const { c1, c2, glow } = hueColor(hue);

    el.style.background = `radial-gradient(circle at 35% 30%, rgba(255,255,255,.75), transparent 38%),
      linear-gradient(180deg, ${c1}, ${c2})`;
    el.style.boxShadow = `0 0 18px ${glow}, 0 18px 50px rgba(0,0,0,.25)`;

    const ring = document.createElement("div");
    ring.className = "balloon__ring";
    ring.style.background = `radial-gradient(circle at 50% 25%, rgba(255,255,255,.25), transparent 55%)`;
    el.appendChild(ring);

    const badge = document.createElement("div");
    badge.className = "balloon__badge";
    // Always show the assigned keyboard letter.
    badge.textContent = keyLetter;
    badge.style.color = "rgba(255,255,255,.95)";
    el.appendChild(badge);

    // Physics state
    const speedMul = (config.baseSpeed + (config.maxSpeed - config.baseSpeed) * difficulty01) / config.baseSpeed;
    const baseSpeed = config.baseSpeed * speedMul;
    const vy = -rand(0.35, 0.85) * baseSpeed;
    const vx = rand(-0.6, 0.6) * baseSpeed;

    const pattern = Math.floor(rand(0, 3)); // 0 drift, 1 zigzag, 2 orbit-ish
    const phase = rand(0, Math.PI * 2);
    const amp = rand(0.08, 0.22) * baseSpeed;

    let slowMul = 1;
    if (type === "slow") slowMul = 0.55;
    if (type === "bomb") slowMul = 1.25;

    const radius = size * 0.55;

    const balloon = {
      type,
      el,
      x,
      y,
      vx,
      vy,
      pattern,
      phase,
      amp,
      radius,
      size,
      slowMul,
      keyLetter: keyLetter || "",
      alive: true
    };

    balloons.push(balloon);
    if (balloon.keyLetter) {
      usedLetters.add(balloon.keyLetter);
      letterToBalloon.set(balloon.keyLetter, balloon);
    }
    balloonLayer.appendChild(el);

    el.addEventListener("click", () => {
      if (!balloon.alive || paused || !running) return;
      popBalloon(balloon);
    });

    return balloon;
  }

  function spawnBalloonsUntilTarget(difficulty01) {
    const target = clamp(
      Math.round(config.baseCount + config.maxExtraCount * difficulty01),
      3,
      config.maxBalloons
    );

    const bounds = getGameBounds();
    let tries = 0;
    while (running && balloons.length < target && tries < config.spawnPaddingTries * 3) {
      tries++;

      const keyLetter = allocateKeyLetter();
      if (!keyLetter) break; // no free letters left (shouldn't happen with current maxBalloons)

      const type = shouldSpawnSpecial(difficulty01);
      const size = balloonSizeForType(type);
      const radius = size * 0.55;

      const padX = radius + 10;
      const padY = radius + 10;
      const x = rand(padX, bounds.width - padX);
      const y = rand(bounds.height - padY, bounds.height - padY); // start near bottom-ish
      // Let them appear across height slightly:
      const y2 = rand(bounds.height * 0.35, bounds.height - padY);
      const yy = Math.max(y2, padY);

      // Simple overlap avoidance
      let ok = true;
      const minDist = radius + radius * config.minDistanceFactor;
      for (let i = 0; i < Math.min(10, balloons.length); i++) {
        const b = balloons[i];
        if (!b.alive) continue;
        const dx = b.x - x;
        const dy = b.y - yy;
        if (dx * dx + dy * dy < minDist * minDist) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      createBalloon(type, x, yy, difficulty01, size, keyLetter);
    }
  }

  function spawnParticleBurst(cx, cy, hueBase) {
    const count = Math.floor(rand(14, 22));
    for (let i = 0; i < count; i++) {
      const p = document.createElement("div");
      p.className = "particle";
      const angle = rand(-Math.PI, Math.PI);
      const dist = rand(20, 90);
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - rand(6, 16);

      p.style.setProperty("--dx", `${dx}px`);
      p.style.setProperty("--dy", `${dy}px`);
      p.style.setProperty("--hue", `${(hueBase + rand(-30, 30) + 360) % 360}`);
      p.style.left = `${cx}px`;
      p.style.top = `${cy}px`;
      particleLayer.appendChild(p);
      // Cleanup after animation
      p.addEventListener("animationend", () => p.remove(), { once: true });
    }
  }

  function showFloatText(x, y, text, colorHue = 200) {
    const el = document.createElement("div");
    el.className = "floatText";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = `hsl(${colorHue}, 95%, 70%)`;
    el.textContent = text;
    balloonLayer.appendChild(el);
    el.addEventListener("animationend", () => el.remove(), { once: true });
  }

  function difficulty01FromElapsed(elapsedMs) {
    return clamp(elapsedMs / (config.durationSec * 1000), 0, 1);
  }

  function popBalloon(balloon) {
    balloon.alive = false;
    if (balloon.keyLetter) {
      usedLetters.delete(balloon.keyLetter);
      letterToBalloon.delete(balloon.keyLetter);
    }
    const idx = balloons.indexOf(balloon);
    if (idx !== -1) balloons.splice(idx, 1);

    const rect = gameArea.getBoundingClientRect();
    const cx = balloon.x;
    const cy = balloon.y;

    // Visual pop
    balloon.el.classList.add("popped");

    // Particle effect
    const hueBase =
      balloon.type === "bomb" ? 350 : balloon.type === "bonus" ? 48 : balloon.type === "slow" ? 190 : 200;
    spawnParticleBurst(cx, cy, hueBase);

    // Sound
    if (window.BPGAudio) window.BPGAudio.playPop(balloon.type);

    // Score + combo
    const tNow = performance.now();
    const within = tNow - lastPopAt <= config.comboWindowMs;
    combo = within ? combo + 1 : 1;
    lastPopAt = tNow;

    let base = 1;
    let timeBonus = 0;
    let bomb = false;

    if (balloon.type === "bonus") {
      base = 5;
    } else if (balloon.type === "slow") {
      base = 3;
      timeBonus = config.timeBonusOnSlowPop * 1000;
    } else if (balloon.type === "bomb") {
      base = 0;
      bomb = config.bombGameOver;
    }

    // Combo multiplier
    const comboMult = 1 + (combo - 1) * config.comboStep;
    let delta = Math.round(base * comboMult);

    if (balloon.type === "bomb") {
      delta = -(config.bombDeduct);
    }

    // Update score display immediately
    score = Math.max(0, score + delta);

    setText(scoreEl, score);
    if (combo > 1 && balloon.type !== "bomb") {
      showFloatText(cx, cy, `Combo x${combo}`, 210);
    }

    if (balloon.type === "slow" && timeBonus > 0) {
      timeLeftMs = clamp(timeLeftMs + timeBonus, 0, config.durationSec * 1000);
      pulseTimer();
    }

    // Remove balloon DOM later for animation
    balloon.el.addEventListener(
      "animationend",
      () => {
        balloon.el.remove();
      },
      { once: true }
    );

    if (bomb) {
      // Shake + game over.
      gameArea.classList.add("shake");
      window.setTimeout(() => gameArea.classList.remove("shake"), 260);
      endGame(true);
    }
  }

  function pulseTimer() {
    // Small visual pulse by scaling progress.
    timeProgress.animate(
      [
        { transform: "scaleX(1)" },
        { transform: "scaleX(1.04)" },
        { transform: "scaleX(1)" }
      ],
      { duration: 240, easing: "ease-out" }
    );
  }

  function updateTimerUI() {
    const leftSec = Math.ceil(timeLeftMs / 1000);
    setText(timeLeftEl, leftSec);
    setText(welcomeTimeEl, config.durationSec);

    const p = clamp(timeLeftMs / (config.durationSec * 1000), 0, 1);
    // Transform X to represent remaining
    timeProgress.style.transform = `scaleX(${p})`;
  }

  function clearBalloons() {
    balloons.length = 0;
    usedLetters.clear();
    letterToBalloon.clear();
    // Remove anything left in the DOM (balloons still animating, combo texts, etc.).
    balloonLayer.innerHTML = "";
    particleLayer.innerHTML = "";
  }

  function resetState() {
    clearBalloons();
    score = 0;
    combo = 0;
    lastPopAt = 0;
    timeLeftMs = config.durationSec * 1000;
    setText(scoreEl, 0);
    setText(timeLeftEl, config.durationSec);
    updateTimerUI();
  }

  async function submitScore(finalScore) {
    try {
      const res = await fetch("/api/submit_score", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ score: finalScore })
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function endGame(fromBomb = false) {
    if (!running) return;
    running = false;
    paused = false;

    pausedOverlay.classList.add("hidden");

    // Cleanup animation while keeping final screen.
    cancelAnimationFrame(rafId);
    rafId = 0;

    gameOverScreen.classList.remove("hidden");
    welcomeScreen.classList.remove("active");
    gameOverScreen.classList.add("active");
    // Ensure overlay hidden

    setText(finalScoreEl, score);

    // Update best + leaderboard
    const payload = await submitScore(score);
    const data = await fetchLeaderboard();
    const b = (payload && payload.best) || (data && data.best) || bestScore || 0;
    bestScore = b;

    setText(finalBestEl, b);
    setText(bestScoreEl, b);

    if (data && data.top) {
      renderLeaderboard(leaderboardList, data.top);
      renderLeaderboard(leaderboardListOver, data.top);
    }

    // For bomb, show a small hint (score already deducted).
    if (fromBomb) {
      showFloatText(gameArea.clientWidth / 2, gameArea.clientHeight * 0.2, "BOMB! Game Over", 350);
    }

    pauseBtn.hidden = true;
  }

  function setPaused(on) {
    if (!running) return;
    paused = !!on;
    if (paused) {
      pausedOverlay.classList.remove("hidden");
    } else {
      pausedOverlay.classList.add("hidden");
      // Refresh lastTs so time doesn't jump.
      lastTs = performance.now();
    }
  }

  function computeDifficulty01(elapsedMs) {
    return clamp(elapsedMs / (config.durationSec * 1000), 0, 1);
  }

  function animate(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(animate);

    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000); // cap dt to avoid teleport
    lastTs = ts;

    if (paused) return;

    timeLeftMs = Math.max(0, timeLeftMs - dt * 1000);
    updateTimerUI();

    if (timeLeftMs <= 0) {
      endGame(false);
      return;
    }

    const difficulty01 = computeDifficulty01((config.durationSec * 1000) - timeLeftMs);
    spawnBalloonsUntilTarget(difficulty01);

    const bounds = getGameBounds();
    const width = bounds.width;
    const height = bounds.height;

    // Update all balloons
    for (const b of balloons) {
      if (!b.alive) continue;

      const speedBoost = 0.85 + 0.9 * difficulty01; // gradual speed up
      const slowEffect = b.slowMul;

      // Base drift upward + side sway
      const vy = b.vy * speedBoost * slowEffect;
      const vx = b.vx * speedBoost;

      if (b.pattern === 0) {
        // Drift: gentle sine sway
        b.x += Math.sin(ts / 550 + b.phase) * b.amp * dt + vx * dt * 0.25;
      } else if (b.pattern === 1) {
        // Zigzag: strong lateral changes
        const z = Math.sin(ts / 240 + b.phase);
        b.x += z * (b.amp * 1.2) * dt + vx * dt * 0.12;
      } else {
        // Orbit-ish: curve around its phase origin
        const angle = ts / 850 + b.phase;
        const ox = Math.cos(angle) * (b.amp * 0.7);
        b.x += (ox * dt) + vx * dt * 0.08;
      }

      // Always float upwards
      b.y += vy * dt;

      // Edge handling: wrap horizontally, bounce vertically.
      if (b.x < -b.radius) b.x = width + b.radius;
      if (b.x > width + b.radius) b.x = -b.radius;

      // When balloon rises too high, send to bottom for continuous flow.
      if (b.y < -b.radius) {
        b.y = height + b.radius;
        b.vx = rand(-0.6, 0.6) * config.baseSpeed * (0.75 + 1.0 * difficulty01);
        b.vy = -rand(0.35, 0.85) * config.baseSpeed * (0.75 + 1.0 * difficulty01);
      }

      b.el.style.left = `${b.x}px`;
      b.el.style.top = `${b.y}px`;
    }
  }

  function startGame() {
    // Start audio on first user gesture.
    if (window.BPGAudio) {
      window.BPGAudio.ensureAudio?.();
      // Allow music only when sound enabled + music toggle.
      const musicOn = localStorage.getItem("bpg_music") === "1";
      window.BPGAudio.setMusic(musicOn);
      window.BPGAudio.setSound(localStorage.getItem("bpg_sound") !== "0");
    }

    // Hide welcome, show pause button.
    welcomeScreen.classList.remove("active");
    gameOverScreen.classList.remove("active");
    gameOverScreen.classList.add("hidden");

    pauseBtn.hidden = false;
    pauseBtn.textContent = "Pause";

    resetState();
    setText(scoreEl, 0);

    // Best score is loaded from leaderboard.
    const loadedBest = Number(bestScoreEl?.textContent || 0) || 0;
    bestScore = loadedBest;

    running = true;
    paused = false;
    pausedOverlay.classList.add("hidden");

    lastTs = 0;
    rafId = requestAnimationFrame(animate);
  }

  function showWelcome() {
    running = false;
    paused = false;
    cancelAnimationFrame(rafId);
    rafId = 0;
    clearBalloons();
    pausedOverlay.classList.add("hidden");
    welcomeScreen.classList.add("active");
    gameOverScreen.classList.add("hidden");
  }

  // Controls
  startBtn.addEventListener("click", () => {
    // Sync current best and leaderboard.
    startGame();
  });

  pauseBtn.addEventListener("click", () => {
    if (!running) return;
    if (!paused) {
      pauseBtn.textContent = "Resume";
      setPaused(true);
    } else {
      pauseBtn.textContent = "Pause";
      setPaused(false);
    }
  });

  resumeBtn.addEventListener("click", () => {
    pauseBtn.textContent = "Pause";
    setPaused(false);
  });

  restartBtnFromPause.addEventListener("click", () => {
    showWelcome();
    // Also fetch latest best.
    refreshLeaderboard();
  });

  restartBtn.addEventListener("click", () => {
    showWelcome();
    // Start again immediately.
    startGame();
  });

  backToWelcomeBtn.addEventListener("click", () => {
    showWelcome();
    refreshLeaderboard();
  });

  themeToggle.addEventListener("click", () => {
    const current = document.body.classList.contains("light") ? "light" : "dark";
    applyTheme(current === "light" ? "dark" : "light");
  });

  soundToggle.addEventListener("click", () => {
    const on = localStorage.getItem("bpg_sound") !== "0";
    const next = on ? "0" : "1";
    localStorage.setItem("bpg_sound", next);
    applySoundUI();
    // Default: if muting, also stop music.
    if (window.BPGAudio) {
      if (next === "0") window.BPGAudio.setMusic(false);
      else {
        const musicOn = localStorage.getItem("bpg_music") === "1";
        window.BPGAudio.setMusic(musicOn);
      }
    }
  });

  // Double-click sound button toggles music (hidden power feature).
  soundToggle.addEventListener("dblclick", () => {
    const curr = localStorage.getItem("bpg_music") === "1";
    localStorage.setItem("bpg_music", curr ? "0" : "1");
    if (window.BPGAudio) window.BPGAudio.setMusic(!curr);
  });

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return; // avoid rapid-fire while holding a key

    // Space toggles pause (doesn't conflict with letter keys).
    if (e.key === " " && running) {
      e.preventDefault();
      if (!paused) setPaused(true);
      else setPaused(false);
      return;
    }

    // Letter popping: press the matching alphabet for the balloon.
    if (!running || paused) return;
    const k = e.key;
    if (!k || k.length !== 1) return;
    const ch = k.toUpperCase();
    if (!alphabet.includes(ch)) return;

    const balloon = letterToBalloon.get(ch);
    if (balloon && balloon.alive) {
      popBalloon(balloon);
    }
  });

  // Initial boot
  function boot() {
    initTheme();
    initAudioControls();
    // Default music behavior: if sound is enabled by default, turn music on.
    if (localStorage.getItem("bpg_sound") === null) localStorage.setItem("bpg_sound", "1");
    if (localStorage.getItem("bpg_music") === null) localStorage.setItem("bpg_music", "1");

    applySoundUI();
    applyMusicFromSound();
    // Hide pause until game starts.
    pauseBtn.hidden = true;
    pausedOverlay.classList.add("hidden");
    gameOverScreen.classList.add("hidden");

    // Load leaderboard/best score.
    refreshLeaderboard().then(() => {
      // Mirror best into welcome.
      const best = Number(bestScoreEl?.textContent || 0) || 0;
      setText(welcomeBestEl, best);
      setText(finalBestEl, best);
    });

    updateTimerUI();

    // Responsive: re-spawn target count without overlap.
    window.addEventListener("resize", () => {
      // Keep game fluid; no hard reset.
    });
  }

  boot();
})();

