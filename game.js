(() => {
  const canvas = document.querySelector("#view");
  const ctx = canvas.getContext("2d");
  const screen = document.querySelector("#screen");
  const title = document.querySelector("#screen-title");
  const copy = document.querySelector("#screen-copy");
  const button = document.querySelector("#start");
  const objective = document.querySelector("#objective");
  const tapeCount = document.querySelector("#tape-count");
  const game = document.querySelector(".game");

  const rows = [
    "###############",
    "#S....#.......#",
    "#.#.#.#.#####.#",
    "#.#...#.....#.#",
    "#.#####.###.#.#",
    "#.....#...#.#.#",
    "#####.#.#.#.#.#",
    "#.....#.#...#.#",
    "#.###.#.###.#.#",
    "#.#...#.....#.#",
    "#.#.#######.#.#",
    "#.#.........#.#",
    "#.#########.#.#",
    "#...........E.#",
    "###############"
  ];
  const map = rows.map(row => row.split(""));
  const start = { x: 1.5, y: 1.5 };
  const exit = { x: 12.5, y: 13.5 };
  const tapes = [
    { x: 10.5, y: 1.5, found: false },
    { x: 1.5, y: 13.5, found: false },
    { x: 11.5, y: 7.5, found: false }
  ];
  const player = { x: start.x, y: start.y, angle: Math.PI / 2, stamina: 1 };
  const monster = { x: 9.5, y: 11.5 };
  const keys = new Set();
  const fov = Math.PI / 3;
  let state = "title";
  let lastTime = 0;
  let elapsed = 0;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let depthBuffer = [];
  let flicker = 0;
  let audioContext;

  function resize() {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * pixelRatio);
    canvas.height = Math.floor(height * pixelRatio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    depthBuffer = new Array(Math.ceil(width / 2));
  }

  function wallAt(x, y) {
    const tile = map[Math.floor(y)]?.[Math.floor(x)];
    return tile === undefined || tile === "#";
  }

  function canMove(x, y) {
    const radius = 0.19;
    return !wallAt(x - radius, y - radius) && !wallAt(x + radius, y - radius)
      && !wallAt(x - radius, y + radius) && !wallAt(x + radius, y + radius);
  }

  function castRay(angle) {
    const rayX = Math.cos(angle);
    const rayY = Math.sin(angle);
    let mapX = Math.floor(player.x);
    let mapY = Math.floor(player.y);
    const deltaX = Math.abs(1 / (rayX || 1e-10));
    const deltaY = Math.abs(1 / (rayY || 1e-10));
    const stepX = rayX < 0 ? -1 : 1;
    const stepY = rayY < 0 ? -1 : 1;
    let sideX = (rayX < 0 ? player.x - mapX : mapX + 1 - player.x) * deltaX;
    let sideY = (rayY < 0 ? player.y - mapY : mapY + 1 - player.y) * deltaY;
    let side = 0;
    let hit = false;
    let steps = 0;

    while (!hit && steps++ < 40) {
      if (sideX < sideY) {
        sideX += deltaX;
        mapX += stepX;
        side = 0;
      } else {
        sideY += deltaY;
        mapY += stepY;
        side = 1;
      }
      hit = wallAt(mapX + 0.5, mapY + 0.5);
    }

    const distance = Math.max(0.001, side === 0
      ? (mapX - player.x + (1 - stepX) / 2) / rayX
      : (mapY - player.y + (1 - stepY) / 2) / rayY);
    const wallX = side === 0 ? player.y + distance * rayY : player.x + distance * rayX;
    return { distance, side, wallX: wallX - Math.floor(wallX), mapX, mapY };
  }

  function renderWorld() {
    const ceiling = ctx.createLinearGradient(0, 0, 0, height * 0.58);
    ceiling.addColorStop(0, "#181914");
    ceiling.addColorStop(1, "#777761");
    ctx.fillStyle = ceiling;
    ctx.fillRect(0, 0, width, height * 0.5);
    const floor = ctx.createLinearGradient(0, height * 0.48, 0, height);
    floor.addColorStop(0, "#524e3a");
    floor.addColorStop(1, "#171812");
    ctx.fillStyle = floor;
    ctx.fillRect(0, height * 0.5, width, height * 0.5);

    const stride = 2;
    const columns = Math.ceil(width / stride);
    const lightFlicker = Math.random() < 0.008 ? 0.45 : 1;
    flicker += (lightFlicker - flicker) * 0.13;
    for (let i = 0; i < columns; i++) {
      const cameraX = (2 * i / columns) - 1;
      const angle = player.angle + Math.atan(cameraX * Math.tan(fov / 2));
      const ray = castRay(angle);
      const distance = ray.distance * Math.cos(angle - player.angle);
      depthBuffer[i] = distance;
      const wallHeight = Math.min(height * 1.8, height / distance);
      const top = (height - wallHeight) / 2;
      const edge = ray.wallX < 0.025 || ray.wallX > 0.975;
      const pattern = (Math.floor(ray.wallX * 5) % 5 === 0) ? 0.84 : 1;
      const tile = map[ray.mapY]?.[ray.mapX];
      const isExit = tile === "E";
      const distanceLight = Math.max(0.12, 1 / (1 + distance * distance * 0.095));
      const sideLight = ray.side ? 0.75 : 1;
      const colorLight = Math.round(112 * distanceLight * sideLight * pattern * flicker);
      const r = isExit ? Math.round(colorLight * 0.46) : colorLight;
      const g = isExit ? Math.round(colorLight * 0.85) : Math.round(colorLight * 0.96);
      const b = isExit ? Math.round(colorLight * 0.55) : Math.round(colorLight * 0.7);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(i * stride, top, stride + 1, wallHeight);
      if (edge) {
        ctx.fillStyle = `rgba(25,22,15,${Math.min(0.4, distanceLight)})`;
        ctx.fillRect(i * stride, top, stride + 1, wallHeight);
      }
      const seamY = top + wallHeight * 0.72;
      ctx.fillStyle = `rgba(27,25,17,${Math.min(0.3, distanceLight * 0.45)})`;
      ctx.fillRect(i * stride, seamY, stride + 1, Math.max(1, wallHeight * 0.009));
    }
    drawSprites();
    drawFlashlight();
  }

  function project(x, y) {
    const dx = x - player.x;
    const dy = y - player.y;
    const distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx) - player.angle;
    const normalized = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (Math.abs(normalized) > fov * 0.62) return null;
    const screenX = width / 2 + Math.tan(normalized) / Math.tan(fov / 2) * width / 2;
    const depthIndex = Math.max(0, Math.min(depthBuffer.length - 1, Math.floor(screenX / width * depthBuffer.length)));
    if (distance > depthBuffer[depthIndex] + 0.15) return null;
    return { x: screenX, y: height / 2, scale: height / Math.max(distance, 0.25), distance };
  }

  function drawSprites() {
    const visible = tapes.filter(tape => !tape.found).map(tape => ({ ...tape, kind: "tape" }));
    visible.push({ ...monster, kind: "monster" });
    visible.push({ ...exit, kind: "exit" });
    visible.sort((a, b) => Math.hypot(b.x - player.x, b.y - player.y) - Math.hypot(a.x - player.x, a.y - player.y));
    for (const sprite of visible) {
      const position = project(sprite.x, sprite.y);
      if (!position || position.distance > 10) continue;
      if (sprite.kind === "monster") drawMonster(position);
      else if (sprite.kind === "exit") drawExit(position);
      else drawTape(position);
    }
  }

  function drawExit(position) {
    const size = Math.min(height * 0.75, position.scale * 0.48);
    const unlocked = tapes.every(tape => tape.found);
    const color = unlocked ? "#a4ad7a" : "#b79b5d";
    const glow = ctx.createRadialGradient(position.x, position.y, 1, position.x, position.y, size * 1.5);
    glow.addColorStop(0, unlocked ? "rgba(164,173,122,.3)" : "rgba(183,155,93,.2)");
    glow.addColorStop(1, "rgba(183,155,93,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(position.x - size * 1.5, position.y - size, size * 3, size * 2);
    ctx.fillStyle = "#25251b";
    ctx.fillRect(position.x - size * 0.31, position.y - size * 0.53, size * 0.62, size * 1.06);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, size * 0.025);
    ctx.strokeRect(position.x - size * 0.31, position.y - size * 0.53, size * 0.62, size * 1.06);
    ctx.fillStyle = color;
    ctx.fillRect(position.x + size * 0.2, position.y - size * 0.02, Math.max(1, size * 0.035), Math.max(1, size * 0.035));
    ctx.fillStyle = unlocked ? "#d6d2b9" : "#938d77";
    ctx.font = `${Math.max(4, size * 0.1)}px monospace`;
    ctx.textAlign = "center";
    ctx.fillText(unlocked ? "EXIT" : "NO EXIT", position.x, position.y - size * 0.62);
  }

  function drawTape(position) {
    const size = Math.max(3, Math.min(42, position.scale * 0.13));
    const y = position.y + size * 0.25;
    const glow = ctx.createRadialGradient(position.x, y, 1, position.x, y, size * 2.8);
    glow.addColorStop(0, "rgba(218,190,115,.5)");
    glow.addColorStop(1, "rgba(218,190,115,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(position.x - size * 3, y - size * 3, size * 6, size * 6);
    ctx.save();
    ctx.translate(position.x, y);
    ctx.rotate(Math.sin(elapsed * 1.4) * 0.08);
    ctx.fillStyle = "#b79b5d";
    ctx.fillRect(-size * 0.58, -size * 0.34, size * 1.16, size * 0.68);
    ctx.fillStyle = "#514832";
    ctx.fillRect(-size * 0.34, -size * 0.12, size * 0.25, size * 0.24);
    ctx.fillRect(size * 0.09, -size * 0.12, size * 0.25, size * 0.24);
    ctx.restore();
  }

  function drawMonster(position) {
    const size = Math.min(height * 0.86, position.scale * 0.58);
    const x = position.x;
    const base = position.y + size * 0.48;
    const fade = Math.max(0.2, 1 - position.distance / 13);
    ctx.save();
    ctx.globalAlpha = fade;
    const aura = ctx.createRadialGradient(x, base - size * 0.5, 1, x, base - size * 0.4, size * 0.8);
    aura.addColorStop(0, "rgba(93,20,16,.22)");
    aura.addColorStop(1, "rgba(30,8,7,0)");
    ctx.fillStyle = aura;
    ctx.fillRect(x - size, base - size * 1.2, size * 2, size * 1.4);
    ctx.fillStyle = "#171310";
    ctx.beginPath();
    ctx.ellipse(x, base - size * 0.46, size * 0.2, size * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, base - size * 0.82, size * 0.15, size * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#a7452c";
    ctx.shadowColor = "#b84429";
    ctx.shadowBlur = size * 0.09;
    ctx.fillRect(x - size * 0.09, base - size * 0.84, size * 0.045, Math.max(1, size * 0.018));
    ctx.fillRect(x + size * 0.045, base - size * 0.84, size * 0.045, Math.max(1, size * 0.018));
    ctx.restore();
  }

  function drawFlashlight() {
    const flickerAlpha = 0.22 + Math.sin(elapsed * 0.8) * 0.018 + (flicker < 0.8 ? 0.12 : 0);
    const shade = ctx.createRadialGradient(width / 2, height * 0.53, height * 0.04, width / 2, height * 0.53, Math.max(width, height) * 0.72);
    shade.addColorStop(0, "rgba(7,8,6,0)");
    shade.addColorStop(0.42, "rgba(7,8,6,0.12)");
    shade.addColorStop(1, `rgba(7,8,6,${flickerAlpha})`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  }

  function movePlayer(delta) {
    const forward = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
    const strafe = Number(keys.has("d")) - Number(keys.has("a"));
    const moving = forward !== 0 || strafe !== 0;
    const running = keys.has("shift") && player.stamina > 0.02 && moving;
    const speed = running ? 3.65 : 2.35;
    player.stamina = Math.max(0, Math.min(1, player.stamina + (running ? -delta * 0.23 : delta * 0.12)));
    if (!moving) return;
    const length = Math.hypot(forward, strafe);
    const vx = (Math.cos(player.angle) * forward + Math.cos(player.angle + Math.PI / 2) * strafe) / length;
    const vy = (Math.sin(player.angle) * forward + Math.sin(player.angle + Math.PI / 2) * strafe) / length;
    const step = speed * delta;
    if (canMove(player.x + vx * step, player.y)) player.x += vx * step;
    if (canMove(player.x, player.y + vy * step)) player.y += vy * step;
  }

  function updateMonster(delta) {
    const dx = player.x - monster.x;
    const dy = player.y - monster.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 7.5) {
      const speed = distance < 3.5 ? 1.32 : 0.82;
      const step = speed * delta;
      const nx = monster.x + dx / distance * step;
      const ny = monster.y + dy / distance * step;
      if (canMove(nx, monster.y)) monster.x = nx;
      if (canMove(monster.x, ny)) monster.y = ny;
      if (distance < 0.58) endGame(false);
    }
  }

  function collectTapes() {
    for (const tape of tapes) {
      if (!tape.found && Math.hypot(tape.x - player.x, tape.y - player.y) < 0.55) {
        tape.found = true;
        const found = tapes.filter(item => item.found).length;
        tapeCount.textContent = found;
        objective.textContent = found === tapes.length ? "The exit is waiting" : "Find the recordings";
        if (found === tapes.length) objective.textContent = "The exit is waiting";
      }
    }
    if (tapes.every(tape => tape.found) && Math.hypot(exit.x - player.x, exit.y - player.y) < 0.68) endGame(true);
  }

  function frame(time) {
    const delta = Math.min((time - lastTime) / 1000 || 0, 0.05);
    lastTime = time;
    if (state === "playing") {
      elapsed += delta;
      movePlayer(delta);
      updateMonster(delta);
      collectTapes();
    }
    renderWorld();
    requestAnimationFrame(frame);
  }

  function startGame() {
    if (state === "dead" || state === "won") resetGame();
    state = "playing";
    screen.classList.add("hidden");
    game.classList.add("active");
    if (canvas.requestPointerLock) canvas.requestPointerLock();
    startHum();
  }

  function resetGame() {
    player.x = start.x;
    player.y = start.y;
    player.angle = Math.PI / 2;
    player.stamina = 1;
    monster.x = 9.5;
    monster.y = 11.5;
    tapes.forEach(tape => tape.found = false);
    tapeCount.textContent = "0";
    objective.textContent = "Find the recordings";
  }

  function endGame(won) {
    if (state !== "playing") return;
    state = won ? "won" : "dead";
    document.exitPointerLock?.();
    game.classList.remove("active");
    title.innerHTML = won ? "You made it<br><em>out.</em>" : "It found<br><em>you.</em>";
    copy.textContent = won
      ? "The recordings are safe. The silence is not."
      : "The hallway is still there. It always will be.";
    button.innerHTML = 'Go back inside <span aria-hidden="true">↗</span>';
    screen.classList.remove("hidden");
  }

  function startHum() {
    if (audioContext || !window.AudioContext) return;
    try {
      audioContext = new AudioContext();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const filter = audioContext.createBiquadFilter();
      oscillator.type = "sawtooth";
      oscillator.frequency.value = 48;
      filter.type = "lowpass";
      filter.frequency.value = 95;
      gain.gain.value = 0.018;
      oscillator.connect(filter).connect(gain).connect(audioContext.destination);
      oscillator.start();
    } catch { audioContext = null; }
  }

  button.addEventListener("click", startGame);
  window.addEventListener("resize", resize);
  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    keys.add(key);
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (key === "escape" && state === "playing" && document.pointerLockElement !== canvas) {
      state = "paused";
      game.classList.remove("active");
      title.innerHTML = "The Quiet<br><em>Floor</em>";
      copy.textContent = "The lights are still on. Nobody else is.";
      button.innerHTML = 'Keep walking <span aria-hidden="true">↗</span>';
      screen.classList.remove("hidden");
    }
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());
  document.addEventListener("mousemove", event => {
    if (state === "playing" && document.pointerLockElement === canvas) {
      player.angle += event.movementX * 0.0022;
    }
  });
  canvas.addEventListener("click", () => {
    if (state === "playing" && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
  });
  document.addEventListener("pointerlockchange", () => {
    if (state === "playing" && document.pointerLockElement !== canvas) {
      state = "paused";
      game.classList.remove("active");
      title.innerHTML = "The Quiet<br><em>Floor</em>";
      copy.textContent = "The lights are still on. Nobody else is.";
      button.innerHTML = 'Keep walking <span aria-hidden="true">↗</span>';
      screen.classList.remove("hidden");
    }
  });
  resize();
  requestAnimationFrame(frame);
})();
