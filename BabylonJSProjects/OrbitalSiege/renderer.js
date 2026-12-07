"use strict";

const SiegeRenderer = (() => {
  const { TAU, v, add, scale, dot, length, unit, cross, clamp, direction } = Flight;
  const mix = (a, b, fraction) => a + (b - a) * fraction;

  function randomFrom(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function makePlanet() {
    const sprite = document.createElement("canvas");
    const side = 640;
    sprite.width = sprite.height = side;
    const context = sprite.getContext("2d");
    const image = context.createImageData(side, side);
    const light = unit(v(-.83, .34, .38));
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const u = (x - side / 2) / (side * .46);
        const w = (side / 2 - y) / (side * .46);
        const distance = Math.hypot(u, w);
        if (distance >= 1) continue;
        const z = Math.sqrt(1 - distance * distance);
        const longitude = Math.atan2(u, z);
        const latitude = Math.asin(w);
        const bands = latitude * 24 + longitude * 4 + 2 * Math.sin(longitude * 3.5 + latitude * 5);
        const weave = Math.sin(bands) * .52 + Math.cos(bands * 2.1 + Math.sin(longitude * 9)) * .24
          + Math.sin(bands * 4.2 + longitude * 28) * .11 + Math.sin(bands * 13 + longitude * 80) * .05;
        const shade = Math.max(0, light.x * u + light.y * w + light.z * z);
        const glow = (1 - z) ** 3.2 * (shade * 1.1 + .08);
        const grain = ((x * 37 ^ y * 59) & 15) / 15;
        const pixel = (y * side + x) * 4;
        image.data[pixel] = 7 + (45 + weave * 28 + grain * 7) * shade + glow * 32;
        image.data[pixel + 1] = 16 + (106 + weave * 57 + grain * 8) * shade + glow * 109;
        image.data[pixel + 2] = 29 + (143 + weave * 60 + grain * 10) * shade + glow * 152;
        image.data[pixel + 3] = Math.min(255, (1 - distance) * side * 115);
      }
    }
    context.putImageData(image, 0, 0);
    return sprite;
  }

  function mesh(seed) {
    const rng = randomFrom(seed);
    const top = v(.12, .94, -.09);
    const bottom = v(-.08, -.89, .1);
    const rings = [[], []];
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 7; i++) {
        const angle = (i + row * .5) * TAU / 7;
        const r = .74 + rng() * .25;
        rings[row].push(v(Math.cos(angle) * r, (row ? -.37 : .38) + rng() * .19, Math.sin(angle) * r));
      }
    }
    const faces = [];
    const [a, b] = rings;
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      for (const corners of [[top, a[i], a[j]], [a[i], b[i], a[j]], [a[j], b[i], b[j]], [bottom, b[i], b[j]]]) {
        faces.push({ corners, shade: rng() * .29 });
      }
    }
    return faces;
  }

  function init(canvas, radar) {
    const ctx = canvas.getContext("2d", { alpha: false });
    const radarCtx = radar.getContext("2d");
    const rng = randomFrom(35261);
    const stars = Array.from({ length: 1200 }, () => ({
      p: direction(rng() * TAU, Math.asin(rng() * 2 - 1)),
      size: .35 + rng() ** 5 * 1.9, alpha: .21 + rng() * .67,
      color: rng() < .8 ? "#c6e8ff" : "#ffcfac"
    }));
    const haze = Array.from({ length: 38 }, (_, index) => {
      const yaw = index * TAU / 38 + rng() * .32;
      return { p: direction(yaw, Math.sin(yaw + 1.2) * .32 + (rng() - .5) * .25), alpha: .05 + rng() * .11, size: .15 + rng() * .21 };
    });
    const rocks = Array.from({ length: 11 }, (_, index) => mesh(4219 * (index + 1)));
    const planet = makePlanet();
    const planetPosition = scale(direction(.53, .03), 96);
    const effects = [];
    const demo = [
      { id: 1, type: "iron", p: v(8.6, -1.7, 18), radius: 2.05 },
      { id: 2, type: "drift", p: v(3, 3.1, 12), radius: 1.05 },
      { id: 3, type: "rush", p: v(11.2, 4.2, 19), radius: .75 },
      { id: 4, type: "iron", p: v(15, -6, 22), radius: .9 }
    ].map(rock => ({ ...rock, spec: Flight.rockTypes[rock.type], age: 4, hit: 0 }));
    let width, height, focal, forward, side, up;

    function resize() {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      focal = width < height ? Math.max(height * .54, width * .65) : Math.max(height * .81, width * .36);
    }

    function setCamera(yaw, pitch) {
      forward = direction(yaw, pitch);
      side = direction(yaw + Math.PI / 2, 0);
      up = cross(forward, side);
    }

    function project(p) {
      const z = dot(p, forward);
      if (z <= .025) return null;
      return { x: width / 2 + dot(p, side) * focal / z, y: height / 2 - dot(p, up) * focal / z, z };
    }

    function path(points) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.closePath();
    }

    function background(time) {
      ctx.fillStyle = "#050b16";
      ctx.fillRect(0, 0, width, height);
      for (const dust of haze) {
        const point = project(dust.p);
        const radius = dust.size * focal;
        if (!point || point.x < -radius || point.x > width + radius || point.y < -radius || point.y > height + radius) continue;
        const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
        glow.addColorStop(0, `rgba(43,106,137,${dust.alpha})`);
        glow.addColorStop(1, "#356d9300");
        ctx.fillStyle = glow;
        ctx.fillRect(point.x - radius, point.y - radius, radius * 2, radius * 2);
      }
      for (const star of stars) {
        const point = project(star.p);
        if (!point || point.x < 0 || point.x > width || point.y < 0 || point.y > height) continue;
        ctx.globalAlpha = star.alpha + Math.sin(time * 1.1 + star.alpha * 13) * .055;
        ctx.fillStyle = star.color;
        ctx.fillRect(point.x, point.y, star.size, star.size);
      }
      ctx.globalAlpha = 1;
      const point = project(planetPosition);
      if (point && point.z > 65) {
        const size = focal * 1.16 * 96 / point.z;
        ctx.drawImage(planet, point.x - size / 2, point.y - size / 2, size, size);
      }
    }

    function drawRock(rock, time, inMenu) {
      const point = project(rock.p);
      if (!point) return;
      const radius = rock.radius * focal / point.z;
      if (point.x < -radius * 2 || point.x > width + radius * 2 || point.y < -radius * 2 || point.y > height + radius * 2) return;
      const angle = inMenu ? time * .17 + rock.id : rock.angle;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const geometry = rocks[rock.id % rocks.length];
      const tint = rock.spec.palette.match(/[0-9a-f]{2}/gi).map(channel => parseInt(channel, 16));
      const light = unit(v(-.56, .84, .09));
      const faces = [];
      if (rock.charge || rock.type === "rush") {
        const length = radius * (rock.charge ? 2.45 : 1.6);
        const halo = ctx.createRadialGradient(point.x, point.y, radius * .23, point.x, point.y, length);
        halo.addColorStop(0, "#ff9c5259");
        halo.addColorStop(1, "#fa6a3400");
        ctx.fillStyle = halo;
        ctx.fillRect(point.x - length, point.y - length, length * 2, length * 2);
      }
      for (const face of geometry) {
        const corners = face.corners.map(p => add(rock.p, scale(v(p.x * cos - p.z * sin, p.y, p.x * sin + p.z * cos), rock.radius)));
        const center = scale(add(add(corners[0], corners[1]), corners[2]), 1 / 3);
        let normal = unit(cross(add(corners[1], scale(corners[0], -1)), add(corners[2], scale(corners[0], -1))));
        if (dot(normal, add(center, scale(rock.p, -1))) < 0) normal = scale(normal, -1);
        if (dot(normal, center) > 0) continue;
        const points = corners.map(project);
        if (points.some(p => !p)) continue;
        const brightness = .23 + Math.max(0, dot(normal, light)) * .51 + face.shade + (rock.hit > 0 ? .62 : 0);
        const color = tint.map(channel => Math.round(clamp(channel * brightness + 10, 0, 255)));
        faces.push({ points, color: `rgb(${color.join(",")})`, z: dot(center, forward) });
      }
      faces.sort((a, b) => b.z - a.z);
      for (const face of faces) {
        path(face.points);
        ctx.fillStyle = face.color;
        ctx.strokeStyle = face.color;
        ctx.lineWidth = .9;
        ctx.fill();
        ctx.stroke();
      }

      if (inMenu || rock.age < .15) return;
      const boss = rock.type === "boss";
      const danger = length(rock.p) < 11 || rock.type === "rush";
      if (boss || danger || rock.hp < rock.maxHp) {
        const markerWidth = clamp(radius * 1.4, 24, 140);
        const markerY = point.y - radius - 9;
        ctx.fillStyle = "#051720ca";
        ctx.fillRect(point.x - markerWidth / 2, markerY, markerWidth, 3);
        ctx.fillStyle = danger || boss ? "#ffad78" : rock.spec.palette;
        ctx.fillRect(point.x - markerWidth / 2, markerY, markerWidth * rock.hp / rock.maxHp, 3);
        if (boss) {
          ctx.textAlign = "center";
          ctx.font = "700 11px monospace";
          ctx.fillText(rock.charge ? "LEVIATHAN · CHARGING" : "LEVIATHAN", point.x, markerY - 7);
        }
      }
    }

    function ship(recoil, weapon) {
      const base = Math.min(width, height);
      const center = width / 2;
      const floor = height + 4;
      const deck = ctx.createLinearGradient(0, height - base * .21, 0, height);
      deck.addColorStop(0, "#223d50");
      deck.addColorStop(.22, "#101f30");
      deck.addColorStop(1, "#070c15");
      path([
        v(0, height * .74), v(width * .09, height * .82), v(width * .19, height * .96),
        v(width * .34, height * .9), v(width * .65, height * .9), v(width * .82, height * .95),
        v(width * .94, height * .81), v(width, height * .75), v(width, floor), v(0, floor)
      ]);
      ctx.fillStyle = deck;
      ctx.fill();
      ctx.strokeStyle = "#549baf77";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const frame = base * .12;
      const x = center + base * .25;
      const y = height * .89 + recoil * base * .036;
      const color = Flight.weapons[weapon].color;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-.40);
      path([v(-frame * .45, frame), v(-frame * .28, -frame * .57), v(-frame * .14, -frame * 1.4),
        v(frame * .16, -frame * 1.4), v(frame * .28, -frame * .57), v(frame * .45, frame)]);
      const metal = ctx.createLinearGradient(-frame / 2, 0, frame / 2, 0);
      metal.addColorStop(0, "#0b1422");
      metal.addColorStop(.48, "#314457");
      metal.addColorStop(.58, "#111c29");
      metal.addColorStop(1, "#0c1522");
      ctx.fillStyle = metal;
      ctx.fill();
      ctx.strokeStyle = "#7490a86e";
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 13;
      ctx.fillRect(-frame * .13, -frame * 1.38, frame * .28, frame * .045);
      for (let i = 0; i < 3; i++) ctx.fillRect(-frame * .21, -frame * .28 + i * frame * .13, frame * .13, frame * .035);
      ctx.restore();
      return { x: x - base * .063, y: y - base * .16 };
    }

    function effect(event) {
      if (event.type === "fire") effects.push({ ...event, duration: .16, life: .16 });
      if (event.type === "pulse") effects.push({ ...event, duration: .55, life: .55 });
      if (event.type === "hit" || event.type === "burst") {
        const source = event.rock || event;
        const count = event.boss ? 52 : event.type === "burst" ? 18 : 6;
        for (let i = 0; i < count; i++) {
          const duration = .25 + rng() * (event.boss ? 1.0 : .52);
          effects.push({
            type: "spark", p: source.p, speed: scale(direction(rng() * TAU, Math.asin(rng() * 2 - 1)), 2.8 + rng() * 12),
            size: .035 + rng() * .1, color: source.spec?.palette || event.color, life: duration, duration
          });
        }
      }
    }

    function drawEffects(dt, muzzle) {
      for (let i = effects.length - 1; i >= 0; i--) {
        const fx = effects[i];
        fx.life -= dt;
        if (fx.life <= 0) {
          effects.splice(i, 1);
          continue;
        }
        const fraction = fx.life / fx.duration;
        ctx.globalAlpha = fraction;
        if (fx.type === "spark") {
          fx.p = add(fx.p, scale(fx.speed, dt));
          const p = project(fx.p);
          if (!p) continue;
          const px = clamp(focal * fx.size / p.z, .8, 8);
          ctx.fillStyle = fx.color;
          ctx.fillRect(p.x, p.y, px, px);
        } else if (fx.type === "fire") {
          const end = project(scale(fx.heading, Math.max(.5, fx.end)));
          if (!end) continue;
          ctx.beginPath();
          ctx.moveTo(muzzle.x, muzzle.y);
          ctx.lineTo(end.x, end.y);
          ctx.strokeStyle = fx.weapon.color;
          ctx.lineWidth = 1 + fraction * (fx.weapon.pierce === 2 ? 6 : 3);
          ctx.shadowBlur = 12;
          ctx.shadowColor = fx.weapon.color;
          ctx.stroke();
          ctx.shadowBlur = 0;
        } else {
          ctx.beginPath();
          ctx.arc(width / 2, height / 2, 30 + (1 - fraction) * Math.min(width, height) * (.42 + fx.radius * .02), 0, TAU);
          ctx.strokeStyle = "#80fdeb";
          ctx.lineWidth = 1 + fraction * 4;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    function radarDisplay(active, yaw, time) {
      const c = radarCtx;
      const size = radar.width;
      const middle = size / 2;
      const max = middle - 7;
      c.clearRect(0, 0, size, size);
      c.strokeStyle = "#397886";
      c.lineWidth = 1.4;
      for (const radius of [max * .31, max * .63, max]) {
        c.beginPath();
        c.arc(middle, middle, radius, 0, TAU);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(middle, 0);
      c.lineTo(middle, size);
      c.moveTo(0, middle);
      c.lineTo(size, middle);
      c.stroke();
      c.beginPath();
      const sweep = time * .85;
      c.arc(middle, middle, max, sweep - .45, sweep);
      c.lineTo(middle, middle);
      c.fillStyle = "#78eadf24";
      c.fill();
      const left = direction(yaw + Math.PI / 2, 0);
      const ahead = direction(yaw, 0);
      for (const rock of active) {
        const x = dot(rock.p, left);
        const z = dot(rock.p, ahead);
        const factor = max / Math.max(34, Math.hypot(x, z));
        const danger = length(rock.p) < 11 || rock.type === "rush" || rock.type === "boss";
        c.beginPath();
        c.arc(middle + x * factor, middle - z * factor, rock.type === "boss" ? 8 : 4.5, 0, TAU);
        c.fillStyle = danger ? "#ffac78" : "#82f4e4";
        c.fill();
      }
    }

    function closestOffscreen(active) {
      let closest = 18;
      let arrow = null;
      for (const rock of active) {
        const range = length(rock.p) - rock.radius;
        if (range > closest) continue;
        const p = project(rock.p);
        if (p && p.x > 28 && p.x < width - 28 && p.y > 55 && p.y < height - 75) continue;
        closest = range;
        const x = dot(rock.p, side);
        const y = -dot(rock.p, up);
        const angle = Math.hypot(x, y) < .35 ? Math.PI : Math.atan2(y, x);
        arrow = { x: 50 + Math.cos(angle) * 41, y: 50 + Math.sin(angle) * 31, angle: angle + Math.PI / 2 };
      }
      return arrow;
    }

    function draw({ game, yaw, pitch, time, dt, recoil, menu }) {
      setCamera(yaw, pitch);
      background(time);
      const active = menu ? demo : game.rocks;
      for (const rock of [...active].sort((a, b) => dot(b.p, forward) - dot(a.p, forward))) drawRock(rock, time, menu);
      if (!menu) {
        const muzzle = ship(recoil, game.weapon);
        drawEffects(dt, muzzle);
        radarDisplay(active, yaw, time);
      }
    }

    resize();
    return { draw, resize, effect, closestOffscreen, reset: () => { effects.length = 0; } };
  }

  return { init };
})();
