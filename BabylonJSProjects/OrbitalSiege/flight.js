/* The flight model uses world coordinates. Rendering and input live in the other scripts. */
"use strict";

const Flight = (() => {
  const TAU = Math.PI * 2;
  const FINAL_WAVE = 5;
  const v = (x = 0, y = 0, z = 0) => ({ x, y, z });
  const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z);
  const scale = (a, n) => v(a.x * n, a.y * n, a.z * n);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const length = a => Math.hypot(a.x, a.y, a.z);
  const unit = a => scale(a, 1 / (length(a) || 1));
  const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const clamp = (n, min, max) => Math.min(max, Math.max(n, min));
  const direction = (yaw, pitch) => v(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

  const rockTypes = {
    drift:   { name: "Drifter", radius: 1.75, hp: 2, speed: 1.65, points: 100, palette: "#8aa8b4" },
    rush:    { name: "Comet", radius: 1.18, hp: 1, speed: 3.55, points: 160, palette: "#ff9e5c" },
    iron:    { name: "Ironclad", radius: 2.15, hp: 5, speed: 1.8, points: 240, palette: "#a8a1ed" },
    split:   { name: "Splitter", radius: 2.05, hp: 3, speed: 2.05, points: 200, palette: "#77edce" },
    shard:   { name: "Shard", radius: 0.79, hp: 1, speed: 2.65, points: 60, palette: "#77edce" },
    boss:    { name: "The Leviathan", radius: 4.2, hp: 22, speed: 1.83, points: 1250, palette: "#ff8e70" }
  };

  const weapons = [
    { name: "ION REPEATER", cooldown: 0.23, damage: 1, grace: .025, pierce: 1, color: "#72f5df" },
    { name: "RAIL LANCE", cooldown: 0.8, damage: 4, grace: .008, pierce: 2, color: "#ffbc87" }
  ];

  const upgrades = [
    { id: "ion", name: "Rapid coils", description: "Reduce the Ion Repeater cooldown by 25%.", apply: rig => { rig.ionRate *= 0.75; } },
    { id: "rail", name: "Dense slugs", description: "Rail Lance deals 2 extra damage per shot.", apply: rig => { rig.railDamage += 2; } },
    { id: "shield", name: "Shield cell", description: "Add 1 shield slot and refill all shields.", apply: rig => { rig.shield = ++rig.maxShield; } },
    { id: "pulse", name: "Pulse capacitor", description: "Pulse reaches farther and recharges 3 seconds sooner, down to 6 seconds.", apply: rig => {
      rig.pulseRadius += 3;
      rig.pulseCooldown = Math.max(6, rig.pulseCooldown - 3);
    } },
    { id: "hull", name: "Hull plating", description: "Add 1 hull point and restore up to 2.", apply: rig => {
      rig.maxHull++;
      rig.hull = Math.min(rig.hull + 2, rig.maxHull);
    } },
    { id: "targeting", name: "Targeting assist", description: "Both weapons hit targets slightly farther from the crosshair.", apply: rig => { rig.assist += .009; } }
  ];

  const campaign = [
    { title: "Debris field", rocks: ["drift", "drift", "drift", "rush", "drift", "drift"] },
    { title: "Comet front", rocks: ["rush", "drift", "rush", "drift", "split", "rush", "drift"] },
    { title: "Iron rain", rocks: ["iron", "drift", "split", "rush", "iron", "rush", "split", "drift"] },
    { title: "Fragment storm", rocks: ["split", "rush", "iron", "split", "rush", "iron", "split", "rush", "drift"] },
    { title: "Leviathan", rocks: ["boss", "rush", "drift", "iron", "rush", "split", "rush"] }
  ];

  function wavePlan(wave) {
    if (wave <= FINAL_WAVE) return campaign[wave - 1];
    if (wave % 5 === 0) {
      return { title: "Leviathan returns", rocks: ["boss", ...campaign[3].rocks] };
    }
    const pool = campaign[3].rocks;
    const rocks = Array.from({ length: Math.min(14, 8 + Math.floor(wave / 2)) }, (_, i) => pool[(i + wave) % pool.length]);
    return { title: wave % 2 ? "Comet front" : "Fragment storm", rocks };
  }

  function run(mode, rng = Math.random) {
    return {
      mode, rng, wave: 0, phase: "ready", plan: null, rocks: [], spawns: [], events: [], uid: 0,
      rig: { maxShield: 3, shield: 3, maxHull: 4, hull: 4, ionRate: 1, railDamage: 0, pulseRadius: 10, pulseCooldown: 16, assist: 0 },
      score: 0, fired: 0, hits: 0, destroyed: 0, chain: 0, chainTime: 0, previousUpgrade: "", offers: [],
      clock: 0, weapon: 0, fireTime: 0, pulseTime: 0, lastImpact: -10
    };
  }

  function startWave(game) {
    game.wave++;
    game.phase = "playing";
    game.plan = wavePlan(game.wave);
    game.rig.shield = Math.min(game.rig.maxShield, game.rig.shield + 1);
    game.fireTime = 0;
    game.chain = 0;
    game.chainTime = 0;
    game.pulseTime = Math.min(game.pulseTime, 5);
    game.spawns = game.plan.rocks.map((type, index) => ({ type, index, time: (index === 0 ? 0 : 0.55 + index * 0.66) }));
  }

  function spawn(game, type, index, position) {
    const spec = rockTypes[type];
    const scaleDifficulty = 1 + Math.min(.55, Math.max(0, game.wave - FINAL_WAVE) * .026);
    const drift = (game.rng() - .5) * .36;
    const waveYaw = index * 2.39996 + drift;
    const yaw = index === 0 ? drift : waveYaw;
    const pitch = index === 0 ? .06 : Math.sin(index * 1.73) * .78;
    const range = type === "boss" ? 31 : 21 + game.rng() * 5 + index % 3;
    const p = position || scale(direction(yaw, pitch), range);
    const maxHp = spec.hp + (type === "boss" ? Math.max(0, game.wave - FINAL_WAVE) : 0);
    const rock = {
      id: ++game.uid, type, p, radius: spec.radius, hp: maxHp, maxHp, spec,
      speed: spec.speed * scaleDifficulty, spin: (game.rng() - .5) * 1.5,
      angle: game.rng() * TAU, age: 0, push: 0, hit: 0, charge: false, nextShard: 5
    };
    game.rocks.push(rock);
    return rock;
  }

  function damageRock(game, rock, damage, combo = true) {
    rock.hp -= damage;
    rock.hit = .15;
    if (rock.hp > 0) {
      game.events.push({ type: "hit", p: rock.p, color: rock.spec.palette });
      return;
    }
    game.rocks.splice(game.rocks.indexOf(rock), 1);
    if (combo) {
      game.chain = game.chainTime > 0 ? game.chain + 1 : 1;
      game.chainTime = 6;
    }
    game.score += rock.spec.points * multiplier(game);
    game.destroyed++;
    game.events.push({ type: "burst", rock, boss: rock.type === "boss" });
    if (rock.type === "split" && length(rock.p) > 3) {
      const lateral = unit(cross(v(0, 1, 0), rock.p));
      for (const offset of [-1.2, 1.2]) spawn(game, "shard", 0, add(rock.p, scale(lateral, offset)));
    }
  }

  function multiplier(game) {
    return Math.min(5, 1 + Math.floor(game.chain / 3));
  }

  function fire(game, heading) {
    if (game.phase !== "playing" || game.fireTime > 0) return;
    const weapon = weapons[game.weapon];
    game.fireTime = weapon.cooldown * (game.weapon === 0 ? game.rig.ionRate : 1);
    game.fired++;
    const targets = [];
    for (const rock of game.rocks) {
      const forward = dot(heading, rock.p);
      if (forward <= 0) continue;
      const gap = length(add(rock.p, scale(heading, -forward)));
      const radius = rock.radius + forward * (weapon.grace + game.rig.assist);
      if (gap <= radius) targets.push({ rock, distance: forward - Math.sqrt(radius * radius - gap * gap) });
    }
    targets.sort((a, b) => a.distance - b.distance);
    const struck = targets.slice(0, weapon.pierce);
    const last = struck.at(-1);
    game.events.push({ type: "fire", heading, weapon, hit: Boolean(last), end: last ? last.distance : 48 });
    if (last) game.hits++;
    for (const { rock } of struck) {
      damageRock(game, rock, weapon.damage + (game.weapon === 1 ? game.rig.railDamage : 0));
    }
  }

  function pulse(game) {
    if (game.phase !== "playing" || game.pulseTime > 0) return;
    game.pulseTime = game.rig.pulseCooldown;
    game.events.push({ type: "pulse", radius: game.rig.pulseRadius });
    for (const rock of [...game.rocks]) {
      if (length(rock.p) > game.rig.pulseRadius + rock.radius) continue;
      rock.push = rock.type === "boss" ? .8 : 1.4;
      damageRock(game, rock, 2);
    }
  }

  function choose(game, id) {
    if (game.phase !== "upgrade") return false;
    const upgrade = game.offers.find(offer => offer.id === id);
    if (!upgrade) return false;
    upgrade.apply(game.rig);
    game.previousUpgrade = id;
    game.offers = [];
    startWave(game);
    return true;
  }

  function completeWave(game) {
    game.score += 200 * game.wave;
    if (game.mode === "campaign" && game.wave === FINAL_WAVE) {
      game.phase = "victory";
      return;
    }
    game.phase = "upgrade";
    const available = upgrades.filter(upgrade => {
      if (upgrade.id === game.previousUpgrade) return false;
      return upgrade.id !== "ion" || game.rig.ionRate > .3;
    });
    game.offers = [];
    while (game.offers.length < 3) {
      const index = Math.floor(game.rng() * available.length);
      game.offers.push(available.splice(index, 1)[0]);
    }
  }

  function impact(game, rock) {
    if (rock.type === "boss") {
      rock.p = scale(unit(rock.p), 17);
      rock.push = 0;
      rock.age = 0;
      rock.nextShard = 5;
    } else {
      game.rocks.splice(game.rocks.indexOf(rock), 1);
      game.events.push({ type: "burst", rock, boss: false });
    }
    if (game.clock - game.lastImpact < .55) return;
    const shieldHit = game.rig.shield > 0;
    if (shieldHit) game.rig.shield--;
    else game.rig.hull--;
    game.lastImpact = game.clock;
    game.chain = 0;
    game.chainTime = 0;
    game.events.push({ type: "impact", shield: shieldHit });
    if (game.rig.hull === 0) game.phase = "defeat";
  }

  function step(game, dt) {
    if (game.phase !== "playing") return;
    game.clock += dt;
    game.fireTime = Math.max(0, game.fireTime - dt);
    game.pulseTime = Math.max(0, game.pulseTime - dt);
    game.chainTime = Math.max(0, game.chainTime - dt);
    if (!game.chainTime) game.chain = 0;
    for (const entry of game.spawns) entry.time -= dt;
    while (game.spawns.length && game.spawns[0].time <= 0) {
      const { type, index } = game.spawns.shift();
      spawn(game, type, index);
    }
    for (const rock of [...game.rocks]) {
      rock.age += dt;
      rock.angle += rock.spin * dt;
      rock.hit = Math.max(0, rock.hit - dt);
      const p = rock.p;
      const distance = length(p);
      const inward = scale(unit(p), -1);
      const tangent = unit(cross(v(0, 1, 0), p));
      const swing = rock.type === "drift" ? 1.6 : .45;
      rock.charge = rock.type === "boss" && rock.age % 7 > 4.6;
      const rush = rock.charge ? 2.25 : 1;
      const speed = rock.push > 0 ? -6 : rock.speed * rush;
      rock.push = Math.max(0, rock.push - dt);
      rock.p = add(p, add(scale(inward, speed * dt), scale(tangent, swing * Math.sin(rock.age * 1.4 + rock.id) * dt)));
      if (rock.type === "boss" && rock.age >= rock.nextShard && distance > 9) {
        rock.nextShard += 6;
        for (const offset of [-4.4, 4.4]) spawn(game, "shard", 0, add(p, scale(tangent, offset)));
        game.events.push({ type: "bossSpawn" });
      }
      if (length(rock.p) < rock.radius + .75) impact(game, rock);
      if (game.phase !== "playing") break;
    }
    if (game.phase === "playing" && !game.rocks.length && !game.spawns.length) completeWave(game);
  }

  return { TAU, FINAL_WAVE, rockTypes, weapons, v, add, scale, dot, length, unit, cross, clamp, direction, run, startWave, choose, multiplier, fire, pulse, step };
})();
