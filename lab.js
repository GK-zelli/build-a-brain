/* ============================================================
   lab.js — the two "look inside" panels.

   1. ZOOM  — click one neuron and watch, one slow step at a
      time, exactly what it does with what it hears.
   2. SIGNAL LAB — set the 28 input neurons yourself and push
      your signal through the brain stage by stage.

   Neither panel changes how the brain works or learns. They
   only ask brain.trace() to redo the thinking and keep the
   working out, then draw it.

   >>> You do not need to edit this file. <<<
   ============================================================ */

const Lab = {

  MONO: '9.5px ui-monospace, Menlo, Consolas, monospace',
  BIG:  '11px ui-monospace, Menlo, Consolas, monospace',
  POS: '#4fd1a5',          // a wire that pushes the total up
  NEG: '#ff8a78',          // a wire that pulls it down
  LAST: 6,                 // both panels have 7 steps: 0..6
  STEP_MS: 2600,           // how long "Play slowly" waits per step

  api: null,
  x: null,        // the 28 input activations currently being shown
  tr: null,       // the full trace of the brain on that input
  info: null,     // one neuron's side of it
  sel: -1,
  zStage: 0,
  lStage: 0,
  reveal: 0,      // how many wires have arrived, during zoom step 3
  timer: null,
  raf: 0,
  playing: null,

  /* ---------------------------------------------------------- */

  init(api) {
    this.api = api;
    this.setColor(Colors.randomColor());
    this.buildSliders();
    this.buildDots('zoomDots');
    this.buildDots('labDots');

    const $ = (id) => document.getElementById(id);

    $('btnZoom').addEventListener('click', () => this.zoom(this.loudest()));
    $('btnLab').addEventListener('click', () => this.openLab());

    $('zoomClose').addEventListener('click', () => this.close());
    $('labClose').addEventListener('click', () => this.close());
    $('zoomOverlay').addEventListener('click', (e) => { if (e.target.id === 'zoomOverlay') this.close(); });
    $('labOverlay').addEventListener('click', (e) => { if (e.target.id === 'labOverlay') this.close(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.close(); return; }
      // Left/right step through, unless they are dragging a slider.
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') this.nudge(1);
      if (e.key === 'ArrowLeft') this.nudge(-1);
    });

    $('zoomPrev').addEventListener('click', () => { this.stopPlay(); this.zoomGo(this.zStage - 1); });
    $('zoomNext').addEventListener('click', () => { this.stopPlay(); this.zoomGo(this.zStage + 1); });
    $('zoomPlay').addEventListener('click', () => this.togglePlay('zoom'));
    $('labPrev').addEventListener('click', () => { this.stopPlay(); this.labGo(this.lStage - 1); });
    $('labNext').addEventListener('click', () => { this.stopPlay(); this.labGo(this.lStage + 1); });
    $('labPlay').addEventListener('click', () => this.togglePlay('lab'));

    $('zoomPick').addEventListener('input', (e) => { this.setColor(this.hex2hsv(e.target.value)); this.zoomGo(this.zStage); });
    $('zoomRandom').addEventListener('click', () => {
      const c = Colors.randomColor();
      $('zoomPick').value = this.hsv2hex(c);
      this.setColor(c);
      this.zoomGo(this.zStage);
    });
    $('zoomOther').addEventListener('click', () => this.zoom(this.anotherNeuron()));

    $('labLoad').addEventListener('click', () => { this.setColor(this.hex2hsv($('labPick').value)); this.labGo(this.lStage); });
    $('labZero').addEventListener('click', () => { this.x.fill(0); this.afterX(); });
    $('labRand').addEventListener('click', () => { this.setColor(Colors.randomColor()); this.labGo(this.lStage); });
    $('labOne').addEventListener('click', () => {
      this.x.fill(0);
      this.x[Math.floor(HUE_N / 4)] = 2;      // one hue neuron, flat out
      this.afterX();
    });

    window.addEventListener('resize', () => {
      if (this.isOpen('zoomOverlay')) this.drawZoom();
      if (this.isOpen('labOverlay')) this.drawLab();
    });
  },

  /* ---- small helpers -------------------------------------- */

  $(id) { return document.getElementById(id); },
  isOpen(id) { return this.$(id).classList.contains('open'); },

  hex2hsv(hex) {
    return Colors.rgb2hsv(
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255
    );
  },

  hsv2hex(c) {
    const rgb = Colors.hsv2rgb(c.h, c.s, c.v);
    const q = (n) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, '0');
    return '#' + q(rgb.r) + q(rgb.g) + q(rgb.b);
  },

  /* What is this input neuron "about"? */
  slotName(i) {
    if (i < HUE_N) return 'hue ' + Math.round(Code.hueCenter(i)) + '°';
    if (i < HUE_N + SAT_N) return 'vivid ' + Code.linCenter(i - HUE_N, SAT_N).toFixed(1);
    return 'bright ' + Code.linCenter(i - HUE_N - SAT_N, VAL_N).toFixed(1);
  },

  slotMax(i) { return i < HUE_N ? 2 : 1; },

  ord(n) {
    if (n % 100 >= 11 && n % 100 <= 13) return 'th';
    return ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  },

  poolName(p) { return p === POOL_CHROMA ? 'colour' : 'brightness'; },
  poolColor(p) { return p === POOL_CHROMA ? '#7fd4ff' : '#ffd27f'; },

  prep(cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = cv.getBoundingClientRect();
    const W = Math.max(1, Math.floor(rect.width * dpr));
    const H = Math.max(1, Math.floor(rect.height * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  },

  dot(ctx, x, y, r, fill, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  /* One bar per value. Handles negative values by putting zero
     in the middle. Returns where the zero line ended up. */
  bars(ctx, x0, x1, top, bot, vals, colorOf, alphaOf) {
    const th = Viz.theme;
    let peak = 1e-9, hasNeg = false;
    for (let i = 0; i < vals.length; i++) {
      peak = Math.max(peak, Math.abs(vals[i]));
      if (vals[i] < -1e-12) hasNeg = true;
    }
    const zy = hasNeg ? (top + bot) / 2 : bot;
    const scale = (hasNeg ? (bot - top) / 2 : (bot - top)) / peak;
    const gw = (x1 - x0) / vals.length;

    ctx.strokeStyle = th.axis;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, zy); ctx.lineTo(x1, zy); ctx.stroke();

    for (let i = 0; i < vals.length; i++) {
      const bh = vals[i] * scale;
      ctx.fillStyle = colorOf(i);
      ctx.globalAlpha = alphaOf ? alphaOf(i) : 0.9;
      ctx.fillRect(x0 + i * gw, bh >= 0 ? zy - bh : zy,
                   Math.max(1, gw - 1.2), Math.max(1, Math.abs(bh)));
    }
    ctx.globalAlpha = 1;
    return { zy, peak, gw };
  },

  caption(ctx, x0, x1, y, text) {
    ctx.fillStyle = Viz.theme.dim;
    ctx.font = this.MONO;
    ctx.textAlign = 'center';
    ctx.fillText(text, (x0 + x1) / 2, y);
  },

  /* ---- what is being shown -------------------------------- */

  setColor(c) {
    this.x = Float64Array.from(Code.encode(c));
    this.afterX();
  },

  /* Call after this.x changes by any route. */
  afterX() {
    this.syncSliders();
    this.retrace();
    this.mirror();
    if (this.isOpen('zoomOverlay')) { this.drawZoom(); this.zoomWrite(); }
    if (this.isOpen('labOverlay')) { this.drawLab(); this.labWrite(); }
  },

  retrace() {
    this.tr = this.api.brain.trace(this.x);
    this.info = this.sel >= 0 ? this.api.brain.inspectNeuron(this.sel, this.tr) : null;
  },

  /* Put this state onto the big picture behind the panel, so the
     two agree. During the signal lab we only fill in as much of
     it as the current step has reached. */
  mirror() {
    const b = this.api.brain, tr = this.tr;
    b.inp.set(tr.x);
    if (this.isOpen('labOverlay')) {
      const st = this.lStage;
      if (st <= 1) b.hid.fill(0);
      else if (st === 2) b.hid.set(tr.raw);
      else if (st === 3) b.hid.set(tr.won);
      else b.hid.set(tr.hid);
      if (st >= 5) b.out.set(tr.out); else b.out.fill(0);
    } else {
      b.hid.set(tr.hid);
      b.out.set(tr.out);
    }
    this.api.redraw();
  },

  loudest() {
    const b = this.api.brain;
    let best = -1, peak = -1;
    for (let j = 0; j < b.nHid; j++) {
      if (b.alive[j] === 0) continue;
      if (this.tr.hid[j] > peak) { peak = this.tr.hid[j]; best = j; }
    }
    return best;
  },

  anotherNeuron() {
    const b = this.api.brain;
    const firing = [], quiet = [];
    for (let j = 0; j < b.nHid; j++) {
      if (b.alive[j] === 0 || j === this.sel) continue;
      (this.tr.hid[j] > 0 ? firing : quiet).push(j);
    }
    const from = firing.length ? firing : quiet;
    return from.length ? from[Math.floor(Math.random() * from.length)] : this.sel;
  },

  /* ---- steps and playback --------------------------------- */

  buildDots(id) {
    let html = '';
    for (let s = 0; s <= this.LAST; s++) html += '<i></i>';
    this.$(id).innerHTML = html;
  },

  setDots(id, stage) {
    const kids = this.$(id).children;
    for (let s = 0; s < kids.length; s++) {
      kids[s].className = s === stage ? 'on' : (s < stage ? 'done' : '');
    }
  },

  nudge(dir) {
    if (this.isOpen('zoomOverlay')) { this.stopPlay(); this.zoomGo(this.zStage + dir); }
    else if (this.isOpen('labOverlay')) { this.stopPlay(); this.labGo(this.lStage + dir); }
  },

  togglePlay(which) {
    if (this.playing) { this.stopPlay(); return; }
    const at = () => (which === 'zoom' ? this.zStage : this.lStage);
    const go = (s) => (which === 'zoom' ? this.zoomGo(s) : this.labGo(s));
    if (at() >= this.LAST) go(0);
    this.playing = which;
    this.$(which === 'zoom' ? 'zoomPlay' : 'labPlay').textContent = 'Pause';
    const next = () => {
      if (at() >= this.LAST) { this.stopPlay(); return; }
      go(at() + 1);
      this.timer = setTimeout(next, this.STEP_MS);
    };
    this.timer = setTimeout(next, this.STEP_MS);
  },

  stopPlay() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.playing) {
      this.$(this.playing === 'zoom' ? 'zoomPlay' : 'labPlay').textContent = 'Play slowly';
      this.playing = null;
    }
  },

  close() {
    if (!this.isOpen('zoomOverlay') && !this.isOpen('labOverlay')) return;
    this.stopPlay();
    cancelAnimationFrame(this.raf);
    this.$('zoomOverlay').classList.remove('open');
    this.$('labOverlay').classList.remove('open');
    Viz.highlight = -1;
    this.mirror();
  },

  /* ======================================================== */
  /* ZOOM                                                     */
  /* ======================================================== */

  zoom(j) {
    if (j < 0) return;
    this.api.stopTraining();
    this.stopPlay();
    this.sel = j;
    Viz.highlight = j;
    this.retrace();
    // Show which colour the panel is talking about.
    this.$('zoomPick').value = this.hsv2hex(Code.decode(this.x));
    this.$('labOverlay').classList.remove('open');
    this.$('zoomOverlay').classList.add('open');
    this.zoomGo(0);
  },

  zoomGo(s) {
    this.zStage = Math.max(0, Math.min(this.LAST, s));
    this.retrace();
    cancelAnimationFrame(this.raf);
    if (this.zStage === 2) this.revealWires(); else this.drawZoom();
    this.zoomWrite();
    this.mirror();
  },

  /* Let the wires arrive one at a time, slowly, so the running
     total can be watched climbing and falling. */
  revealWires() {
    const n = this.info.conns.length;
    const per = 260;
    const t0 = performance.now();
    this.reveal = 0;
    const tick = (t) => {
      this.reveal = Math.min(n, (t - t0) / per);
      this.drawZoom();
      if (this.reveal < n) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  },

  drawZoom() {
    const { ctx, w, h } = this.prep(this.$('zoomCv'));
    const th = Viz.theme, tr = this.tr, i = this.info, st = this.zStage;
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, w, h);
    if (!i) return;

    const conns = i.conns;
    const n = conns.length;
    const lx = Math.min(120, w * 0.20);
    const nx = w * 0.44, ny = h * 0.5;
    const top = 24, bot = h - 30;
    const step = n > 1 ? (bot - top) / (n - 1) : 0;
    const rowY = (k) => (n > 1 ? top + k * step : ny);

    const showAct = st >= 1;
    const lit = st === 2 ? Math.floor(this.reveal) : (st >= 3 ? n : 0);

    /* the wires coming in */
    ctx.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      const c = conns[k], y = rowY(k);
      ctx.lineWidth = 0.7 + Math.abs(c.w) * 3.2;
      if (k < lit) {
        const mag = Math.min(0.75, 0.25 + Math.abs(c.contrib) * 2.4);
        ctx.strokeStyle = (c.contrib >= 0 ? 'rgba(79,209,165,' : 'rgba(255,138,120,') + mag.toFixed(3) + ')';
      } else {
        ctx.strokeStyle = th.wire + '0.26)';
      }
      ctx.beginPath();
      ctx.moveTo(lx + 8, y);
      ctx.quadraticCurveTo((lx + nx) / 2, y, nx - 24, ny);
      ctx.stroke();
    }

    /* the input neurons it listens to */
    ctx.font = this.MONO;
    for (let k = 0; k < n; k++) {
      const c = conns[k], y = rowY(k);
      const act = showAct ? Math.min(1, c.x / 2) : 0;
      this.dot(ctx, lx, y, 3.5 + act * 4.5, Viz.slotColor(c.i),
               showAct ? (c.x > 0.05 ? 0.95 : 0.3) : 0.45);
      ctx.textAlign = 'left';
      ctx.fillStyle = th.dim;
      ctx.fillText(this.slotName(c.i), 3, y + 3);
      if (showAct) {
        ctx.textAlign = 'right';
        ctx.fillStyle = c.x > 0.05 ? th.text : th.dim;
        ctx.fillText(c.x.toFixed(2), lx - 9, y + 3);
      }
    }

    /* the neuron */
    const strength = st >= 4 ? (i.fired ? 1 : 0.1) : (i.raw > 0 && st >= 3 ? 0.6 : 0.28);
    const r = 20 + 12 * strength;
    const pc = this.poolColor(i.pool);
    this.dot(ctx, nx, ny, r, i.alive ? pc : '#000', i.alive ? 0.14 + 0.5 * strength : 0.22);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = i.alive ? pc : th.dim;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(nx, ny, r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = th.text;
    ctx.font = this.BIG;
    ctx.textAlign = 'center';
    ctx.fillText('#' + i.j, nx, ny + 4);

    /* the right-hand half, which changes with the step */
    const rx0 = nx + r + 26, rx1 = w - 14;

    if (st === 2 || st === 3) {
      /* running total, as a waterfall lined up with the wires */
      let run = 0, maxAbs = 1e-6;
      for (let k = 0; k < n; k++) {
        run += conns[k].contrib;
        maxAbs = Math.max(maxAbs, Math.abs(run), Math.abs(conns[k].contrib));
      }
      const zx = rx0 + (rx1 - rx0) * 0.42;
      const sc = Math.min(rx1 - zx, zx - rx0) / (maxAbs * 1.1);

      ctx.strokeStyle = th.axis;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(zx, top - 10); ctx.lineTo(zx, bot + 10); ctx.stroke();
      ctx.fillStyle = th.dim;
      ctx.font = this.MONO;
      ctx.textAlign = 'center';
      ctx.fillText('0', zx, top - 14);

      run = 0;
      let shown = 0;
      for (let k = 0; k < n; k++) {
        const c = conns[k], y = rowY(k);
        const from = run;
        run += c.contrib;
        if (k >= lit) continue;
        shown = run;
        const x0 = zx + from * sc, x1 = zx + run * sc;
        ctx.fillStyle = c.contrib >= 0 ? this.POS : this.NEG;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(Math.min(x0, x1), y - 3.5, Math.max(1.5, Math.abs(x1 - x0)), 7);
        ctx.globalAlpha = 1;
      }
      if (st === 3) shown = i.sum;

      const tx = zx + shown * sc;
      ctx.strokeStyle = th.text;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(tx, top - 8); ctx.lineTo(tx, bot + 8); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = th.text;
      ctx.font = this.BIG;
      ctx.textAlign = 'center';
      ctx.fillText('running total ' + shown.toFixed(3), (rx0 + rx1) / 2, h - 8);
    }

    if (st === 4 && i.pathway) {
      /* everyone on this pathway, loudest first, with the cut-off */
      const p = i.pathway;
      const order = p.members.slice().sort((a, b) => tr.raw[b] - tr.raw[a]);
      const vals = order.map((j) => tr.raw[j]);
      const marked = order.indexOf(i.j);
      this.bars(ctx, rx0, rx1, top, bot, vals,
        (k) => (order[k] === i.j ? th.text : (tr.won[order[k]] > 0 ? pc : th.dim)),
        (k) => (order[k] === i.j ? 1 : (tr.won[order[k]] > 0 ? 0.85 : 0.3)));

      let peak = 1e-9;
      for (const v of vals) peak = Math.max(peak, v);
      const ty = bot - (p.threshold / peak) * (bot - top);
      ctx.strokeStyle = this.NEG;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(rx0, ty); ctx.lineTo(rx1, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = this.NEG;
      ctx.font = this.MONO;
      ctx.textAlign = 'right';
      ctx.fillText('cut-off — only ' + p.k + ' of ' + p.size + ' get through', rx1, Math.max(10, ty - 5));

      if (marked >= 0) {
        const gw = (rx1 - rx0) / vals.length;
        ctx.fillStyle = th.text;
        ctx.textAlign = 'center';
        ctx.fillText('#' + i.j, rx0 + (marked + 0.5) * gw, bot + 12);
      }
      this.caption(ctx, rx0, rx1, h - 8, 'every neuron on the ' + this.poolName(i.pool) + ' pathway, loudest first');
    }

    if (st === 5) {
      /* the winners' shares of the layer */
      const b = this.api.brain;
      const firing = [];
      for (let j = 0; j < b.nHid; j++) if (tr.hid[j] > 0) firing.push(j);
      firing.sort((a, b2) => tr.hid[b2] - tr.hid[a]);
      if (firing.length) {
        const vals = firing.map((j) => tr.hid[j]);
        const marked = firing.indexOf(i.j);
        this.bars(ctx, rx0, rx1, top, bot, vals,
          (k) => (firing[k] === i.j ? th.text : this.poolColor(b.pool[firing[k]])),
          (k) => (firing[k] === i.j ? 1 : 0.6));
        if (marked >= 0) {
          const gw = (rx1 - rx0) / vals.length;
          ctx.fillStyle = th.text;
          ctx.font = this.MONO;
          ctx.textAlign = 'center';
          ctx.fillText('#' + i.j, rx0 + (marked + 0.5) * gw, bot + 12);
        }
        this.caption(ctx, rx0, rx1, h - 8,
          firing.length + ' neurons fired, and their shares add up to 1');
      } else {
        this.caption(ctx, rx0, rx1, ny, 'nothing fired at all for this input');
      }
    }

    if (st === 6) {
      const y = i.outWeights;
      if (i.outPeak > 1e-9) {
        this.bars(ctx, rx0, rx1, top, bot - 42, Array.from(y).map((v) => Math.max(0, v)),
          (o) => Viz.slotColor(o), () => 0.9);
        const c = Colors.hsv2rgb(i.votes.h, i.votes.s, i.votes.v);
        ctx.fillStyle = Colors.css(c);
        ctx.fillRect(rx0, bot - 32, rx1 - rx0, 26);
        ctx.strokeStyle = th.axis;
        ctx.lineWidth = 1;
        ctx.strokeRect(rx0, bot - 32, rx1 - rx0, 26);
        this.caption(ctx, rx0, rx1, h - 8, 'the colour this one neuron votes for');
      } else {
        this.caption(ctx, rx0, rx1, ny, 'no learned synapses yet — train the brain first');
      }
    }
  },

  zoomWrite() {
    const i = this.info;
    if (!i) return;
    const p = i.pathway || { size: 0, k: 0, threshold: 0, fired: 0 };
    this.$('zoomTitle').textContent = 'Neuron #' + i.j;
    this.$('zoomPool').textContent = this.poolName(i.pool) + ' pathway' + (i.alive ? '' : ' · lesioned');
    this.$('zoomStep').textContent = 'step ' + (this.zStage + 1) + ' / ' + (this.LAST + 1);
    this.setDots('zoomDots', this.zStage);
    this.$('zoomText').innerHTML = this.zoomStory();
    this.$('zoomNums').innerHTML = this.rows([
      ['wires coming in', i.conns.length + ' of ' + (i.pool === POOL_CHROMA ? HUE_N : SAT_N + VAL_N)],
      ['total it heard', i.sum.toFixed(3)],
      ['after "no negatives"', i.raw.toFixed(3)],
      ['cut-off to fire', p.threshold.toFixed(3)],
      ['came', i.rank + this.ord(i.rank) + ' of ' + p.size],
      ['fires for this colour?', i.fired ? 'yes' : 'no'],
      ['share of the layer', (i.activity * 100).toFixed(1) + '%'],
      ['times fired in training', Math.round(i.firedTimes).toLocaleString()]
    ]);
  },

  zoomStory() {
    const i = this.info;
    const p = i.pathway || { size: 0, k: 0 };
    const path = this.poolName(i.pool);
    const heard = i.pool === POOL_CHROMA
      ? 'the ' + HUE_N + ' hue neurons'
      : 'the ' + (SAT_N + VAL_N) + ' vividness and brightness neurons';

    switch (this.zStage) {
      case 0: return `This is neuron <b>#${i.j}</b>. It sits on the <b>${path} pathway</b>, so the only
        inputs it is allowed to hear are ${heard} — and of those it happens to be wired to just
        <b>${i.conns.length}</b>. That is the sparse wiring you chose. No neuron in here hears everything.`;
      case 1: return `Now a colour is being shown to the brain, and those ${i.conns.length} inputs are
        firing by the amounts on the left. Bigger dot, harder firing. This neuron has no idea what the
        colour <i>is</i> — these few numbers are everything it will ever get.`;
      case 2: return `Every wire has a strength: a number that can be positive or negative. The neuron
        multiplies each input by its wire and keeps a <b>running total</b>.
        <b style="color:${this.POS}">Green</b> pushes the total up,
        <b style="color:${this.NEG}">orange</b> drags it down. Watch it climb and fall as each wire arrives.`;
      case 3: return i.sum > 0
        ? `Every wire is in. Total: <b>${i.sum.toFixed(3)}</b> — positive, so this colour excites it.`
        : `Every wire is in. Total: <b>${i.sum.toFixed(3)}</b> — negative, so it just sits at zero.
           A neuron cannot fire <i>less</i> than not at all.`;
      case 4: return `Being excited is not enough. All <b>${p.size}</b> neurons on the ${path} pathway are
        shouting at once, and only the loudest <b>${p.k}</b> are allowed through — the rest are silenced by
        their neighbours. This one came <b>${i.rank}${this.ord(i.rank)}</b>, so it
        ${i.fired ? '<b>fires</b>' : '<b>falls silent</b>'}.`;
      case 5: return i.fired
        ? `The survivors are then turned down together, so the layer always fires with the same total
           energy however loud the colour was. A brighter colour does not get a louder brain — it gets a
           <i>different</i> set of winners. This neuron's share of the brain's voice here:
           <b>${(i.activity * 100).toFixed(1)}%</b>.`
        : `The survivors are turned down together so the layer always fires with the same total energy.
           This neuron is not one of them, so its share is <b>0</b>. It has no say in this answer at all.`;
      case 6: return i.outPeak > 1e-9
        ? `And here is what it has learned to say. Every time it fired while the right answer was lit up on
           the output neurons, Hebb's rule strengthened the synapses between them — fire together, wire
           together. It has fired <b>${Math.round(i.firedTimes).toLocaleString()}</b> times in training, and
           on its own it now votes for the colour below.`
        : `Nothing. This neuron has no learned synapses to the output layer yet, so it votes for nothing at
           all. Close this, press <b>Train</b>, then come back and look again.`;
    }
    return '';
  },

  /* ======================================================== */
  /* SIGNAL LAB                                               */
  /* ======================================================== */

  openLab() {
    this.api.stopTraining();
    this.stopPlay();
    this.$('zoomOverlay').classList.remove('open');
    this.$('labOverlay').classList.add('open');
    this.retrace();
    this.labGo(0);
  },

  labGo(s) {
    this.lStage = Math.max(0, Math.min(this.LAST, s));
    this.retrace();
    this.drawLab();
    this.labWrite();
    this.mirror();
  },

  buildSliders() {
    const groups = [
      ['Hue neurons — each prefers a different colour on the wheel', 0, HUE_N],
      ['How vivid', HUE_N, HUE_N + SAT_N],
      ['How bright', HUE_N + SAT_N, DIM]
    ];
    let html = '';
    for (const [title, from, to] of groups) {
      html += '<div class="grouphead">' + title + '</div><div class="sliders">';
      for (let i = from; i < to; i++) {
        html += '<label class="sl">' +
          '<span class="dot" style="background:' + Viz.slotColor(i) + '"></span>' +
          '<span class="nm">' + this.slotName(i) + '</span>' +
          '<input type="range" data-i="' + i + '" min="0" max="' + this.slotMax(i) + '" step="0.02" value="0">' +
          '<span class="val" id="sv' + i + '">0</span></label>';
      }
      html += '</div>';
    }
    const host = this.$('labSliders');
    host.innerHTML = html;
    host.addEventListener('input', (ev) => {
      const i = Number(ev.target.dataset.i);
      if (!Number.isFinite(i)) return;
      this.stopPlay();
      this.x[i] = Number(ev.target.value);
      this.$('sv' + i).textContent = this.x[i].toFixed(2);
      this.retrace();
      this.mirror();
      this.drawLab();
      this.labWrite();
    });
  },

  syncSliders() {
    if (!this.$('labSliders').children.length) return;
    for (let i = 0; i < DIM; i++) {
      const el = this.$('labSliders').querySelector('input[data-i="' + i + '"]');
      if (!el) continue;
      el.value = this.x[i];
      this.$('sv' + i).textContent = this.x[i].toFixed(2);
    }
  },

  drawLab() {
    const { ctx, w, h } = this.prep(this.$('labCv'));
    const th = Viz.theme, tr = this.tr, b = this.api.brain, st = this.lStage;
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, w, h);

    const x0 = 14, x1 = w - 14, top = 20, bot = h - 28;
    const hidColor = (j) => this.poolColor(b.pool[j]);

    if (st === 0 || st === 1) {
      const vals = st === 0 ? Array.from(tr.x) : Array.from(tr.centred);
      this.bars(ctx, x0, x1, top, bot, vals, (i) => Viz.slotColor(i), () => 0.92);
      /* mark where hue ends and vividness/brightness begin */
      const gw = (x1 - x0) / DIM;
      ctx.strokeStyle = th.axis;
      ctx.setLineDash([2, 3]);
      for (const cut of [HUE_N, HUE_N + SAT_N]) {
        ctx.beginPath();
        ctx.moveTo(x0 + cut * gw, top); ctx.lineTo(x0 + cut * gw, bot);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.font = this.MONO;
      ctx.fillStyle = th.dim;
      ctx.textAlign = 'center';
      ctx.fillText('hue', x0 + (HUE_N / 2) * gw, h - 8);
      ctx.fillText('vivid', x0 + (HUE_N + SAT_N / 2) * gw, h - 8);
      ctx.fillText('bright', x0 + (HUE_N + SAT_N + VAL_N / 2) * gw, h - 8);
      if (st === 1) this.caption(ctx, x0, x1, top - 6, 'the same signals with the average taken off — the line is zero');
    }

    if (st >= 2 && st <= 4) {
      const src = st === 2 ? tr.raw : (st === 3 ? tr.won : tr.hid);
      const vals = Array.from(src);
      this.bars(ctx, x0, x1, top, bot, vals,
        (j) => (b.alive[j] === 0 ? th.dim : hidColor(j)),
        (j) => (src[j] > 0 ? 0.9 : 0.22));
      if (st === 3) {
        /* show the two cut-offs that did the silencing */
        let peak = 1e-9;
        for (const v of tr.raw) peak = Math.max(peak, v);
        ctx.font = this.MONO;
        for (const p of tr.pools) {
          if (!p) continue;
          const ty = bot - (p.threshold / peak) * (bot - top);
          ctx.strokeStyle = this.NEG;
          ctx.globalAlpha = 0.8;
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(x0, ty); ctx.lineTo(x1, ty); ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          ctx.fillStyle = this.NEG;
          ctx.textAlign = 'left';
          ctx.fillText(this.poolName(p.pool) + ' cut-off (top ' + p.k + ' of ' + p.size + ')', x0 + 4, Math.max(10, ty - 4));
        }
      }
      this.caption(ctx, x0, x1, h - 8,
        'all ' + b.nHid + ' hidden neurons — blue is the colour pathway, orange is brightness');
    }

    if (st === 5) {
      this.bars(ctx, x0, x1, top, bot, Array.from(tr.out), (o) => Viz.slotColor(o), () => 0.92);
      this.caption(ctx, x0, x1, h - 8, 'the 28 output neurons after every firing neuron has voted');
    }

    if (st === 6) {
      const asColor = Code.decode(this.x);
      const got = tr.decoded;
      const rel = Colors.relations[this.api.cfg.relation];
      const want = rel.apply({ h: asColor.h, s: asColor.s, v: asColor.v });
      const boxes = [
        ['your signals, read as a colour', asColor],
        ['what the brain answered', got],
        ['the correct answer for that colour', want]
      ];
      const bw = (x1 - x0 - 24) / 3;
      ctx.font = this.MONO;
      boxes.forEach(([label, c], k) => {
        const bx = x0 + k * (bw + 12);
        ctx.fillStyle = Colors.css(Colors.hsv2rgb(c.h, c.s, c.v));
        ctx.fillRect(bx, top, bw, bot - top - 14);
        ctx.strokeStyle = th.axis;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, top, bw, bot - top - 14);
        ctx.fillStyle = th.dim;
        ctx.textAlign = 'center';
        ctx.fillText(label, bx + bw / 2, bot + 2);
      });
      this.caption(ctx, x0, x1, h - 8,
        'confidence ' + (got.confidence * 100).toFixed(0) + '%  —  how much the output neurons agreed');
    }
  },

  labWrite() {
    const tr = this.tr, b = this.api.brain;
    let fired = 0;
    for (let j = 0; j < b.nHid; j++) if (tr.hid[j] > 0) fired++;
    let loudest = 0, loudIdx = 0;
    for (let i = 0; i < DIM; i++) if (tr.x[i] > loudest) { loudest = tr.x[i]; loudIdx = i; }

    this.$('labStep').textContent = 'step ' + (this.lStage + 1) + ' / ' + (this.LAST + 1);
    this.setDots('labDots', this.lStage);
    this.$('labText').innerHTML = this.labStory(fired);
    this.$('labNums').innerHTML = this.rows([
      ['loudest input', loudest > 0 ? this.slotName(loudIdx) + '  ' + loudest.toFixed(2) : 'silence'],
      ['average taken off', tr.mean.toFixed(3)],
      ['neurons that fired', fired + ' of ' + b.nHid],
      ['energy before scaling', tr.total.toFixed(3)],
      ['answer hue', tr.decoded.h.toFixed(0) + '°'],
      ['confidence', (tr.decoded.confidence * 100).toFixed(0) + '%']
    ]);
  },

  labStory(fired) {
    const b = this.api.brain;
    switch (this.lStage) {
      case 0: return `These sliders <b>are</b> the input neurons — all ${DIM} of them. The first ${HUE_N}
        each prefer one colour on the wheel, the next ${SAT_N} report how vivid it is, the last ${VAL_N} how
        bright. Nothing else about a colour ever reaches this brain. Drag any of them and you are doing by
        hand what an eye does with light.`;
      case 1: return `First, every hidden neuron subtracts the <b>average</b> of all ${DIM} inputs, which
        here is <b>${this.tr.mean.toFixed(3)}</b>. Bars above the line are louder than average, below it
        quieter. This is why the brain notices the <i>pattern</i> of a colour and not just how loud it is
        shouting overall.`;
      case 2: return `Now each of the <b>${b.nHid}</b> hidden neurons multiplies what it hears by its own
        wires and adds it up — the thing you watched one neuron do in the zoom panel, happening
        ${b.nHid} times at once. Anything that came out negative is already sitting at zero.`;
      case 3: return `Competition. Inside each pathway, only the loudest few are allowed through and every
        other bar is knocked flat. <b>${fired}</b> neurons survive out of ${b.nHid}. This is the step that
        stops one greedy neuron from answering everything.`;
      case 4: return `The survivors are scaled so their activity always adds up to the same total. The
        shape stays; the loudness goes. From here on, all the brain is passing forward is
        <i>which neurons won, and by how much relative to each other</i>.`;
      case 5: return `Each surviving neuron now votes through the synapses that training built, and the
        votes pile up on the ${DIM} output neurons. Bars above the line are "this much yes", below the line
        "this much no". Nobody is in charge of this — it is just addition.`;
      case 6: return `Last step: read the answer off the output neurons. The hue neurons that shouted
        loudest give the colour, and <b>confidence</b> is how much they agreed with each other. If the
        brain is torn between two answers, the votes cancel and confidence collapses — watch that number
        rather than the swatch.`;
    }
    return '';
  },

  /* ---- the little numbers grid ---------------------------- */

  rows(pairs) {
    return pairs.map(([k, v]) =>
      '<div><span class="k">' + k + '</span><b>' + v + '</b></div>').join('');
  }
};
