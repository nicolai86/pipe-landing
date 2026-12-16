(function () {
  "use strict";

  const root = document.getElementById("thc-scope-demo");
  if (!root) return;

  const DATA_URL = root.getAttribute("data-src") || "../assets/thc-oscilloscope-data.json";

  // Inject scoped dark-slate oscilloscope styles
  const style = document.createElement("style");
  style.textContent = `
    .thc-scope-demo {
      margin: 1.75rem 0 2rem;
      background: #0b1120;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 1rem 1.15rem 1.1rem;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    }
    .thc-scope-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      margin-bottom: 0.7rem;
    }
    .thc-scope-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }
    .thc-scope-btn {
      appearance: none;
      background: #111827;
      color: #cbd5e1;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 0.42rem 0.78rem;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.14s ease;
    }
    .thc-scope-btn:hover { border-color: #64748b; color: #f8fafc; }
    .thc-scope-btn.active-before {
      background: #4c0519;
      border-color: #f43f5e;
      color: #fda4af;
    }
    .thc-scope-btn.active-after {
      background: #06281e;
      border-color: #10b981;
      color: #6ee7b7;
    }
    .thc-scope-meta {
      font-size: 0.79rem;
      color: #94a3b8;
      margin-bottom: 0.55rem;
    }
    .thc-scope-hud {
      display: flex;
      flex-wrap: wrap;
      gap: 0.85rem;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 8px;
      padding: 0.45rem 0.75rem;
      margin-bottom: 0.65rem;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.76rem;
      color: #cbd5e1;
    }
    .thc-scope-hud span b { color: #f8fafc; font-weight: 700; }
    .thc-scope-hud .ad-on { color: #fda4af; font-weight: 700; }
    .thc-scope-hud .ad-off { color: #6ee7b7; font-weight: 700; }
    .thc-scope-canvas-wrap {
      position: relative;
      width: 100%;
      user-select: none;
      cursor: crosshair;
    }
    .thc-scope-canvas-wrap canvas {
      display: block;
      width: 100%;
      height: 460px;
      border-radius: 10px;
      background: #0f172a;
      border: 1px solid #1e293b;
    }
    .thc-scope-hint {
      margin-top: 0.5rem;
      font-size: 0.76rem;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `;
  document.head.appendChild(style);

  root.innerHTML = `
    <div class="thc-scope-head">
      <div class="thc-scope-tabs">
        <button type="button" class="thc-scope-btn active-before" data-mode="before">BEFORE: 465 ms False Anti-Dive</button>
        <button type="button" class="thc-scope-btn" data-mode="after">AFTER: 62 mm Z Travel (0 ms AD)</button>
      </div>
      <button type="button" class="thc-scope-btn" data-action="reset">Reset Zoom</button>
    </div>
    <div class="thc-scope-meta" id="thc-scope-meta">Loading real FastCut Elite hardware telemetry...</div>
    <div class="thc-scope-hud" id="thc-scope-hud">Hover or drag across any panel to inspect live 4-channel STM32 telemetry.</div>
    <div class="thc-scope-canvas-wrap">
      <canvas id="thc-scope-canvas"></canvas>
    </div>
    <div class="thc-scope-hint">
      <span>Drag horizontally to box-zoom | Double-click to reset zoom</span>
      <span>Source: Unedited STM32CubeMonitor captures (FastCut Elite, Powermax85 SYNC, 350 IPM)</span>
    </div>
  `;

  const metaEl = root.querySelector("#thc-scope-meta");
  const hudEl = root.querySelector("#thc-scope-hud");
  const canvas = root.querySelector("#thc-scope-canvas");
  const ctx = canvas.getContext("2d");
  const btnBefore = root.querySelector('[data-mode="before"]');
  const btnAfter = root.querySelector('[data-mode="after"]');
  const btnReset = root.querySelector('[data-action="reset"]');

  let dataset = null;
  let mode = "before";
  let viewMinT = 0;
  let viewMaxT = 1;
  let hoverT = null;
  let dragStartX = null;
  let dragCurrX = null;

  const PAD_L = 58;
  const PAD_R = 16;
  const PAD_T = 14;
  const PAD_B = 26;
  const GAP = 14;

  function getTrace() {
    return dataset[mode].trace;
  }

  function setMode(nextMode) {
    mode = nextMode;
    btnBefore.className = "thc-scope-btn" + (mode === "before" ? " active-before" : "");
    btnAfter.className = "thc-scope-btn" + (mode === "after" ? " active-after" : "");
    const tr = getTrace();
    viewMinT = tr.t[0];
    viewMaxT = tr.t[tr.t.length - 1];
    hoverT = null;
    metaEl.textContent = dataset[mode].summary;
    render();
    updateHud(null);
  }

  function xToT(x, width) {
    const plotW = width - PAD_L - PAD_R;
    const u = Math.max(0, Math.min(1, (x - PAD_L) / plotW));
    return viewMinT + u * (viewMaxT - viewMinT);
  }

  function tToX(t, width) {
    const plotW = width - PAD_L - PAD_R;
    return PAD_L + ((t - viewMinT) / (viewMaxT - viewMinT)) * plotW;
  }

  function findNearestIdx(tr, tVal) {
    let lo = 0;
    let hi = tr.t.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tr.t[mid] < tVal) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && Math.abs(tr.t[lo - 1] - tVal) < Math.abs(tr.t[lo] - tVal)) return lo - 1;
    return lo;
  }

  function updateHud(tVal) {
    if (!dataset) return;
    const tr = getTrace();
    const idx = tVal === null ? Math.floor(tr.t.length * 0.62) : findNearestIdx(tr, tVal);
    const t = tr.t[idx];
    const va = tr.va[idx];
    const vt = tr.vt[idx];
    const z = tr.z[idx];
    const vz = tr.vz[idx];
    const spdMm = tr.spd[idx];
    const spdIpm = (spdMm / 25.4) * 60.0;
    const ad = tr.ad[idx];
    const verr = vt > 20 ? (va - vt).toFixed(1) + " V" : "n/a";
    hudEl.innerHTML =
      `<span>t=<b>${t.toFixed(3)} s</b></span>` +
      `<span>V_arc=<b>${va.toFixed(1)} V</b></span>` +
      `<span>V_targ=<b>${vt > 20 ? vt.toFixed(1) + " V" : "--"}</b></span>` +
      `<span>V_err=<b>${verr}</b></span>` +
      `<span>Z=<b>${z >= 0 ? "+" : ""}${z.toFixed(2)} mm</b></span>` +
      `<span>Z_vel=<b>${vz >= 0 ? "+" : ""}${vz.toFixed(1)} mm/s</b></span>` +
      `<span>XY=<b>${spdIpm.toFixed(0)} IPM</b></span>` +
      `<span class="${ad ? "ad-on" : "ad-off"}">AD: ${ad ? "HOLD" : "OFF"}</span>`;
  }

  function render() {
    if (!dataset) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(320, Math.floor(rect.width));
    const H = 460;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);

    const tr = getTrace();
    const plotW = W - PAD_L - PAD_R;
    const availH = H - PAD_T - PAD_B - GAP * 3;
    const pH = availH / 4;
    const isBefore = mode === "before";

    const panels = [
      {
        title: "1. Arc Voltage (V_arc cyan vs V_target amber)",
        yMin: 70, yMax: isBefore ? 235 : 155,
        ticks: isBefore ? [80, 140, 200] : [80, 115, 150],
        unit: "V",
        series: [
          { arr: tr.vt, col: "#f59e0b", lw: 1.5, dash: [5, 4], skipZero: true },
          { arr: tr.va, col: "#06b6d4", lw: 2.0, dash: [] }
        ]
      },
      {
        title: "2. Physical Z Travel (+UP, mm)",
        yMin: isBefore ? -14 : -24, yMax: isBefore ? 15 : 18,
        ticks: isBefore ? [-10, 0, 10] : [-20, 0, 15],
        unit: "mm",
        series: [
          { arr: tr.z, col: isBefore ? "#f43f5e" : "#10b981", lw: 2.2, dash: [] }
        ]
      },
      {
        title: "3. Z Velocity (+UP, mm/s)",
        yMin: -85, yMax: 85,
        ticks: [-60, 0, 60],
        unit: "mm/s",
        series: [
          { arr: tr.vz, col: "#a78bfa", lw: 1.8, dash: [] }
        ]
      },
      {
        title: "4. XY Path Speed (mm/s)",
        yMin: 0, yMax: 175,
        ticks: [0, 80, 150],
        unit: "mm/s",
        series: [
          { arr: tr.spd, col: "#f59e0b", lw: 1.8, dash: [] }
        ]
      }
    ];

    // Pre-compute anti-dive spans
    const adSpans = [];
    let adStart = null;
    for (let i = 0; i < tr.t.length; i++) {
      if (tr.ad[i] && adStart === null) adStart = tr.t[i];
      else if (!tr.ad[i] && adStart !== null) {
        adSpans.push([adStart, tr.t[i]]);
        adStart = null;
      }
    }
    if (adStart !== null) adSpans.push([adStart, tr.t[tr.t.length - 1]]);

    panels.forEach((p, idx) => {
      const y0 = PAD_T + idx * (pH + GAP);
      const y1 = y0 + pH;

      // Panel bg
      ctx.fillStyle = "#111827";
      ctx.fillRect(PAD_L, y0, plotW, pH);

      // Anti-dive shading
      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD_L, y0, plotW, pH);
      ctx.clip();

      ctx.fillStyle = "rgba(244, 63, 94, 0.16)";
      for (const [s0, s1] of adSpans) {
        const x0 = tToX(s0, W);
        const x1 = tToX(s1, W);
        if (x1 >= PAD_L && x0 <= PAD_L + plotW) {
          ctx.fillRect(Math.max(PAD_L, x0), y0, Math.max(2, x1 - x0), pH);
        }
      }

      // Horizontal grid
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      for (const tk of p.ticks) {
        const yy = y1 - ((tk - p.yMin) / (p.yMax - p.yMin)) * pH;
        ctx.beginPath();
        ctx.moveTo(PAD_L, yy);
        ctx.lineTo(PAD_L + plotW, yy);
        ctx.stroke();
      }

      // Series lines
      for (const s of p.series) {
        ctx.strokeStyle = s.col;
        ctx.lineWidth = s.lw;
        ctx.setLineDash(s.dash);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < tr.t.length; i++) {
          const tv = tr.t[i];
          if (tv < viewMinT - 0.05 || tv > viewMaxT + 0.05) continue;
          const v = s.arr[i];
          if (s.skipZero && v < 20) { started = false; continue; }
          const xx = tToX(tv, W);
          const vc = Math.max(p.yMin, Math.min(p.yMax, v));
          const yy = y1 - ((vc - p.yMin) / (p.yMax - p.yMin)) * pH;
          if (!started) { ctx.moveTo(xx, yy); started = true; }
          else ctx.lineTo(xx, yy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Border
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD_L, y0, plotW, pH);

      // Y ticks
      ctx.fillStyle = "#94a3b8";
      ctx.font = "10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "right";
      for (const tk of p.ticks) {
        const yy = y1 - ((tk - p.yMin) / (p.yMax - p.yMin)) * pH;
        ctx.fillText(String(tk), PAD_L - 6, yy + 3.5);
      }

      // Panel title
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(p.title, PAD_L + 7, y0 + 13);
    });

    // X-axis time ticks
    ctx.fillStyle = "#94a3b8";
    ctx.font = "10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    const nTicks = 5;
    for (let k = 0; k <= nTicks; k++) {
      const tv = viewMinT + (k / nTicks) * (viewMaxT - viewMinT);
      const xx = tToX(tv, W);
      ctx.fillText(tv.toFixed(2) + " s", xx, H - 8);
    }

    // Drag zoom box
    if (dragStartX !== null && dragCurrX !== null && Math.abs(dragCurrX - dragStartX) > 4) {
      const bx0 = Math.max(PAD_L, Math.min(dragStartX, dragCurrX));
      const bx1 = Math.min(PAD_L + plotW, Math.max(dragStartX, dragCurrX));
      ctx.fillStyle = "rgba(6, 182, 212, 0.16)";
      ctx.fillRect(bx0, PAD_T, bx1 - bx0, H - PAD_T - PAD_B);
      ctx.strokeStyle = "#06b6d4";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx0, PAD_T, bx1 - bx0, H - PAD_T - PAD_B);
    }

    // Hover crosshair
    if (hoverT !== null && hoverT >= viewMinT && hoverT <= viewMaxT) {
      const hx = tToX(hoverT, W);
      ctx.strokeStyle = "rgba(248, 250, 252, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, PAD_T);
      ctx.lineTo(hx, H - PAD_B);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  btnBefore.addEventListener("click", () => setMode("before"));
  btnAfter.addEventListener("click", () => setMode("after"));
  btnReset.addEventListener("click", () => {
    if (!dataset) return;
    const tr = getTrace();
    viewMinT = tr.t[0];
    viewMaxT = tr.t[tr.t.length - 1];
    render();
  });

  canvas.addEventListener("mousedown", (e) => {
    const r = canvas.getBoundingClientRect();
    dragStartX = e.clientX - r.left;
    dragCurrX = dragStartX;
  });

  window.addEventListener("mousemove", (e) => {
    if (!dataset) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (dragStartX !== null) {
      dragCurrX = x;
      render();
      return;
    }
    if (x >= PAD_L && x <= r.width - PAD_R && y >= 0 && y <= r.height) {
      hoverT = xToT(x, r.width);
      updateHud(hoverT);
      render();
    }
  });

  window.addEventListener("mouseup", () => {
    if (dragStartX !== null && dragCurrX !== null && dataset) {
      const r = canvas.getBoundingClientRect();
      if (Math.abs(dragCurrX - dragStartX) > 10) {
        const tA = xToT(Math.min(dragStartX, dragCurrX), r.width);
        const tB = xToT(Math.max(dragStartX, dragCurrX), r.width);
        if (tB - tA > 0.02) {
          viewMinT = tA;
          viewMaxT = tB;
        }
      }
      dragStartX = null;
      dragCurrX = null;
      render();
    }
  });

  canvas.addEventListener("dblclick", () => {
    if (!dataset) return;
    const tr = getTrace();
    viewMinT = tr.t[0];
    viewMaxT = tr.t[tr.t.length - 1];
    render();
  });

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => render()).observe(canvas);
  }

  fetch(DATA_URL)
    .then((res) => res.json())
    .then((json) => {
      dataset = json;
      setMode("before");
    })
    .catch(() => {
      metaEl.textContent = "Could not load oscilloscope telemetry JSON.";
    });
})();
