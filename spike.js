/* ============================================================
   spike.js — the neuron firing simulator.

   Three acts, in order:

     1. INSIDE A REAL NEURON — a live Hodgkin–Huxley simulation.
        Real ion channels, real millivolts, real milliseconds.
        Push current in and watch an action potential happen.

     2. REAL vs ARTIFICIAL — the same neuron done as arithmetic,
        using one of the neurons out of the brain you built. Ends
        on the plot that connects them: an AI neuron's output
        number is standing in for how FAST a real neuron fires.

     3. THE LINK BETWEEN TWO NEURONS — a biological synapse,
        vesicle by vesicle, next to the single number that does
        the same job in your brain.

   The Hodgkin–Huxley equations here are the 1952 originals (the
   squid giant axon, which is what they were measured on). They
   are not a cartoon: the spike shape, the threshold, the
   refractory period and the firing rate all fall out of the
   maths rather than being drawn on.

   >>> You do not need to edit this file. <<<
   ============================================================ */

const Spike = {

  /* ======================================================== */
  /* THE MODEL                                                */
  /* ======================================================== */

  /* Hodgkin & Huxley, 1952. Voltages in mV, time in ms,
     conductances in mS/cm², current in µA/cm².

     The whole action potential comes from two competing ion
     channels, each of which is opened and closed by voltage:

       SODIUM (Na⁺) opens fast and lets positive charge IN,
         which pushes the voltage up, which opens more sodium
         channels... that runaway is the upstroke of the spike.
         It then jams itself shut (the "h" gate).

       POTASSIUM (K⁺) opens slowly and lets positive charge OUT,
         dragging the voltage back down and overshooting past
         rest. That overshoot is why a neuron cannot fire again
         immediately — the refractory period.
  */
  HH: {
    C: 1, gNa: 120, gK: 36, gL: 0.3,
    ENa: 50, EK: -77, EL: -54.387,

    /* Each gate has an opening rate (alpha) and a closing rate
       (beta), and both depend on the voltage. That voltage
       dependence is the entire trick. */
    aM(v) { const d = v + 40; return Math.abs(d) < 1e-6 ? 1 : (0.1 * d) / (1 - Math.exp(-d / 10)); },
    bM(v) { return 4 * Math.exp(-(v + 65) / 18); },
    aH(v) { return 0.07 * Math.exp(-(v + 65) / 20); },
    bH(v) { return 1 / (1 + Math.exp(-(v + 35) / 10)); },
    aN(v) { const d = v + 55; return Math.abs(d) < 1e-6 ? 0.1 : (0.01 * d) / (1 - Math.exp(-d / 10)); },
    bN(v) { return 0.125 * Math.exp(-(v + 65) / 80); },

    /* Sitting still, doing nothing: about −65 mV. */
    rest() {
      const v = -65;
      const s = {
        v,
        m: this.aM(v) / (this.aM(v) + this.bM(v)),
        h: this.aH(v) / (this.aH(v) + this.bH(v)),
        n: this.aN(v) / (this.aN(v) + this.bN(v)),
        t: 0, gNa: 0, gK: 0, iNa: 0, iK: 0
      };
      this.conduct(s);
      return s;
    },

    conduct(s) {
      s.gNa = this.gNa * s.m * s.m * s.m * s.h;
      s.gK = this.gK * s.n * s.n * s.n * s.n;
      s.iNa = s.gNa * (s.v - this.ENa);
      s.iK = s.gK * (s.v - this.EK);
    },

    /* One step of the simulation. dt is in milliseconds. */
    step(s, I, dt) {
      const v = s.v;
      const iNa = this.gNa * s.m * s.m * s.m * s.h * (v - this.ENa);
      const iK = this.gK * s.n * s.n * s.n * s.n * (v - this.EK);
      const iL = this.gL * (v - this.EL);
      s.v = v + (dt * (I - (iNa + iK + iL))) / this.C;
      const nv = s.v;
      s.m += dt * (this.aM(nv) * (1 - s.m) - this.bM(nv) * s.m);
      s.h += dt * (this.aH(nv) * (1 - s.h) - this.bH(nv) * s.h);
      s.n += dt * (this.aN(nv) * (1 - s.n) - this.bN(nv) * s.n);
      s.t += dt;
      this.conduct(s);
    },

    /* Run silently and count spikes — used to measure the
       firing-rate curve in act 2. */
    rateFor(I, ms) {
      const s = this.rest();
      const dt = 0.02;
      let spikes = 0, above = false;
      const steps = Math.round(ms / dt);
      for (let k = 0; k < steps; k++) {
        this.step(s, I, dt);
        if (!above && s.v > 0) { above = true; spikes++; }
        if (above && s.v < -20) above = false;
      }
      return (spikes * 1000) / ms;
    }
  },

  /* ---- constants for the drawing --------------------------- */

  MONO: '9.5px ui-monospace, Menlo, Consolas, monospace',
  BIG: '11px ui-monospace, Menlo, Consolas, monospace',
  HUGE: '600 26px ui-sans-serif, system-ui, sans-serif',

  NA: '#7fd4ff',        // sodium
  K: '#ffd27f',         // potassium
  CA: '#c39bff',        // calcium
  TX: '#4fd1a5',        // neurotransmitter
  HOT: '#ff8a78',

  V_REST: -65,
  V_THRESH: -55,        // roughly where the runaway becomes unstoppable
  WINDOW_MS: 50,        // how much history the trace shows
  SAMPLE_MS: 0.05,      // how often we keep a sample
  DT: 0.02,             // simulation step

  ACTS: ['Inside a real neuron', 'Real neuron vs AI neuron', 'The link between two neurons'],

  /* ---- state ----------------------------------------------- */

  api: null,
  act: 0,
  running: false,
  raf: 0,
  lastFrame: 0,

  s: null,              // the Hodgkin–Huxley state
  current: 0,           // steady injected current, µA/cm²
  pulse: 0,             // remaining ms of a "poke"
  msPerFrame: 1,        // how much neuron-time passes per frame
  carry: 0,             // leftover sim time between samples

  ring: null,           // history: v, gNa, gK
  ringN: 0,
  ringAt: 0,
  spikeTimes: [],
  spikeCount: 0,
  ions: [],             // little animated dots going through channels

  fiCurve: null,        // measured firing-rate-vs-current curve
  drive: 0.35,          // act 2: how hard both of them are pushed
  sel: -1,              // which of their hidden neurons act 2 uses
  colour: null,         // the colour act 2 is showing that neuron

  syn: null,            // act 3 animation state

  /* ======================================================== */
  /* SETUP                                                    */
  /* ======================================================== */

  init(api) {
    this.api = api;
    this.s = this.HH.rest();
    const n = Math.round(this.WINDOW_MS / this.SAMPLE_MS);
    this.ring = { v: new Float64Array(n), gNa: new Float64Array(n), gK: new Float64Array(n) };
    this.ringN = n;
    this.resetTrace();
    this.resetSynapse();
    this.colour = Colors.randomColor();

    const $ = (id) => document.getElementById(id);

    $('btnSpike').addEventListener('click', () => this.open(0));
    $('spikeClose').addEventListener('click', () => this.close());
    $('spikeOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'spikeOverlay') this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.key === 'Escape') this.close();
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') this.goAct(this.act + 1);
      if (e.key === 'ArrowLeft') this.goAct(this.act - 1);
    });

    /* act tabs */
    this.ACTS.forEach((label, i) => {
      $('spikeTab' + i).addEventListener('click', () => this.goAct(i));
    });

    /* act 1 controls */
    $('spikeRun').addEventListener('click', () => this.toggleRun());
    $('spikePoke').addEventListener('click', () => { this.pulse = 1.0; this.running = true; this.syncRun(); });
    $('spikeRest').addEventListener('click', () => {
      this.s = this.HH.rest();
      this.current = 0;
      $('spikeCurrent').value = 0;
      this.resetTrace();
    });
    $('spikeCurrent').addEventListener('input', (e) => { this.current = Number(e.target.value); });
    $('spikeSpeed').addEventListener('change', (e) => { this.msPerFrame = Number(e.target.value); });

    /* act 2 controls */
    $('spikeDrive').addEventListener('input', (e) => { this.drive = Number(e.target.value) / 100; });
    $('spikeOther').addEventListener('click', () => { this.sel = this.pickNeuron(); });
    $('spikeColour').addEventListener('input', (e) => {
      const hex = e.target.value;
      this.colour = Colors.rgb2hsv(
        parseInt(hex.slice(1, 3), 16) / 255,
        parseInt(hex.slice(3, 5), 16) / 255,
        parseInt(hex.slice(5, 7), 16) / 255
      );
    });

    /* act 3 controls */
    $('synFire').addEventListener('click', () => this.fireSynapse());
    $('synAuto').addEventListener('click', () => {
      this.syn.auto = !this.syn.auto;
      $('synAuto').textContent = this.syn.auto ? 'Stop firing' : 'Fire over and over';
    });
    $('synProb').addEventListener('input', (e) => { this.syn.p = Number(e.target.value) / 100; });
    $('synReset').addEventListener('click', () => {
      const p = this.syn.p;
      this.resetSynapse();
      this.syn.p = p;
    });

    window.addEventListener('resize', () => { if (this.isOpen()) this.draw(); });
  },

  $(id) { return document.getElementById(id); },
  isOpen() { return this.$('spikeOverlay').classList.contains('open'); },

  resetTrace() {
    this.ring.v.fill(this.V_REST);
    this.ring.gNa.fill(0);
    this.ring.gK.fill(0);
    this.ringAt = 0;
    this.carry = 0;
    this.spikeTimes = [];
    this.spikeCount = 0;
    this.ions = [];
    this.pulse = 0;
  },

  resetSynapse() {
    this.syn = {
      p: 0.25,          // release probability — about right for a cortical synapse
      t: -1,            // ms since the spike arrived, or -1 for idle
      released: false,
      attempts: 0, hits: 0,
      auto: false,
      nextAuto: 0,
      psp: 0,           // postsynaptic depolarisation, mV above rest
      tx: [],           // transmitter molecules in flight
      ca: []            // calcium ions
    };
  },

  /* ======================================================== */
  /* OPENING, CLOSING, ACTS                                   */
  /* ======================================================== */

  open(act) {
    this.api.stopTraining();
    // Only one panel at a time, or they fight over the canvas.
    for (const id of ['zoomOverlay', 'labOverlay']) {
      const el = document.getElementById(id);
      if (el) el.classList.remove('open');
    }
    if (this.sel < 0) this.sel = this.pickNeuron();
    this.$('spikeOverlay').classList.add('open');
    this.running = true;
    this.goAct(act);
    // Guard against a second animation loop if it is opened twice.
    if (!this.raf) this.tick();
  },

  close() {
    if (!this.isOpen()) return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.running = false;
    this.$('spikeOverlay').classList.remove('open');
  },

  goAct(a) {
    const prev = this.act;
    this.act = Math.max(0, Math.min(this.ACTS.length - 1, a));
    // Acts 1 and 2 drive the neuron from different knobs, so start
    // the trace clean rather than showing history from the other one.
    if (prev !== this.act) this.resetTrace();
    for (let i = 0; i < this.ACTS.length; i++) {
      this.$('spikeTab' + i).classList.toggle('sel', i === this.act);
    }
    this.$('spikeCtl0').style.display = this.act === 0 ? '' : 'none';
    this.$('spikeCtl1').style.display = this.act === 1 ? '' : 'none';
    this.$('spikeCtl2').style.display = this.act === 2 ? '' : 'none';
    this.$('spikeCv').style.height = this.act === 2 ? '400px' : '370px';
    this.$('spikeAct').textContent = 'act ' + (this.act + 1) + ' of 3';

    // Act 2 needs the firing-rate curve, which costs a moment to measure.
    if (this.act === 1 && !this.fiCurve) this.measureCurve();
    // Act 1 and 2 both want the neuron actually running.
    if (this.act !== 2) this.running = true;
    this.syncRun();
    this.draw();
  },

  toggleRun() {
    this.running = !this.running;
    this.syncRun();
  },

  syncRun() {
    this.$('spikeRun').textContent = this.running ? 'Pause' : 'Run';
  },

  /* Prefer a neuron that is actually doing something for the colour
     on screen — opening act 2 on one that outputs a flat 0.0000
     teaches nothing. */
  pickNeuron() {
    const b = this.api.brain;
    const tr = b.trace(Code.encode(this.colour || Colors.randomColor()));
    const live = [], active = [];
    for (let j = 0; j < b.nHid; j++) {
      if (b.alive[j] === 0) continue;
      live.push(j);
      if (tr.raw[j] > 0 && j !== this.sel) active.push(j);
    }
    const from = active.length ? active : live;
    return from.length ? from[Math.floor(Math.random() * from.length)] : 0;
  },

  /* Measure the real firing-rate-vs-current curve by simulating.
     Nothing here is fitted or drawn by hand. */
  measureCurve() {
    const pts = [];
    for (let k = 0; k <= 20; k++) {
      const I = (k / 20) * 60;
      pts.push({ I, hz: this.HH.rateFor(I, 400) });
    }
    this.fiCurve = pts;
  },

  /* ======================================================== */
  /* THE CLOCK                                                */
  /* ======================================================== */

  tick() {
    if (!this.isOpen()) return;
    this.raf = requestAnimationFrame(() => this.tick());

    if (this.act !== 2 && this.running) this.advance(this.msPerFrame);
    if (this.act === 2) this.advanceSynapse();

    this.draw();
    this.write();
  },

  /* Push the Hodgkin–Huxley model forward by `ms` of neuron time. */
  advance(ms) {
    const dt = this.DT;
    const steps = Math.max(1, Math.round(ms / dt));
    const I = this.act === 1 ? this.drive * 60 : this.current;

    for (let k = 0; k < steps; k++) {
      const inject = I + (this.pulse > 0 ? 40 : 0);
      if (this.pulse > 0) this.pulse -= dt;

      const before = this.s.v;
      this.HH.step(this.s, inject, dt);

      // A spike is an upward crossing of 0 mV.
      if (before <= 0 && this.s.v > 0) {
        this.spikeCount++;
        this.spikeTimes.push(this.s.t);
        if (this.spikeTimes.length > 40) this.spikeTimes.shift();
      }

      // Keep a sample every SAMPLE_MS so the window is a fixed
      // duration however fast we are running.
      this.carry += dt;
      if (this.carry >= this.SAMPLE_MS) {
        this.carry -= this.SAMPLE_MS;
        this.ring.v[this.ringAt] = this.s.v;
        this.ring.gNa[this.ringAt] = this.s.gNa;
        this.ring.gK[this.ringAt] = this.s.gK;
        this.ringAt = (this.ringAt + 1) % this.ringN;
      }
    }
    this.moveIons(ms);
  },

  /* How fast is it firing right now? Taken from the gaps between
     the last few spikes, which is what a real recording does. */
  rateNow() {
    const st = this.spikeTimes;
    if (st.length < 2) return 0;
    if (this.s.t - st[st.length - 1] > 300) return 0;
    const take = Math.min(4, st.length - 1);
    let gaps = 0;
    for (let i = 0; i < take; i++) gaps += st[st.length - 1 - i] - st[st.length - 2 - i];
    const mean = gaps / take;
    return mean > 0 ? 1000 / mean : 0;
  },

  /* ---- the little ions moving through the channels --------- */

  moveIons(ms) {
    // Spawn in proportion to how open each channel is.
    const nOpen = this.s.gNa / this.HH.gNa;
    const kOpen = this.s.gK / this.HH.gK;
    if (Math.random() < nOpen * ms * 1.4) this.ions.push({ k: 'na', u: 0 });
    if (Math.random() < kOpen * ms * 1.4) this.ions.push({ k: 'k', u: 0 });
    for (const p of this.ions) p.u += ms * 0.5;
    this.ions = this.ions.filter((p) => p.u < 1);
    if (this.ions.length > 90) this.ions.splice(0, this.ions.length - 90);
  },

  /* ======================================================== */
  /* DRAWING HELPERS                                          */
  /* ======================================================== */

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
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  text(ctx, str, x, y, col, font, align) {
    ctx.fillStyle = col;
    ctx.font = font || this.MONO;
    ctx.textAlign = align || 'left';
    ctx.fillText(str, x, y);
    ctx.textAlign = 'left';
  },

  hline(ctx, x0, x1, y, col, dash) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.setLineDash([]);
  },

  /* A panel outline with a title. */
  frame(ctx, x, y, w, h, title) {
    const th = Viz.theme;
    ctx.strokeStyle = th.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    if (title) {
      ctx.font = this.MONO;              // measure in the font we will draw in
      ctx.fillStyle = th.panel;
      const tw = ctx.measureText(title).width + 10;
      ctx.fillRect(x + 8, y - 5, tw, 10);
      this.text(ctx, title, x + 13, y + 3, th.dim, this.MONO);
    }
  },

  rows(pairs) {
    return pairs.map(([k, v]) =>
      '<div><span class="k">' + k + '</span><b>' + v + '</b></div>').join('');
  },

  /* ======================================================== */
  /* DRAW — dispatch                                          */
  /* ======================================================== */

  draw() {
    const { ctx, w, h } = this.prep(this.$('spikeCv'));
    ctx.fillStyle = Viz.theme.bg;
    ctx.fillRect(0, 0, w, h);
    if (this.act === 0) this.drawInside(ctx, w, h);
    if (this.act === 1) this.drawCompare(ctx, w, h);
    if (this.act === 2) this.drawSynapse(ctx, w, h);
  },

  write() {
    if (this.act === 0) this.writeInside();
    if (this.act === 1) this.writeCompare();
    if (this.act === 2) this.writeSynapse();
  },

  /* ======================================================== */
  /* ACT 1 — INSIDE A REAL NEURON                             */
  /* ======================================================== */

  drawInside(ctx, w, h) {
    const th = Viz.theme;
    const cell = Math.min(210, Math.max(150, w * 0.24));
    const wide = w > 620;
    const tx1 = wide ? w - cell - 18 : w - 12;      // where the traces end

    /* ---- voltage trace ----
       The gutter has to be wide enough for the longest axis label
       ("threshold −55") or it gets clipped off the left edge. */
    const vx0 = 88, vy0 = 16, vy1 = h * 0.55;
    this.drawTrace(ctx, vx0, tx1, vy0, vy1);

    /* ---- conductance trace ---- */
    const cy0 = h * 0.62, cy1 = h - 26;
    this.drawConductance(ctx, vx0, tx1, cy0, cy1);

    /* ---- the membrane itself ---- */
    if (wide) this.drawMembrane(ctx, w - cell - 6, 10, cell, h - 20);
  },

  /* The membrane potential, scrolling right to left. */
  drawTrace(ctx, x0, x1, y0, y1) {
    const th = Viz.theme;
    const VMIN = -90, VMAX = 55;
    const yOf = (v) => y1 - ((v - VMIN) / (VMAX - VMIN)) * (y1 - y0);

    // reference voltages
    const marks = [
      [40, 'peak +40', th.dim],
      [0, '0', th.dim],
      [this.V_THRESH, 'threshold −55', this.HOT],
      [this.V_REST, 'rest −65', this.TX],
      [-77, 'K⁺ pull −77', this.K]
    ];
    for (const [v, label, col] of marks) {
      const y = yOf(v);
      this.hline(ctx, x0, x1, y, col === th.dim ? th.axis : col + '55', [3, 4]);
      this.text(ctx, label, x0 - 4, y + 3, col, this.MONO, 'right');
    }

    // the trace
    const n = this.ringN;
    ctx.strokeStyle = th.text;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const idx = (this.ringAt + i) % n;
      const x = x0 + (i / (n - 1)) * (x1 - x0);
      const y = yOf(Math.max(VMIN, Math.min(VMAX, this.ring.v[idx])));
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();

    // a dot on the leading edge
    const last = (this.ringAt - 1 + n) % n;
    this.dot(ctx, x1, yOf(Math.max(VMIN, Math.min(VMAX, this.ring.v[last]))), 3.5, th.text, 1);

    this.text(ctx, 'membrane voltage — ' + this.WINDOW_MS + ' ms of neuron time',
      (x0 + x1) / 2, y0 + 10, th.dim, this.MONO, 'center');
    this.text(ctx, 'mV', x0 - 4, y0 + 3, th.dim, this.MONO, 'right');
  },

  /* How open each kind of channel is. This is the explanation
     for the shape above: sodium first and fast, potassium
     second and slow. */
  drawConductance(ctx, x0, x1, y0, y1) {
    const th = Viz.theme;
    const GMAX = 40;
    const yOf = (g) => y1 - Math.min(1, g / GMAX) * (y1 - y0);
    const n = this.ringN;

    this.hline(ctx, x0, x1, y1, th.axis);

    for (const [key, col, label] of [['gNa', this.NA, 'Na⁺ in'], ['gK', this.K, 'K⁺ out']]) {
      ctx.beginPath();
      ctx.moveTo(x0, y1);
      for (let i = 0; i < n; i++) {
        const idx = (this.ringAt + i) % n;
        const x = x0 + (i / (n - 1)) * (x1 - x0);
        ctx.lineTo(x, yOf(this.ring[key][idx]));
      }
      ctx.lineTo(x1, y1);
      ctx.closePath();
      ctx.globalAlpha = 0.30;
      ctx.fillStyle = col;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    this.text(ctx, 'channels', x0 - 4, y0 + 3, th.dim, this.MONO, 'right');
    this.text(ctx, 'open', x0 - 4, y0 + 14, th.dim, this.MONO, 'right');
    this.text(ctx, 'Na⁺ opens fast, then jams shut', x0 + 6, y0 + 11, this.NA, this.MONO);
    this.text(ctx, 'K⁺ opens slowly and drags it back down', x0 + 6, y0 + 23, this.K, this.MONO);
  },

  /* A slice through the cell membrane, with two channels whose
     gates really do move with m, h and n. */
  drawMembrane(ctx, x, y, w, h) {
    const th = Viz.theme;
    const s = this.s;
    const midY = y + h * 0.5;
    const memH = 26;

    // outside / inside
    ctx.fillStyle = th.panel;
    ctx.fillRect(x, y, w, h);
    this.frame(ctx, x, y, w, h, 'the membrane');

    ctx.globalAlpha = 0.12;
    ctx.fillStyle = this.NA;
    ctx.fillRect(x + 1, y + 1, w - 2, midY - memH / 2 - y - 1);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = this.K;
    ctx.fillRect(x + 1, midY + memH / 2, w - 2, y + h - midY - memH / 2 - 1);
    ctx.globalAlpha = 1;

    // the lipid bilayer
    ctx.fillStyle = th.bg;
    ctx.fillRect(x + 1, midY - memH / 2, w - 2, memH);
    this.hline(ctx, x + 1, x + w - 1, midY - memH / 2, th.axis);
    this.hline(ctx, x + 1, x + w - 1, midY + memH / 2, th.axis);

    this.text(ctx, 'outside — lots of Na⁺', x + 7, y + 16, this.NA, this.MONO);
    this.text(ctx, 'inside — lots of K⁺', x + 7, y + h - 9, this.K, this.MONO);

    // the two channels
    const naX = x + w * 0.32, kX = x + w * 0.72;
    const mOpen = s.m, hOpen = s.h, nOpen = s.n;

    this.channel(ctx, naX, midY, memH, this.NA, mOpen, hOpen);
    this.channel(ctx, kX, midY, memH, this.K, nOpen, null);

    this.text(ctx, 'Na⁺', naX, midY + memH / 2 + 13, this.NA, this.MONO, 'center');
    this.text(ctx, 'K⁺', kX, midY + memH / 2 + 13, this.K, this.MONO, 'center');

    // gate readouts
    this.text(ctx, 'm ' + s.m.toFixed(2), naX, midY - memH / 2 - 16, this.NA, this.MONO, 'center');
    this.text(ctx, 'h ' + s.h.toFixed(2), naX, midY - memH / 2 - 6, this.HOT, this.MONO, 'center');
    this.text(ctx, 'n ' + s.n.toFixed(2), kX, midY - memH / 2 - 6, this.K, this.MONO, 'center');

    // ions travelling through
    for (const p of this.ions) {
      const cx = p.k === 'na' ? naX : kX;
      // Na⁺ falls inward, K⁺ climbs outward.
      const from = p.k === 'na' ? midY - memH * 1.6 : midY + memH * 1.6;
      const to = p.k === 'na' ? midY + memH * 1.6 : midY - memH * 1.6;
      const py = from + (to - from) * p.u;
      this.dot(ctx, cx, py, 2.6, p.k === 'na' ? this.NA : this.K, 0.9 * (1 - p.u * 0.4));
    }

    // The pump, which is what all the energy goes on.
    const px = x + w * 0.5;
    this.text(ctx, 'the pump runs non-stop', px, y + h - 22, th.dim, this.MONO, 'center');
  },

  /* One ion channel, drawn with its gates in their real positions. */
  channel(ctx, cx, midY, memH, col, gate1, gate2) {
    const th = Viz.theme;
    const halfW = 9;
    // pore walls
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - halfW, midY - memH / 2 - 4);
    ctx.lineTo(cx - halfW, midY + memH / 2 + 4);
    ctx.moveTo(cx + halfW, midY - memH / 2 - 4);
    ctx.lineTo(cx + halfW, midY + memH / 2 + 4);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // the activation gate: a shutter that swings open
    const drawGate = (y, open, gcol) => {
      const shut = 1 - open;
      ctx.strokeStyle = gcol;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - halfW + 1, y);
      ctx.lineTo(cx - halfW + 1 + halfW * shut, y);
      ctx.moveTo(cx + halfW - 1, y);
      ctx.lineTo(cx + halfW - 1 - halfW * shut, y);
      ctx.stroke();
    };
    drawGate(midY - memH / 4, gate1, col);
    if (gate2 !== null) drawGate(midY + memH / 4, gate2, this.HOT);

    // glow when actually conducting
    const flow = gate2 === null ? gate1 ** 4 : gate1 ** 3 * gate2;
    if (flow > 0.02) {
      ctx.globalAlpha = Math.min(0.5, flow * 1.6);
      ctx.fillStyle = col;
      ctx.fillRect(cx - halfW + 1, midY - memH / 2 - 4, halfW * 2 - 2, memH + 8);
      ctx.globalAlpha = 1;
    }
  },

  writeInside() {
    const s = this.s;
    const rate = this.rateNow();
    const sinceSpike = this.spikeTimes.length
      ? this.s.t - this.spikeTimes[this.spikeTimes.length - 1] : Infinity;
    const open = s.m ** 3 * s.h;

    this.$('spikeText').innerHTML = this.insideStory(sinceSpike, rate);
    this.$('spikeNums').innerHTML = this.rows([
      ['membrane voltage', s.v.toFixed(1) + ' mV'],
      ['being pushed with', (this.current + (this.pulse > 0 ? 40 : 0)).toFixed(0) + ' µA/cm²'],
      ['Na⁺ gates m / h', s.m.toFixed(2) + ' / ' + s.h.toFixed(2)],
      ['Na⁺ channel open', (open * 100).toFixed(1) + '%'],
      ['K⁺ gate n', s.n.toFixed(2)],
      ['K⁺ channel open', ((s.n ** 4) * 100).toFixed(1) + '%'],
      ['spikes so far', this.spikeCount.toLocaleString()],
      ['firing rate', rate > 0 ? rate.toFixed(0) + ' per second' : 'not firing'],
      ['since last spike', sinceSpike === Infinity ? '—' : sinceSpike.toFixed(1) + ' ms'],
      ['neuron time elapsed', s.t.toFixed(0) + ' ms']
    ]);
  },

  insideStory(sinceSpike, rate) {
    const s = this.s;

    if (this.pulse > 0) {
      return `You are shoving current in right now. Watch the voltage climb. Nothing has happened yet —
        below about <b>−55 mV</b> the neuron just leaks the charge away again and settles back down.`;
    }
    if (s.v > -40 && s.v < 20 && s.m > s.h) {
      return `<b>Threshold crossed.</b> Sodium channels opening let positive charge in, which raises the
        voltage, which opens more sodium channels. Nothing can stop it now — this runaway is the upstroke,
        and it will go all the way to about +40 mV whether you keep pushing or not.`;
    }
    if (s.v >= 20) {
      return `<b>The top of the spike.</b> Notice it is the same height every single time, no matter how
        hard you pushed. A neuron has one size of shout. This is what "all-or-nothing" means: the strength
        of the signal is not in the size of the spike, it is in <b>how often</b> they come.`;
    }
    if (s.v < -68 && sinceSpike < 15) {
      return `<b>Below where it started.</b> The slow potassium channels are still open and still letting
        positive charge out, so it has overshot past rest. During this dip it is much harder to fire again —
        the <b>refractory period</b>. It is why a neuron has a top speed, and why signals only travel one way.`;
    }
    if (rate > 0) {
      return `It is now firing steadily at about <b>${rate.toFixed(0)} spikes per second</b>. Push harder
        with the slider and the spikes come <i>closer together</i> — they never get taller. Everything this
        neuron has to say, it says in the timing.`;
    }
    if (this.current > 0.5) {
      return `Current is going in, but not enough of it. The voltage has settled at
        <b>${s.v.toFixed(1)} mV</b>, a little above rest, and it is stuck there — leak channels are throwing
        the charge away as fast as you put it in. Turn it up until it tips over.`;
    }
    return `This is one neuron doing nothing, sitting at about <b>−65 mV</b>. It is not switched off: it is
      burning energy every second to hold itself there, pumping sodium out and potassium in. Push the
      <b>stimulus</b> slider up, or give it a single <b>poke</b>, and watch what happens.`;
  },

  /* ======================================================== */
  /* ACT 2 — REAL NEURON vs AI NEURON                         */
  /* ======================================================== */

  drawCompare(ctx, w, h) {
    const th = Viz.theme;
    const gap = 14;
    const half = (w - gap * 3) / 2;
    const topH = h * 0.46;

    this.drawRealSide(ctx, gap, 14, half, topH);
    this.drawAiSide(ctx, gap * 2 + half, 14, half, topH);
    this.drawCurves(ctx, gap, topH + 40, w - gap * 2, h - topH - 54);
  },

  drawRealSide(ctx, x, y, w, h) {
    const th = Viz.theme;
    this.frame(ctx, x, y, w, h, 'a real neuron');

    const VMIN = -90, VMAX = 55;
    const tx0 = x + 8, tx1 = x + w - 8, ty0 = y + 14, ty1 = y + h - 34;
    const yOf = (v) => ty1 - ((v - VMIN) / (VMAX - VMIN)) * (ty1 - ty0);
    const n = this.ringN;

    this.hline(ctx, tx0, tx1, yOf(this.V_REST), this.TX + '44', [3, 4]);
    ctx.strokeStyle = th.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const idx = (this.ringAt + i) % n;
      const px = tx0 + (i / (n - 1)) * (tx1 - tx0);
      ctx.lineTo(px, yOf(Math.max(VMIN, Math.min(VMAX, this.ring.v[idx]))));
    }
    ctx.stroke();

    const rate = this.rateNow();
    this.text(ctx, rate > 0 ? rate.toFixed(0) : '0', x + w / 2, y + h - 8, th.text, this.HUGE, 'center');
    this.text(ctx, 'spikes per second', x + w - 8, y + h - 8, th.dim, this.MONO, 'right');
    this.text(ctx, 'output = a train of identical spikes, spread over time',
      x + 8, y + h - 22, th.dim, this.MONO);
  },

  drawAiSide(ctx, x, y, w, h) {
    const th = Viz.theme;
    this.frame(ctx, x, y, w, h, 'one neuron out of your brain');

    const b = this.api.brain;
    const j = Math.min(this.sel, b.nHid - 1);
    const tr = b.trace(Code.encode(this.colour));
    const info = b.inspectNeuron(j, tr);
    const conns = info.conns.slice(0, 10);

    const lx = x + 62, nx = x + w * 0.62, ny = y + h * 0.48;
    const top = y + 20, bot = y + h - 46;
    const step = conns.length > 1 ? (bot - top) / (conns.length - 1) : 0;

    // the wires
    for (let k = 0; k < conns.length; k++) {
      const c = conns[k];
      const wy = conns.length > 1 ? top + k * step : ny;
      ctx.strokeStyle = c.contrib >= 0 ? 'rgba(79,209,165,0.55)' : 'rgba(255,138,120,0.55)';
      ctx.lineWidth = 0.6 + Math.abs(c.w) * 3;
      ctx.beginPath();
      ctx.moveTo(lx + 6, wy);
      ctx.quadraticCurveTo((lx + nx) / 2, wy, nx - 16, ny);
      ctx.stroke();
      this.dot(ctx, lx, wy, 2.5 + Math.min(1, c.x / 2) * 3.5, Viz.slotColor(c.i), c.x > 0.05 ? 0.95 : 0.3);
      this.text(ctx, c.x.toFixed(2), lx - 8, wy + 3, c.x > 0.05 ? th.text : th.dim, this.MONO, 'right');
      this.text(ctx, (c.w >= 0 ? '+' : '') + c.w.toFixed(2), lx + 12, wy - 3, th.dim, this.MONO);
    }
    if (info.conns.length > conns.length) {
      this.text(ctx, '+' + (info.conns.length - conns.length) + ' more', lx - 8, bot + 14, th.dim, this.MONO, 'right');
    }

    // the neuron
    const fired = info.fired;
    const pc = b.pool[j] === POOL_CHROMA ? '#7fd4ff' : '#ffd27f';
    this.dot(ctx, nx, ny, 22, pc, fired ? 0.5 : 0.16);
    ctx.strokeStyle = pc;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(nx, ny, 22, 0, Math.PI * 2);
    ctx.stroke();
    this.text(ctx, '#' + j, nx, ny + 4, th.text, this.BIG, 'center');

    // the answer
    this.text(ctx, 'Σ = ' + info.sum.toFixed(3), nx + 34, ny - 6, th.dim, this.MONO);
    this.text(ctx, 'max(0, Σ)', nx + 34, ny + 6, th.dim, this.MONO);
    this.text(ctx, info.raw.toFixed(3), x + w / 2, y + h - 8, th.text, this.HUGE, 'center');
    this.text(ctx, 'one number', x + w - 8, y + h - 8, th.dim, this.MONO, 'right');
    this.text(ctx, 'output = a single number, produced all at once',
      x + 8, y + h - 22, th.dim, this.MONO);

    this.aiInfo = info;
  },

  /* The punchline. Both curves answer "how much output for how
     much input", and they are close cousins — but not identical,
     and the differences are the interesting part. */
  drawCurves(ctx, x, y, w, h) {
    const th = Viz.theme;
    this.frame(ctx, x, y, w, h, 'how much output for how much push');
    if (!this.fiCurve) {
      this.text(ctx, 'measuring…', x + w / 2, y + h / 2, th.dim, this.BIG, 'center');
      return;
    }

    const px0 = x + 52, px1 = x + w - 20, py0 = y + 16, py1 = y + h - 22;
    const HZMAX = 140;

    this.hline(ctx, px0, px1, py1, th.axis);
    ctx.strokeStyle = th.axis;
    ctx.beginPath();
    ctx.moveTo(px0, py0); ctx.lineTo(px0, py1);
    ctx.stroke();

    // the real neuron's measured firing rate
    ctx.strokeStyle = this.NA;
    ctx.lineWidth = 2;
    ctx.beginPath();
    this.fiCurve.forEach((p, i) => {
      const cx = px0 + (p.I / 60) * (px1 - px0);
      const cy = py1 - Math.min(1, p.hz / HZMAX) * (py1 - py0);
      i === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy);
    });
    ctx.stroke();

    // the AI neuron's rule: max(0, Σ). Its output has no units, so
    // it is drawn on the same axes purely so the SHAPES can be
    // compared — straight up from zero, and never stopping.
    ctx.strokeStyle = this.TX;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    for (let k = 0; k <= 60; k++) {
      const I = (k / 60) * 60;
      const cx = px0 + (I / 60) * (px1 - px0);
      const cy = py1 - Math.max(0, I / 60) * (py1 - py0) * 0.92;
      k === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // where we are right now
    const mx = px0 + this.drive * (px1 - px0);
    ctx.strokeStyle = th.text;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, py0); ctx.lineTo(mx, py1);
    ctx.stroke();
    ctx.setLineDash([]);
    const hz = this.rateNow();
    this.dot(ctx, mx, py1 - Math.min(1, hz / HZMAX) * (py1 - py0), 4, this.NA, 1);

    this.text(ctx, HZMAX + ' Hz', px0 - 5, py0 + 4, this.NA, this.MONO, 'right');
    this.text(ctx, '0', px0 - 5, py1 + 3, th.dim, this.MONO, 'right');
    this.text(ctx, 'how hard it is being pushed →', (px0 + px1) / 2, py1 + 15, th.dim, this.MONO, 'center');
    // The legend sits inside the plot, top left — both curves are
    // near the bottom over there, so nothing is hidden by it.
    this.text(ctx, 'real neuron: spikes/sec', px0 + 8, py0 + 12, this.NA, this.MONO);
    this.text(ctx, '(measured by simulating, not drawn by hand)', px0 + 8, py0 + 23, th.dim, this.MONO);
    this.text(ctx, 'AI neuron: max(0, Σ)', px0 + 8, py0 + 37, this.TX, this.MONO);
  },

  writeCompare() {
    const b = this.api.brain;
    const info = this.aiInfo;
    const hz = this.rateNow();
    const nSyn = b.nHid * b.nOut;

    this.$('spikeText').innerHTML = this.compareStory(hz, info);
    this.$('spikeNums').innerHTML = this.rows([
      ['real: what it sends', 'spikes, all the same size'],
      ['AI: what it sends', 'one number, any size'],
      ['real: firing now', hz > 0 ? hz.toFixed(0) + ' Hz' : 'silent'],
      ['AI: output now', info ? info.raw.toFixed(3) : '—'],
      ['real: one spike takes', 'about 1 ms'],
      ['AI: one output takes', info ? info.conns.length + ' multiply-adds' : '—'],
      ['real: top speed', 'a few hundred Hz'],
      ['AI: top output', 'unbounded — it just keeps rising'],
      ['real: can it go negative?', 'no — silence is the floor'],
      ['AI: can it go negative?', 'no either, max(0, Σ) clips it'],
      ['real: runs on', 'about 20 watts, whole brain'],
      ['your brain here', b.nHid + ' neurons, ' + nSyn.toLocaleString() + ' learned synapses']
    ]);
  },

  compareStory(hz, info) {
    const drivePct = Math.round(this.drive * 100);
    if (!this.fiCurve) return 'Measuring the real neuron\'s firing rate at twenty different strengths…';

    if (this.drive < 0.1) {
      return `Both of them are being pushed gently (<b>${drivePct}%</b>) and both are saying nothing. Now
        drag the slider up and watch <i>how</i> each one wakes up. They are not the same.`;
    }
    if (hz === 0 && this.drive < 0.15) {
      return `The real neuron is still silent — it has a hard floor it must cross. The artificial one is
        already producing a small number. Keep going.`;
    }
    return `Here is the connection. The real neuron answers with <b>${hz.toFixed(0)} spikes a second</b>;
      the artificial one answers with the single number <b>${info ? info.raw.toFixed(3) : '—'}</b>. That
      number is not pretending to be a voltage — it is standing in for a <b>firing rate</b>. An AI neuron
      throws away the individual spikes and keeps only how fast they were coming.
      Look at the two curves: the real one <b>snaps on</b> at about 50 Hz and then <b>flattens out</b>,
      because ion channels take time to recover and there is a speed limit. The AI one starts at zero and
      rises forever. That flattening is real biology the maths simply does not have.`;
  },

  /* ======================================================== */
  /* ACT 3 — THE LINK BETWEEN TWO NEURONS                     */
  /* ======================================================== */

  fireSynapse() {
    const sy = this.syn;
    sy.t = 0;
    sy.attempts++;
    sy.released = Math.random() < sy.p;
    if (sy.released) sy.hits++;
    sy.tx = [];
    sy.ca = [];
    for (let i = 0; i < 9; i++) sy.ca.push({ u: 0, o: (Math.random() - 0.5) * 0.7, d: 0.15 + Math.random() * 0.5 });
    if (sy.released) {
      for (let i = 0; i < 26; i++) {
        sy.tx.push({ u: 0, o: (Math.random() - 0.5) * 0.85, d: 0.5 + Math.random() * 0.9, land: Math.random() });
      }
    }
  },

  advanceSynapse() {
    const sy = this.syn;
    const dt = 0.09;                 // ms of synapse time per frame — deliberately slow
    if (sy.t >= 0) {
      sy.t += dt;
      for (const c of sy.ca) c.u = Math.min(1, c.u + dt * 1.4);
      for (const m of sy.tx) if (sy.t > m.d) m.u = Math.min(1, m.u + dt * 0.85);
      // The postsynaptic response: rises once transmitter lands, then decays.
      const bound = sy.tx.filter((m) => m.u >= 1).length;
      const target = sy.released ? (bound / 26) * 14 : 0;
      sy.psp += (target - sy.psp) * 0.10;
      if (sy.t > 26) { sy.t = -1; sy.tx = []; sy.ca = []; }
    } else {
      sy.psp *= 0.94;
    }
    if (sy.auto) {
      sy.nextAuto -= 1;
      if (sy.nextAuto <= 0 && sy.t < 0) { this.fireSynapse(); sy.nextAuto = 26; }
    }
  },

  drawSynapse(ctx, w, h) {
    const th = Viz.theme;
    const topH = h * 0.60;
    this.drawBiologicalSynapse(ctx, 14, 14, w - 28, topH);
    this.drawAiSynapse(ctx, 14, topH + 34, w - 28, h - topH - 48);
  },

  drawBiologicalSynapse(ctx, x, y, w, h) {
    const th = Viz.theme, sy = this.syn;
    this.frame(ctx, x, y, w, h, 'a real synapse');

    const midY = y + h * 0.48;
    const preX1 = x + w * 0.40;         // end of the sending terminal
    const cleftW = Math.max(34, w * 0.075);
    const postX0 = preX1 + cleftW;

    /* ---- the sending side ---- */
    const arriving = sy.t >= 0 && sy.t < 1.6;
    ctx.fillStyle = th.panel;
    ctx.beginPath();
    ctx.moveTo(x + 6, midY - 8);
    ctx.lineTo(x + w * 0.16, midY - 8);
    ctx.quadraticCurveTo(preX1, midY - h * 0.34, preX1, midY);
    ctx.quadraticCurveTo(preX1, midY + h * 0.34, x + w * 0.16, midY + 8);
    ctx.lineTo(x + 6, midY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = arriving ? this.HOT : th.axis;
    ctx.lineWidth = arriving ? 2 : 1;
    ctx.stroke();

    // the action potential running down the axon
    if (arriving) {
      const u = Math.min(1, sy.t / 1.6);
      const ax = x + 6 + u * (x + w * 0.16 - x - 6);
      this.dot(ctx, ax, midY, 7, this.HOT, 0.85);
      this.text(ctx, 'spike arriving', x + 8, midY - 16, this.HOT, this.MONO);
    }
    this.text(ctx, 'sending neuron', x + 8, y + 16, th.dim, this.MONO);

    /* ---- vesicles ---- */
    const vesX = preX1 - 40, vesY = midY;
    const fusing = sy.t >= 1.2 && sy.t < 5 && sy.released;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      const vx = vesX + Math.cos(a) * 20 - 8;
      const vy = vesY + Math.sin(a) * 18;
      this.dot(ctx, vx, vy, 7, this.TX, 0.20);
      ctx.strokeStyle = this.TX;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(vx, vy, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (sy.t >= 0 && sy.t < 6) {
      // the one that is docking
      const u = Math.min(1, sy.t / 1.8);
      const dx = vesX + u * (preX1 - 12 - vesX);
      this.dot(ctx, dx, midY, 7 * (fusing && sy.t > 1.8 ? Math.max(0, 1 - (sy.t - 1.8) / 1.2) : 1),
        this.TX, 0.6);
    }
    this.text(ctx, 'vesicles', vesX - 26, midY + 34, this.TX, this.MONO);

    /* ---- calcium coming in ---- */
    for (const c of sy.ca) {
      const cx = preX1 - 10 - c.o * 26;
      const cy = midY - 30 + c.u * 30;
      this.dot(ctx, cx, cy, 2.4, this.CA, 0.85 * (1 - c.u * 0.3));
    }
    if (sy.t >= 0 && sy.t < 3) this.text(ctx, 'Ca²⁺ in', preX1 - 40, midY - 34, this.CA, this.MONO);

    /* ---- the cleft ---- */
    ctx.fillStyle = th.bg;
    ctx.fillRect(preX1, y + 2, cleftW, h - 4);
    this.text(ctx, '20 nm', preX1 + cleftW / 2, y + h - 8, th.dim, this.MONO, 'center');

    /* ---- transmitter crossing ---- */
    for (const m of sy.tx) {
      const mx = preX1 + m.u * cleftW;
      const my = midY + m.o * h * 0.22 * (0.4 + m.u * 0.9);
      this.dot(ctx, mx, my, 2.2, this.TX, 0.9);
    }

    /* ---- the receiving side ---- */
    ctx.fillStyle = th.panel;
    ctx.beginPath();
    ctx.moveTo(postX0, midY - h * 0.30);
    ctx.quadraticCurveTo(postX0 + 30, midY - 10, x + w - 6, midY - 9);
    ctx.lineTo(x + w - 6, midY + 9);
    ctx.quadraticCurveTo(postX0 + 30, midY + 10, postX0, midY + h * 0.30);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = sy.psp > 1 ? this.TX : th.axis;
    ctx.lineWidth = sy.psp > 1 ? 2 : 1;
    ctx.stroke();
    this.text(ctx, 'receiving neuron', x + w - 8, y + 16, th.dim, this.MONO, 'right');

    // receptors along the face
    for (let i = 0; i < 6; i++) {
      const ry = midY - h * 0.22 + (i / 5) * h * 0.44;
      const hit = sy.psp > 1 && sy.released;
      ctx.strokeStyle = hit ? this.TX : th.axis;
      ctx.lineWidth = hit ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(postX0, ry - 3.5);
      ctx.lineTo(postX0 + 5, ry);
      ctx.lineTo(postX0, ry + 3.5);
      ctx.stroke();
    }
    this.text(ctx, 'receptors', postX0 + 8, midY + h * 0.30, th.dim, this.MONO);

    // the resulting voltage blip in the receiving neuron
    const gx = x + w * 0.70, gw = w * 0.26, gy = midY - h * 0.36, gh = h * 0.26;
    this.hline(ctx, gx, gx + gw, gy + gh, th.axis);
    ctx.strokeStyle = this.TX;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    ctx.lineTo(gx + gw * 0.4, gy + gh - (sy.psp / 16) * gh);
    ctx.quadraticCurveTo(gx + gw * 0.7, gy + gh - (sy.psp / 16) * gh * 0.4, gx + gw, gy + gh);
    ctx.stroke();
    this.text(ctx, '+' + sy.psp.toFixed(1) + ' mV', gx + gw, gy - 2, this.TX, this.MONO, 'right');
    this.text(ctx, 'it nudges, it does not command', gx, gy - 2, th.dim, this.MONO);

    // failure label
    if (sy.t >= 2 && !sy.released) {
      this.text(ctx, 'nothing released — this time it just failed',
        preX1 + cleftW + 10, midY + h * 0.40, this.HOT, this.BIG);
    }
  },

  drawAiSynapse(ctx, x, y, w, h) {
    const th = Viz.theme;
    this.frame(ctx, x, y, w, h, 'the same link in your brain');

    const b = this.api.brain;
    const j = Math.min(this.sel, b.nHid - 1);
    // The strongest thing this neuron has learned to say.
    let bestO = 0, bestW = 0;
    for (let o = 0; o < b.nOut; o++) {
      const wv = b.Who[j * b.nOut + o];
      if (wv > bestW) { bestW = wv; bestO = o; }
    }
    const tr = b.trace(Code.encode(this.colour));
    const a = tr.hid[j] || 0;
    const midY = y + h * 0.46;

    const boxW = Math.min(150, w * 0.20);
    const x1 = x + 14, x2 = x + w * 0.40, x3 = x + w - boxW - 14;

    const box = (bx, label, value, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(bx, midY - 17, boxW, 34);
      this.text(ctx, value, bx + boxW / 2, midY + 5, th.text, this.BIG, 'center');
      this.text(ctx, label, bx + boxW / 2, midY - 23, th.dim, this.MONO, 'center');
    };

    box(x1, 'neuron #' + j + ' fired this much', a.toFixed(4), th.axis);
    box(x2, 'the synapse — one number', bestW.toFixed(4), this.TX);
    box(x3, 'what lands on output #' + bestO, (a * bestW).toFixed(4), th.axis);

    const arrow = (ax0, ax1, label) => {
      ctx.strokeStyle = th.dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax0, midY);
      ctx.lineTo(ax1 - 5, midY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax1, midY);
      ctx.lineTo(ax1 - 6, midY - 3.5);
      ctx.lineTo(ax1 - 6, midY + 3.5);
      ctx.closePath();
      ctx.fillStyle = th.dim;
      ctx.fill();
      this.text(ctx, label, (ax0 + ax1) / 2, midY - 7, th.dim, this.MONO, 'center');
    };
    arrow(x1 + boxW, x2, '×');
    arrow(x2 + boxW, x3, '=');

    this.text(ctx, 'no delay · never fails · exactly the same answer every time',
      x + w / 2, midY + 34, th.dim, this.MONO, 'center');
    this.text(ctx, 'and to learn:  w  ←  w + ' + this.api.cfg.learningRate +
      ' × (how much it fired) × (how much the answer fired)',
      x + w / 2, midY + 48, this.TX, this.MONO, 'center');
  },

  writeSynapse() {
    const sy = this.syn;
    const b = this.api.brain;
    const nSyn = b.nHid * b.nOut;
    const measured = sy.attempts ? (sy.hits / sy.attempts) : 0;

    this.$('spikeText').innerHTML = this.synapseStory();
    this.$('spikeNums').innerHTML = this.rows([
      ['spikes sent', sy.attempts.toLocaleString()],
      ['times anything came out', sy.hits.toLocaleString()],
      ['so it actually worked', sy.attempts ? (measured * 100).toFixed(0) + '% of the time' : '—'],
      ['release probability set to', (sy.p * 100).toFixed(0) + '%'],
      ['AI synapse success rate', '100%, always'],
      ['gap it must cross', 'about 20 nm'],
      ['molecules in one vesicle', 'roughly 3,000'],
      ['delay across the gap', 'about 0.5 ms'],
      ['AI synapse delay', 'none'],
      ['getting stronger takes', 'minutes to hours, and new protein'],
      ['your AI synapse takes', 'one line of arithmetic'],
      ['synapses in your brain here', nSyn.toLocaleString()],
      ['synapses in your head', 'roughly 100,000,000,000,000']
    ]);
  },

  synapseStory() {
    const sy = this.syn;
    if (sy.attempts === 0) {
      return `Two neurons never touch. There is a gap of about <b>20 nanometres</b> between them, and the
        electrical spike cannot jump it. Press <b>Send a spike</b> and watch what actually has to happen
        instead — it is chemistry, not wiring.`;
    }
    if (sy.t >= 0 && sy.t < 3) {
      return `The spike has arrived. <b>Calcium</b> floods in, and that is the signal for a
        <b>vesicle</b> — a tiny bag holding a few thousand molecules of neurotransmitter — to fuse with the
        membrane and dump its contents into the gap.`;
    }
    if (sy.t >= 3 && sy.released) {
      return `The molecules are drifting across. There is no aiming and no guarantee; they diffuse. Those
        that reach a <b>receptor</b> on the other side pop it open, a trickle of charge flows, and the
        receiving neuron gets nudged <b>a few millivolts</b> closer to firing. One synapse is never enough
        on its own — it takes dozens arriving together.`;
    }
    if (sy.t >= 2 && !sy.released) {
      return `<b>Nothing happened.</b> The spike arrived, and no vesicle fused. Real synapses fail most of
        the time — around <b>${(sy.p * 100).toFixed(0)}%</b> success is normal. Your brain is built out of
        components that ignore you three times out of four, and it works anyway.`;
    }
    const measured = sy.attempts ? (sy.hits / sy.attempts) * 100 : 0;
    return `So far: <b>${sy.attempts}</b> spikes sent, <b>${sy.hits}</b> got through
      (<b>${measured.toFixed(0)}%</b>). Now look at the bottom half. Your brain's synapse is one number.
      It multiplies, every time, exactly, instantly, and it can be made stronger by writing a bigger number
      into it. The real one has to manufacture receptors and rebuild itself to do the same thing, and takes
      hours. Both of them are doing Hebb's rule — only one of them has to obey chemistry.`;
  }
};
