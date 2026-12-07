"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const canvas = byId("arena");
  const radar = byId("radar");
  const renderer = SiegeRenderer.init(canvas, radar);
  const menu = byId("menu");
  const hud = byId("hud");
  const dialog = byId("dialog");
  const topbar = document.querySelector(".topbar");
  const pauseButton = byId("pause");
  const switchButton = byId("switch");
  const pulseButton = byId("pulse");
  const fireButton = byId("fire");
  const muteButton = byId("mute");
  const choices = byId("choices");
  const actions = byId("dialog-actions");
  const recordsKey = "arenaroids.orbital-siege.records.v1";
  const touch = window.matchMedia("(any-pointer: coarse)").matches;
  const keys = new Set();

  let game = null;
  let phase = "menu";
  let yaw = 0;
  let pitch = 0;
  let recoil = 0;
  let flash = 0;
  let hitTime = 0;
  let bannerTime = 0;
  let aimPointer = null;
  let lastFrame = performance.now();
  let muted = false;
  let audio = null;
  let padFire = false;

  if (touch) {
    byId("controls").textContent = "Drag to aim. Tap Fire to shoot. Use the cockpit controls to switch weapons or trigger a pulse.";
    fireButton.hidden = false;
  }

  function getRecords() {
    try {
      const value = JSON.parse(localStorage.getItem(recordsKey));
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  }

  function recordLabel(record) {
    return record && Number.isFinite(record.score) ? record.score.toLocaleString() : "—";
  }

  function updateRecords() {
    const records = getRecords();
    byId("records").textContent = `BEST   CAMPAIGN ${recordLabel(records.campaign)}  /  ENDLESS ${recordLabel(records.endless)}`;
  }

  function updateBest() {
    const records = getRecords();
    if ((records[game.mode]?.score ?? -1) >= game.score) return false;
    records[game.mode] = { score: game.score, wave: game.wave };
    try {
      localStorage.setItem(recordsKey, JSON.stringify(records));
      updateRecords();
      return true;
    } catch {
      return false;
    }
  }

  function enableAudio() {
    if (muted) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!audio) audio = new Audio();
      if (audio.state === "suspended") audio.resume().catch(() => {});
    } catch {
      audio = null;
    }
  }

  function tone(start, end, duration, volume, shape = "sine", delay = 0) {
    if (!audio || muted || audio.state !== "running") return;
    const time = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(start, time);
    oscillator.frequency.exponentialRampToValueAtTime(end, time + duration);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + .009);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + duration);
  }

  function sound(event) {
    switch (event.type) {
      case "fire":
        if (event.weapon.pierce === 2) {
          tone(380, 55, .25, .10, "triangle");
          tone(164, 53, .38, .07);
        } else tone(718, 140, .11, .067, "triangle");
        break;
      case "hit": tone(880, 475, .1, .036); break;
      case "burst":
        tone(event.boss ? 126 : 210, 29, event.boss ? .8 : .22, .075, "triangle");
        break;
      case "impact": tone(89, 34, .45, .115, "sawtooth"); break;
      case "pulse":
        tone(90, 375, .33, .11, "triangle");
        tone(185, 77, .5, .08);
        break;
      case "bossSpawn": tone(230, 92, .37, .05, "square"); break;
    }
  }

  function announce(text, duration = 2.7) {
    byId("banner").textContent = text;
    bannerTime = duration;
  }

  function stopInput() {
    keys.clear();
    aimPointer = null;
    padFire = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  function setPhase(next) {
    phase = next;
    menu.hidden = next !== "menu";
    hud.hidden = next === "menu";
    hud.inert = next !== "playing";
    dialog.hidden = next === "menu" || next === "playing";
    topbar.inert = !dialog.hidden;
    pauseButton.hidden = next !== "playing";
    byId("classic").hidden = next !== "menu";
    if (next !== "playing") stopInput();
  }

  function launch(mode) {
    enableAudio();
    game = Flight.run(mode);
    renderer.reset();
    recoil = flash = hitTime = 0;
    Flight.startWave(game);
    engage();
  }

  function engage() {
    yaw = 0;
    pitch = .06;
    setPhase("playing");
    canvas.focus({ preventScroll: true });
    announce(`WAVE ${game.wave}  /  ${game.plan.title.toUpperCase()}`);
    tone(370, 480, .15, .04);
    tone(520, 700, .21, .04, "sine", .16);
    updateHud(0);
  }

  function openDialog(next, label, heading, copy) {
    setPhase(next);
    byId("dialog-label").querySelector("b").textContent = label;
    byId("dialog-title").textContent = heading;
    byId("dialog-copy").textContent = copy;
    choices.replaceChildren();
    actions.replaceChildren();
    byId("dialog-title").focus({ preventScroll: true });
  }

  function action(label, primary, listener) {
    const button = document.createElement("button");
    button.className = primary ? "primary" : "secondary";
    button.textContent = label;
    button.addEventListener("click", listener);
    actions.append(button);
    return button;
  }

  function showMenu() {
    renderer.reset();
    updateRecords();
    setPhase("menu");
    byId("campaign").focus({ preventScroll: true });
  }

  function upgrade() {
    openDialog("upgrade", `WAVE ${game.wave} CLEARED`, "Upgrade your rig", "Choose one upgrade before the next wave. The station restores one shield point between waves.");
    for (const [index, offer] of game.offers.entries()) {
      const button = document.createElement("button");
      button.className = "choice";
      const number = document.createElement("span");
      const title = document.createElement("strong");
      const detail = document.createElement("small");
      number.textContent = `[${index + 1}]`;
      title.textContent = offer.name;
      detail.textContent = offer.description;
      button.append(number, title, detail);
      button.addEventListener("click", () => {
        enableAudio();
        if (Flight.choose(game, offer.id)) engage();
      });
      choices.append(button);
    }
  }

  function showResults(won) {
    const personalBest = updateBest();
    const accuracy = game.fired ? Math.round(100 * game.hits / game.fired) : 0;
    const score = game.score.toLocaleString();
    const label = personalBest ? "NEW PERSONAL BEST" : game.mode.toUpperCase();
    const copy = `Score ${score} · Wave ${game.wave} · ${game.destroyed} asteroids destroyed · ${accuracy}% accuracy`;
    openDialog(won ? "victory" : "defeat", label, won ? "Station secured" : "Station lost", copy);
    action("Play again", true, () => launch(game.mode));
    action("Main menu", false, showMenu);
    if (won) action("Start endless", false, () => launch("endless"));
    tone(won ? 392 : 200, won ? 587 : 44, .55, .09, "triangle");
  }

  function pause() {
    if (phase !== "playing") return;
    const gameplay = touch ? "Drag to aim and use the cockpit controls to fire, switch weapons, or pulse."
      : "Drag or use WASD to aim. Click or hold Space to fire. Press Q to switch weapons, E to pulse, and L to capture the mouse.";
    openDialog("paused", `WAVE ${game.wave}`, "Paused", gameplay);
    action("Resume", true, resume);
    action("Main menu", false, showMenu);
  }

  function resume() {
    enableAudio();
    setPhase("playing");
    canvas.focus({ preventScroll: true });
  }

  function switchWeapon() {
    if (phase !== "playing") return;
    game.weapon = (game.weapon + 1) % Flight.weapons.length;
    enableAudio();
    tone(510, 313, .15, .037, "triangle");
  }

  function shoot() {
    if (phase === "playing") Flight.fire(game, Flight.direction(yaw, pitch));
  }

  function usePulse() {
    if (phase === "playing") Flight.pulse(game);
  }

  function aim(dx, dy) {
    yaw = (yaw + dx) % Flight.TAU;
    pitch = Flight.clamp(pitch + dy, -1.52, 1.52);
  }

  function toggleCapture() {
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock();
    } else if (canvas.requestPointerLock) {
      try {
        const request = canvas.requestPointerLock();
        request?.catch(() => announce("MOUSE CAPTURE UNAVAILABLE · DRAG TO AIM"));
      } catch {
        announce("MOUSE CAPTURE UNAVAILABLE · DRAG TO AIM");
      }
    }
  }

  function updateHud(dt) {
    const rig = game.rig;
    const pad = (n, digits) => String(n).padStart(digits, "0");
    byId("wave-label").textContent = game.mode === "campaign" ? "CAMPAIGN" : "ENDLESS";
    byId("wave").textContent = game.mode === "campaign" ? `${pad(game.wave, 2)}/05` : pad(game.wave, 2);
    byId("contacts").textContent = pad(game.rocks.length + game.spawns.length, 2);
    byId("score").textContent = pad(game.score, 5);
    byId("chain").textContent = `×${Flight.multiplier(game)}`;
    byId("weapon").textContent = Flight.weapons[game.weapon].name;
    byId("pulse-status").textContent = game.pulseTime > 0 ? `${Math.ceil(game.pulseTime)}s` : "READY";
    pulseButton.setAttribute("aria-disabled", String(game.pulseTime > 0));
    for (const [name, max] of [["shield", rig.maxShield], ["hull", rig.maxHull]]) {
      const meter = byId(name);
      meter.max = max;
      meter.value = rig[name];
      byId(`${name}-count`).textContent = `${rig[name]} / ${max}`;
    }

    if (bannerTime > 0) {
      bannerTime -= dt;
      if (bannerTime <= 0) byId("banner").textContent = "";
    }
    byId("flash").style.opacity = Math.min(1, flash * 2.8);
    byId("reticle").classList.toggle("hit", hitTime > 0);
  }

  function updateMarker() {
    const marker = renderer.closestOffscreen(game.rocks);
    const threat = byId("threat");
    threat.hidden = !marker || phase !== "playing";
    if (threat.hidden) return;
    threat.style.left = `${marker.x}%`;
    threat.style.top = `${marker.y}%`;
    threat.style.rotate = `${marker.angle}rad`;
  }

  function processEvents() {
    for (const event of game.events) {
      renderer.effect(event);
      sound(event);
      if (event.type === "fire") {
        recoil = event.weapon.pierce === 2 ? 1 : .5;
        if (event.hit) hitTime = .15;
      }
      if (event.type === "impact") {
        flash = .32;
        announce(event.shield ? "SHIELD HIT" : "HULL BREACH", .85);
      }
      if (event.type === "bossSpawn") announce("LEVIATHAN RELEASED SHARDS", 1.4);
    }
    game.events.length = 0;
  }

  byId("campaign").addEventListener("click", () => launch("campaign"));
  byId("endless").addEventListener("click", () => launch("endless"));
  pauseButton.addEventListener("click", pause);
  switchButton.addEventListener("click", switchWeapon);
  pulseButton.addEventListener("click", usePulse);
  fireButton.addEventListener("pointerdown", event => {
    fireButton.setPointerCapture(event.pointerId);
    padFire = true;
    shoot();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    fireButton.addEventListener(type, () => { padFire = false; });
  }
  fireButton.addEventListener("click", event => {
    if (event.detail === 0) shoot();
  });
  muteButton.addEventListener("click", () => {
    muted = !muted;
    muteButton.setAttribute("aria-pressed", String(muted));
    muteButton.textContent = muted ? "Sound off" : "Sound on";
    if (muted && audio?.state === "running") audio.suspend().catch(() => {});
    if (!muted) enableAudio();
  });

  canvas.addEventListener("pointerdown", event => {
    if (phase !== "playing" || event.button !== 0 || aimPointer) return;
    enableAudio();
    canvas.focus({ preventScroll: true });
    aimPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, length: 0 };
    if (document.pointerLockElement === canvas) shoot();
    else canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", event => {
    if (phase !== "playing") return;
    if (document.pointerLockElement === canvas) {
      aim(event.movementX * .0027, -event.movementY * .0027);
      return;
    }
    if (aimPointer?.id !== event.pointerId) return;
    const dx = event.clientX - aimPointer.x;
    const dy = event.clientY - aimPointer.y;
    aimPointer.x = event.clientX;
    aimPointer.y = event.clientY;
    aimPointer.length += Math.hypot(dx, dy);
    aim(dx * .0047, -dy * .0047);
  });

  function releasePointer(event) {
    if (aimPointer?.id !== event.pointerId) return;
    if (event.type === "pointerup" && aimPointer.length < 6 && document.pointerLockElement !== canvas) shoot();
    aimPointer = null;
  }

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, releasePointer);
  document.addEventListener("pointerlockchange", () => { aimPointer = null; });

  window.addEventListener("keydown", event => {
    if (event.code === "Tab" && !dialog.hidden) {
      const items = [...dialog.querySelectorAll("button")];
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0]).focus();
      }
      return;
    }
    if (event.code === "Escape" && phase === "paused") {
      resume();
      return;
    }
    if (phase === "upgrade" && /^Digit[123]$/.test(event.code)) {
      if (!event.repeat) choices.children[Number(event.code.at(-1)) - 1]?.click();
      return;
    }
    if (phase !== "playing" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === "Space" && event.target.closest?.("button")) return;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === "Escape") pause();
    if (event.code === "KeyQ") switchWeapon();
    if (event.code === "KeyE") usePulse();
    if (event.code === "KeyL") toggleCapture();
    if (event.code === "Space") shoot();
  });

  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", pause);
  window.addEventListener("resize", renderer.resize);

  function frame(now) {
    const dt = Math.min(.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (phase === "playing") {
      const turn = Number(keys.has("ArrowRight") || keys.has("KeyD")) - Number(keys.has("ArrowLeft") || keys.has("KeyA"));
      const lift = Number(keys.has("ArrowUp") || keys.has("KeyW")) - Number(keys.has("ArrowDown") || keys.has("KeyS"));
      aim(turn * dt * 2.05, lift * dt * 1.74);
      if (keys.has("Space") || padFire || (aimPointer && document.pointerLockElement === canvas)) shoot();
      Flight.step(game, dt);
      processEvents();
      if (game.phase === "upgrade") upgrade();
      if (game.phase === "victory" || game.phase === "defeat") showResults(game.phase === "victory");
    }

    recoil = Math.max(0, recoil - dt * 4.3);
    flash = Math.max(0, flash - dt);
    hitTime = Math.max(0, hitTime - dt);
    const inMenu = phase === "menu";
    renderer.draw({ game, yaw: inMenu ? Math.sin(now / 6000) * .035 : yaw, pitch: inMenu ? -.035 : pitch, time: now / 1000, dt, recoil, menu: inMenu });
    if (!inMenu) {
      updateHud(phase === "playing" ? dt : 0);
      updateMarker();
    }
    requestAnimationFrame(frame);
  }

  updateRecords();
  requestAnimationFrame(frame);
})();
