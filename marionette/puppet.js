/* Draws the puppeteer: head, arms, two five-fingered hands, and a string to each held card. */
(function () {
  const H = 690, ZERO = 405, reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Profit to height. Compressed, so +5% is visible and +200% still fits.
  const yOf = p => Math.max(232, Math.min(512, ZERO - 43 * Math.asinh(p / 5)));
  const st = Array.from({ length: 10 }, () => ({ y: null, sway: 0, v: 0, lx: 0, ly: 0, look: 0, mood: 0 }));

  function draw(cv, W, C, now, items) {
    const dpr = Math.min(3, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = H * dpr; }
    const g = cv.getContext('2d'), still = reduce.matches;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.lineCap = g.lineJoin = 'round';

    // Scale and break-even line
    g.font = '13px Geist,system-ui,sans-serif'; g.textBaseline = 'middle';
    for (const p of [100, 50, 25, 10, 0, -10, -20]) {
      const y = yOf(p); g.fillStyle = p > 0 ? C.up : p < 0 ? C.down : C.ink; g.fillText((p > 0 ? '+' : '') + p + '%', 12, y);
    }
    g.strokeStyle = C.dim; g.lineWidth = 1; g.beginPath(); g.moveTo(58, ZERO + .5); g.lineTo(W, ZERO + .5); g.stroke();

    const slot = (W - 64) / 10, cx = W / 2, layout = [];
    const capsule = (a, b, r) => {
      const an = Math.atan2(b[1] - a[1], b[0] - a[0]), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      g.save(); g.translate(a[0], a[1]); g.rotate(an);
      const gr = g.createLinearGradient(0, -r, 0, r); gr.addColorStop(0, C.steel2); gr.addColorStop(1, C.steel);
      g.fillStyle = gr; g.strokeStyle = C.edge; g.lineWidth = 2; g.beginPath(); g.roundRect(-r, -r, L + 2 * r, 2 * r, r); g.fill(); g.stroke();
      g.lineWidth = 1.5; g.beginPath(); g.moveTo(L * .32, 0); g.lineTo(L * .68, 0); g.stroke(); g.restore();
    };
    const joint = (p, r) => { g.fillStyle = C.edge; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); g.fillStyle = C.steel; g.beginPath(); g.arc(p[0], p[1], r * .5, 0, 7); g.fill(); g.fillStyle = C.edge; g.beginPath(); g.arc(p[0], p[1], r * .18, 0, 7); g.fill(); };

    let eye = 0, happy = false;
    const tips = items.map((it, i) => {
      const s = st[i], hand = i < 5 ? 0 : 1, k = i % 5, px = W * (hand ? .755 : .245), breathe = still ? 0 : Math.sin(now / 1300 + i * .8) * 2.5;
      const targetY = it.held ? yOf(it.pct) : null, slotX = 64 + slot * (i + .5);
      if (it.held) {
        if (s.y === null) s.y = still ? targetY : 200;
        const d = targetY - s.y; s.y += still ? d : d * .07; s.v += d * .012;
      } else s.y = null;
      s.v += -s.sway * .02; s.v *= .955; s.sway = still ? 0 : Math.max(-26, Math.min(26, s.sway + s.v));
      const spread = (k - 2) * Math.min(56, slot * .52), droop = [0, 26, 36, 24, 0][k];
      const curl = it.held ? 0 : -22;
      return { base: [px + (k - 2) * 25, 112 - Math.abs(k - 2) * 7], tip: [px + spread * (it.held ? 1 : .9), 178 + droop + curl + breathe + s.sway * .12], slotX, s, out: k === 2 ? (hand ? 1 : -1) : Math.sign(k - 2) };
    });

    // Strings sit behind the hands
    tips.forEach((t, i) => {
      const it = items[i], s = t.s; let end, col;
      if (it.held) { end = [t.slotX, s.y]; col = it.pct >= 0 ? C.up : C.down; s.look = 0; }
      else if (it.look) {
        if (!s.look) { s.lx = t.tip[0]; s.ly = t.tip[1]; } s.look = 1;
        s.lx += (it.look - s.lx) * .12; s.ly += (H - 66 - s.ly) * .12; end = [s.lx, s.ly]; col = C.dim;
      } else { s.look = 0; return; }
      const [x0, y0] = t.tip, [x1, y1] = end, sag = s.sway + (still ? 0 : Math.sin(now / 900 + i) * 3);
      const path = () => { g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(x0 + sag, y0 + (y1 - y0) * .4, x1 - sag * .5, y0 + (y1 - y0) * .6, x1, y1); };
      g.strokeStyle = col; g.lineWidth = it.held ? 3 : 1.5; path(); g.stroke();
      if (it.held) { g.strokeStyle = C.card; g.globalAlpha = .55; g.lineWidth = 1; g.setLineDash([3, 5]); path(); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      g.fillStyle = C.edge; g.beginPath(); g.roundRect(x1 - 7, y1 - 4, 14, 8, 2); g.fill();
      layout[i] = it.held ? { x: t.slotX - slot / 2 + 4, y: s.y + 3, w: slot - 8, r: s.sway * .12 } : null;
    });

    // Arms
    for (const d of [-1, 1]) {
      const sh = [cx + d * 58, 76], el = [cx + d * Math.min(140, W * .13), 34], wr = [cx + d * (W * .255 - 50), 62];
      capsule(sh, el, 9); capsule(el, wr, 9); joint(el, 13);
    }
    // Hands
    for (const h of [0, 1]) {
      const px = W * (h ? .755 : .245);
      for (const k of [0, 4, 1, 3, 2]) {
        const t = tips[h * 5 + k], [bx, by] = t.base, [tx, ty] = t.tip, w = [tx + t.out * 3, ty - 24];
        // Two-bone reach from knuckle to the last joint, bending outward
        const dx = w[0] - bx, dy = w[1] - by, D = Math.max(1, Math.hypot(dx, dy)), l = Math.max(34, D / 2 + 3), q = Math.sqrt(Math.max(0, l * l - D * D / 4));
        const nx = -dy / D, ny = dx / D, sg = Math.sign(nx * t.out) || 1, m = [bx + dx / 2 + nx * sg * q, by + dy / 2 + ny * sg * q];
        capsule([bx, by], m, 7.5); capsule(m, w, 6.5); capsule(w, [tx, ty - 5], 5);
        joint([bx, by], 9); joint(m, 7); joint(w, 5.5);
      }
      const gr = g.createLinearGradient(0, 38, 0, 112); gr.addColorStop(0, C.steel2); gr.addColorStop(1, C.steel);
      g.fillStyle = gr; g.strokeStyle = C.edge; g.lineWidth = 2.5; g.beginPath(); g.moveTo(px - 52, 40);
      g.quadraticCurveTo(px, 30, px + 52, 40); g.quadraticCurveTo(px + 70, 46, px + 66, 76); g.quadraticCurveTo(px + 58, 106, px, 110); g.quadraticCurveTo(px - 58, 106, px - 66, 76); g.quadraticCurveTo(px - 70, 46, px - 52, 40); g.fill(); g.stroke();
      g.fillStyle = C.edge; g.beginPath(); g.roundRect(px - 27, 52, 54, 30, 7); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '600 13px Geist,system-ui,sans-serif'; g.fillText(h ? 'Right' : 'Left', px, 68); g.textAlign = 'left';
      joint([px - (h ? 1 : -1) * 56, 54], 10);
    }
    // Last result, shown at the fingertip for a few seconds after a sale
    items.forEach((it, i) => {
      if (!it.flash) return;
      const [x, y] = tips[i].tip, txt = it.flash; g.font = '600 13px Geist,system-ui,sans-serif';
      const w = g.measureText(txt).width + 14; g.fillStyle = it.flashUp ? C.up : C.down; g.beginPath(); g.roundRect(x - w / 2, y + 6, w, 22, 4); g.fill();
      g.fillStyle = C.card; g.textAlign = 'center'; g.fillText(txt, x, y + 17.5); g.textAlign = 'left';
      eye = i < 5 ? -1 : 1; if (it.flashUp) happy = true;
    });
    if (!eye) { const k = items.findIndex(i => i.look); if (k >= 0) eye = k < 5 ? -.6 : .6; }

    // Head: a drumhead face that glances at whichever hand is busy
    const hy = 88, s0 = st[0]; s0.mood += (eye - s0.mood) * .06;
    const gr = g.createRadialGradient(cx - 18, hy - 22, 6, cx, hy, 62); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#d5d9dd');
    g.fillStyle = gr; g.strokeStyle = '#15181c'; g.lineWidth = 9; g.beginPath(); g.arc(cx, hy, 58, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = C.steel; g.lineWidth = 1; g.beginPath(); g.arc(cx, hy, 63.5, 0, 7); g.stroke();
    g.strokeStyle = '#15181c'; g.lineWidth = 4; const ex = cx + s0.mood * 13, blink = !still && now % 4300 < 130;
    for (const d of [-1, 1]) {
      const x = ex + d * 17; g.beginPath();
      if (happy) g.arc(x, hy + 7, 8, Math.PI * 1.1, Math.PI * 1.9); else if (blink) { g.moveTo(x - 4, hy + 5); g.lineTo(x + 4, hy + 5); } else { g.moveTo(x - 8, hy + 2); g.lineTo(x + 8, hy + 2); }
      g.stroke();
    }
    return layout;
  }
  self.Puppet = { draw };
})();
