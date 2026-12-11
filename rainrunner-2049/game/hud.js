(() => {
  const { clamp, cooldowns } = Rainrunner;
  const { draw, width } = RainPixel;
  const colors = { paper: "#d5ebeb", gold: "#ffc475", cyan: "#80f3ed", muted: "#8ba9b0", ink: "#101922" };
  const slots = [
    ["blaster", "F", "#ffb873", "000000000C1E1F0E0400000000"],
    ["scanner", "Q", "#84edde", "000E11151B15110E00000000"],
    ["dash", "SPACE", "#c6a7ff", "03060C1E060C081000000000"],
    ["patch", "E", "#a0efaa", "000C0C3F3F0C0C0000000000"]
  ];
  const objectives = {
    investigate: ["TRACE THE BASELINE", "SCAN THE AMBER SIGNALS"],
    ambush: ["REPLICANT AMBUSH", "CLEAR THE MARKET"],
    extract: ["EXTRACTION OPEN", "FOLLOW THE GREEN BEACON"]
  };

  class HUD {
    constructor(ctx) {
      this.ctx = ctx;
      this.art = {};
      this.hit = [];
    }

    async load() {
      await Promise.all(["title", "logo", "portrait", "frame", "market", "victory", "defeat", "selector"].map(id => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => { this.art[id] = img; resolve(); };
        img.onerror = reject;
        const path = `processed/${id}.webp`;
        img.src = window.OFFLINE_TEXTURES?.[path] || `assets/${path}`;
      })));
    }

    text(str, x, y, scale = 1, color = colors.paper, align = "left") {
      const origin = align === "center" ? x - width(str, scale) / 2 : align === "right" ? x - width(str, scale) : x;
      draw(this.ctx, str, origin + scale, y + scale, scale, "#080d13");
      draw(this.ctx, str, origin, y, scale, color);
    }

    frame(x, y, w, h, fill = "#111c27ef") {
      const c = this.ctx, f = this.art.frame, corner = 10;
      c.fillStyle = fill;
      c.fillRect(x + 2, y + 2, w - 4, h - 4);
      if (!f) return;
      const tile = 10, xs = [x, x + corner, x + w - corner], ys = [y, y + corner, y + h - corner];
      const ws = [corner, w - corner * 2, corner], hs = [corner, h - corner * 2, corner];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        if (i === 1 && j === 1) continue;
        c.drawImage(f, [0, tile, f.width - tile][i], [0, tile, f.height - tile][j],
          [tile, f.width - tile * 2, tile][i], [tile, f.height - tile * 2, tile][j],
          xs[i], ys[j], ws[i], hs[j]);
      }
    }

    target(id, x, y, w, h) { this.hit.push({ id, x, y, w, h }); }

    at(x, y) {
      return this.hit.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    }

    begin(w, h) {
      this.w = w;
      this.h = h;
      this.hit = [];
      this.ctx.imageSmoothingEnabled = false;
    }

    choice(id, text, y, bright = false) {
      const x = this.w / 2, span = Math.max(162, width(text, 2) + 52);
      this.text(text, x, y, 2, bright ? colors.gold : colors.paper, "center");
      const selector = this.art.selector;
      if (bright && selector) {
        const height = Math.round(25 * selector.height / selector.width);
        this.ctx.drawImage(selector, Math.round(x - width(text, 2) / 2 - 34), Math.round(y + (14 - height) / 2), 25, height);
      }
      this.target(id, x - span / 2, y - 8, span, 34);
    }

    title(t, ready, error) {
      const { ctx: c, w, h } = this, art = this.art.title;
      c.fillStyle = "#080e16";
      c.fillRect(0, 0, w, h);
      if (art) {
        const s = Math.max(w / art.width, h / art.height);
        const dw = art.width * s, dh = art.height * s;
        c.drawImage(art, (w - dw) * (w < 550 ? .90 : .5), (h - dh) / 2, dw, dh);
      }
      const haze = c.createLinearGradient(0, 0, 0, h);
      haze.addColorStop(0, "#070d15d9");
      haze.addColorStop(.37, "#09121f18");
      haze.addColorStop(.60, "#07101e22");
      haze.addColorStop(1, "#080e16fa");
      c.fillStyle = haze;
      c.fillRect(0, 0, w, h);
      const logo = this.art.logo, lw = Math.min(w * .88, 570), lh = lw * 150 / 440;
      this.text("CASE FILE 09  /  NEW LOS ANGELES", w / 2, Math.round(h * .15), w >= 600 ? 2 : 1, colors.gold, "center");
      if (logo) c.drawImage(logo, Math.round((w - lw) / 2), Math.round(h * .2), Math.round(lw), Math.round(lh));
      else this.text("RAINRUNNER 2049", w / 2, h * .25, 2, colors.cyan, "center");
      const y = Math.round(h * .76);
      if (ready) {
        this.choice("start", "PRESS START", y, Math.floor(t * 2) % 3 !== 2);
        this.text("ENTER / TAP", w / 2, y + 28, 1, colors.muted, "center");
      } else this.text(error ? "SIGNAL UNAVAILABLE" : "TUNING RECEIVER", w / 2, y, 2, colors.gold, "center");
      this.text("THE NIGHT MARKET INCIDENT", w / 2, h - 32, 1, colors.paper, "center");
    }

    mute(muted) {
      const c = this.ctx, x = this.w - 37;
      this.frame(x, 12, 25, 25);
      c.fillStyle = muted ? colors.muted : colors.cyan;
      c.fillRect(x + 6, 22, 4, 5);
      c.fillRect(x + 10, 20, 2, 9);
      c.fillRect(x + 12, 18, 2, 13);
      if (!muted) { c.fillRect(x + 17, 21, 2, 7); c.fillRect(x + 20, 19, 1, 11); }
      else { c.fillRect(x + 17, 24, 5, 2); }
      this.target("mute", x - 5, 8, 35, 34);
    }

    marker(x, y, color, filled = true) {
      const c = this.ctx;
      c.fillStyle = color;
      for (let j = -4; j <= 4; j++) {
        const span = 4 - Math.abs(j);
        if (filled) c.fillRect(x - span, y + j, span * 2 + 1, 1);
        else { c.fillRect(x - span, y + j, 1, 1); c.fillRect(x + span, y + j, 1, 1); }
      }
    }

    map(m, x, y, w, h) {
      const c = this.ctx, dx = w / 2 - 9, dy = h / 2 - 11, cx = x + w / 2, cy = y + h / 2 + 2;
      this.frame(x, y, w, h, "#14242e");
      const p = (a, b) => [Math.round(cx + (a - b) * dx / 100), Math.round(cy + (a + b - 100) * dy / 100)];
      c.beginPath(); c.moveTo(...p(0, 0)); c.lineTo(...p(100, 0)); c.lineTo(...p(100, 100)); c.lineTo(...p(0, 100)); c.closePath();
      c.fillStyle = "#273c4c"; c.fill();
      if (this.art.market) {
        c.save();
        c.clip();
        c.globalAlpha = .72;
        c.drawImage(this.art.market, 58, 237, 1420, 700, cx - dx, cy - dy, dx * 2, dy * 2);
        c.restore();
      }
      c.strokeStyle = "#526a73"; c.stroke();
      const dot = (o, color, size) => {
        const [u, v] = p(o.x, o.y);
        c.fillStyle = color; c.fillRect(u - (size >> 1), v - (size >> 1), size, size);
      };
      for (const e of m.evidence) if (!e.logged) dot(e, colors.gold, 3);
      for (const e of m.enemies) dot(e, e.spec.color, 3);
      if (m.phase === "extract") dot(m.exit, "#83f5ad", 4);
      dot(m.player, "#e6ffff", 3);
    }

    meter(x, y, w, h, value, high, low) {
      const c = this.ctx, n = Math.floor(w * clamp(value, 0, 1));
      c.fillStyle = "#0a1017"; c.fillRect(x, y, w, h);
      c.fillStyle = low; c.fillRect(x, y, n, h);
      c.fillStyle = high; c.fillRect(x, y, n, 2);
      c.fillStyle = "#14202a65";
      for (let i = 8; i < w; i += 8) c.fillRect(x + i, y, 1, h);
    }

    game(m, clock, transmission, touch, stick) {
      const { ctx: c, w, h } = this, compact = w < 660, thin = h < 495, base = h - (thin ? 66 : compact ? 106 : 118);
      const [heading, detail] = objectives[m.phase] || objectives.extract;
      this.text(heading, 17, 16, compact ? 1 : 2, m.phase === "ambush" ? "#ff897e" : colors.gold);
      this.text(m.phase === "ambush" ? `${m.enemies.length} HOSTILES  /  ${detail}` : detail, 17, compact ? 32 : 39, 1, colors.paper);
      for (let j = 0; j < m.evidence.length; j++) {
        this.marker(22 + 14 * j, compact ? 52 : 61, m.evidence[j].logged ? colors.gold : colors.muted, m.evidence[j].logged);
      }
      const mw = compact ? 82 : 152, mh = compact ? 60 : 105;
      this.map(m, w - mw - 12, compact ? 61 : h - mh - 12, mw, mh);
      const sw = compact || thin ? 45 : 56, plate = compact ? 44 : 72, jump = sw + 3;
      const total = plate + jump * slots.length + 19, x = Math.floor((w - total) / 2), barX = x + plate + 9;
      this.frame(x, base, total, h - base - 10);
      this.frame(x + 4, base + 4, plate, h - base - 18, "#111a24");
      const portraitSize = Math.min(plate - 4, h - base - 22);
      if (this.art.portrait) c.drawImage(this.art.portrait, x + 6, base + 6, portraitSize, portraitSize);
      if (!thin) {
        const codeX = x + 4 + plate / 2;
        this.text("RR-04", codeX, base + (compact ? 51 : 79), 1, colors.gold, "center");
        this.text("CASE 09", codeX, base + (compact ? 62 : 91), 1, colors.cyan, "center");
      }
      const sy = base + 4;
      slots.forEach(([id, key, color, glyph], i) => {
        const bx = barX + i * jump, height = thin ? 31 : 47, pct = m.cooldowns[id] / cooldowns[id];
        this.frame(bx, sy, sw, height, "#202833");
        c.fillStyle = id === "patch" && !m.player.patches ? colors.muted : color;
        (glyph.match(/../g) || []).forEach((line, j) => {
          const row = parseInt(line, 16);
          for (let k = 0; k < 6; k++) if (row & (32 >> k)) c.fillRect(bx + (sw >> 1) - 6 + k * 2, sy + 3 + j * 2, 2, 2);
        });
        if (pct > 0) { c.fillStyle = "#070e19ca"; c.fillRect(bx + 3, sy + 2, sw - 6, height * pct); }
        if (!thin) this.text(key, bx + sw / 2, sy + height - 12, 1, color, "center");
        if (id === "patch") this.text(String(m.player.patches), bx + sw - 10, sy + 5, 1, colors.paper);
        this.target(id, bx, sy - 3, sw, height + 5);
      });
      this.meter(barX, base + (thin ? 37 : 51), jump * 4 - 3, 7, m.player.health / 100, "#ff9a8d", "#b5484e");
      this.meter(barX, base + (thin ? 46 : 61), jump * 4 - 3, 5,
        1 - m.cooldowns.dash / cooldowns.dash, "#95eced", "#2a9ba7");
      if (!thin) {
        this.text(`INTEGRITY ${m.player.health}`, barX, base + 73, 1, colors.paper);
        this.text("EMP CHARGE", barX + jump * 4 - 3, base + 73, 1, colors.cyan, "right");
      }
      if (!thin) {
        this.text("BOLT HEAT", barX, base + 87, 1, colors.gold);
        const heat = Math.ceil(8 * m.cooldowns.blaster / cooldowns.blaster);
        for (let i = 0; i < 8; i++) {
          c.fillStyle = i < heat ? (i < 5 ? "#edb165" : "#f47a6a") : "#344250";
          c.fillRect(barX + 59 + i * 8, base + 88, 6, 4);
        }
      }
      if (transmission && m.time - transmission.start < 5.6) {
        const yy = thin ? 67 : 81, xx = 13, tw = Math.min(w - (compact ? 108 : 30), 490);
        const lines = this.wrap(transmission.text.toUpperCase(), Math.floor((tw - 53) / 6));
        this.frame(xx, yy, tw, 32 + lines.length * 10, "#111c27f5");
        if (this.art.portrait) c.drawImage(this.art.portrait, xx + 5, yy + 6, 27, 27);
        this.text("FIELD COMMS", xx + 39, yy + 9, 1, colors.gold);
        let remaining = Math.max(1, Math.floor((m.time - transmission.start) * 46));
        lines.forEach((line, i) => {
          this.text(line.slice(0, remaining), xx + 39, yy + 23 + i * 10, 1);
          remaining = Math.max(0, remaining - line.length - 1);
        });
      }
      if (touch) {
        const sx = w < 500 ? 58 : 68, jy = base - 53, rad = 30;
        c.strokeStyle = "#7199a1ad";
        c.beginPath(); c.arc(sx, jy, rad, 0, Math.PI * 2); c.stroke();
        this.marker(Math.round(sx + stick.x * 22), Math.round(jy + stick.y * 22), colors.cyan);
        this.target("stick", sx - 38, jy - 38, 76, 76);
      }
    }

    wrap(text, max) {
      const lines = [""];
      for (const word of text.split(" ")) {
        const n = lines.length - 1;
        if (lines[n].length + word.length + 1 > max && lines[n]) lines.push(word);
        else lines[n] += (lines[n] ? " " : "") + word;
      }
      return lines;
    }

    pause(selected) {
      const { ctx: c, w, h } = this, mid = w / 2, y = Math.floor(h * .42), small = w < 500;
      const tint = "#9bf6ee";
      this.hit = [];
      c.fillStyle = "#050c14bb"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#0c1824ce"; c.fillRect(0, y - 37, w, 118);
      c.fillStyle = tint; c.fillRect(0, y - 37, w, 1); c.fillRect(0, y + 80, w, 1);
      this.marker(Math.round(mid), y - 19, tint);
      this.text("SIGNAL HELD", mid, y + 3, small ? 4 : 7, tint, "center");
      this.text("FIELD CHANNEL PAUSED", mid, y + 61, 1, colors.paper, "center");
      this.choice("resume", "RESUME", y + 100, !selected);
      this.choice("start", "RESTART CASE", y + 134, selected);
    }

    result(state, m, elapsed) {
      const { ctx: c, w, h } = this, won = state === "won", art = this.art[won ? "victory" : "defeat"];
      const tint = won ? "#a7f9ff" : "#ff9b98", mid = w / 2;
      const reveal = clamp((elapsed - .25) / .65, 0, 1);
      const ease = 1 - (1 - reveal) ** 3;
      const shade = c.createRadialGradient(mid, h * .46, 20, mid, h * .46, Math.max(w, h) * .62);
      shade.addColorStop(0, "#080c1564");
      shade.addColorStop(1, "#050914eb");
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
      c.save();
      c.globalAlpha = ease * .24;
      const rays = c.createRadialGradient(mid, h * .47, 7, mid, h * .47, Math.max(w, h) * .52);
      rays.addColorStop(0, tint);
      rays.addColorStop(1, "#13151a00");
      c.fillStyle = rays;
      for (let i = 0; i < 13; i++) {
        const angle = i * 2.39996 + Math.sin(elapsed * .22 + i) * .12, spread = .025 + (i % 3) * .02;
        const r = Math.max(w, h);
        c.beginPath();
        c.moveTo(mid, h * .47);
        c.lineTo(mid + Math.cos(angle - spread) * r, h * .47 + Math.sin(angle - spread) * r);
        c.lineTo(mid + Math.cos(angle + spread) * r, h * .47 + Math.sin(angle + spread) * r);
        c.fill();
      }
      const pw = Math.min(640, w - 20, h * 1.08) * (.9 + .1 * ease);
      const ph = pw * art.height / art.width;
      const top = (h - ph) * .41 + (1 - ease) * 17;
      c.globalAlpha = ease;
      c.drawImage(art, Math.round(mid - pw / 2), Math.round(top), Math.round(pw), Math.round(ph));
      const scale = Math.max(2, Math.floor(pw / 105)), statScale = pw > 500 ? 2 : 1;
      this.text(won ? "CASE CLOSED" : "SIGNAL LOST", mid, top + ph * .33, scale, tint, "center");
      this.text(won ? "SECTOR 09 / EXTRACTION CONFIRMED" : "SECTOR 09 / LINK TERMINATED", mid, top + ph * .49, 1, colors.paper, "center");
      const count = 1 - (1 - clamp((elapsed - .7) / 1.45, 0, 1)) ** 2;
      const seconds = Math.floor(m.time * count), accuracy = m.shots ? Math.round(100 * m.hits / m.shots * count) : 0;
      const two = value => String(value).padStart(2, "0");
      const stats = [["TIME", two(Math.floor(seconds / 60)) + ":" + two(seconds % 60)],
        ["ACCURACY", accuracy + "%"], ["CLUES", Math.floor(m.found * count) + "/" + m.evidence.length]];
      stats.forEach(([label, value], i) => {
        const sx = mid + (i - 1) * pw * .22;
        this.text(label, sx, top + ph * .61, 1, tint, "center");
        this.text(value, sx, top + ph * .69, statScale, colors.paper, "center");
      });
      if (reveal > .52) this.choice("start", "REDEPLOY", top + ph + 18, true);
      c.restore();
    }
  }
  window.RainHUD = HUD;
})();
