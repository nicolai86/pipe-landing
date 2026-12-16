(function () {
  'use strict';

  var WASM_URL = '../assets/dxf-healer-demo.wasm';

  // --- Built-in Broken DXF Presets (valid ASCII DXF parsed by the real Rust DXF parser) ---
  function dxfWrap(entities) {
    return (
      '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n' +
      '0\nSECTION\n2\nENTITIES\n' +
      entities.join('') +
      '0\nENDSEC\n0\nEOF\n'
    );
  }

  function dxfLine(layer, x1, y1, x2, y2) {
    return (
      '0\nLINE\n8\n' + layer +
      '\n10\n' + x1 + '\n20\n' + y1 +
      '\n11\n' + x2 + '\n21\n' + y2 + '\n'
    );
  }

  function dxfCircle(layer, cx, cy, r) {
    return (
      '0\nCIRCLE\n8\n' + layer +
      '\n10\n' + cx + '\n20\n' + cy +
      '\n40\n' + r + '\n'
    );
  }

  function dxfArc(layer, cx, cy, r, a0, a1) {
    return (
      '0\nARC\n8\n' + layer +
      '\n10\n' + cx + '\n20\n' + cy +
      '\n40\n' + r + '\n50\n' + a0 + '\n51\n' + a1 + '\n'
    );
  }

  function dxfSplineCurve(layer, pts) {
    // Emit a smooth dense curve via cubic-like polyline segments or spline points
    // Using DXF LWPOLYLINE with vertices along a smooth wave so both raw G1 and biarc fitting shine
    var out = '0\nLWPOLYLINE\n8\n' + layer + '\n90\n' + pts.length + '\n70\n0\n';
    for (var i = 0; i < pts.length; i++) {
      out += '10\n' + pts[i][0].toFixed(4) + '\n20\n' + pts[i][1].toFixed(4) + '\n';
    }
    return out;
  }

  function buildPresetBracket() {
    var e = [];
    // Outer 160x100 bracket with:
    // 1) Double-drawn top edge (duplicate collinear segment)
    e.push(dxfLine('CUT', 0, 100, 160, 100));
    e.push(dxfLine('CUT', 25, 100, 135, 100));
    // 2) Left & right walls
    e.push(dxfLine('CUT', 0, 0, 0, 100));
    e.push(dxfLine('CUT', 160, 0, 160, 100));
    // 3) Bottom wall with 0.04 mm open gap + T-junction rib meeting at x=80
    e.push(dxfLine('CUT', 0, 0, 79.98, 0));
    e.push(dxfLine('CUT', 80.02, 0, 160, 0));
    e.push(dxfLine('CUT', 80, 0, 80, 34));
    // 4) Clean circular bolt hole (exact analytic circle preserved)
    e.push(dxfCircle('CUT', 38, 62, 14));
    // 5) Self-intersecting bowtie cutout on right
    e.push(dxfLine('CUT', 102, 42, 144, 80));
    e.push(dxfLine('CUT', 144, 80, 144, 42));
    e.push(dxfLine('CUT', 144, 42, 102, 80));
    e.push(dxfLine('CUT', 102, 80, 102, 42));
    // 6) Exploded SCRIBE layer text "P-1" crossing left cut wall (x=0)
    // Scrambled stroke order (typical of exploded CAD exports) so rapid air-travel drops too
    e.push(dxfLine('SCRIBE', 24, 18, 24, 36));
    e.push(dxfLine('SCRIBE', -10, 18, -10, 36));
    e.push(dxfLine('SCRIBE', 10, 27, 18, 27));
    e.push(dxfLine('SCRIBE', 4, 36, 4, 27));
    e.push(dxfLine('SCRIBE', -10, 36, 4, 36));
    e.push(dxfLine('SCRIBE', 4, 27, -10, 27));
    return dxfWrap(e);
  }

  function buildPresetOverlappingCurves() {
    var e = [];
    // Two overlapping curved lobes (great for Split vs Outer Envelope Union + Biarc G2/G3 fitting!)
    // Left lobe: circle R=42 centered at (52, 55), tessellated into smooth polyline + exact bolt hole
    var n = 128;
    var lobe1 = [];
    for (var i = 0; i <= n; i++) {
      var a = (2 * Math.PI * i) / n;
      lobe1.push([52 + 42 * Math.cos(a), 55 + 42 * Math.sin(a)]);
    }
    e.push(dxfSplineCurve('CUT', lobe1));

    // Right lobe: wavy cam-like ellipse centered at (108, 55) overlapping left lobe
    var lobe2 = [];
    for (var j = 0; j <= n; j++) {
      var b = (2 * Math.PI * j) / n;
      var rx = 46 + 4 * Math.cos(2 * b);
      var ry = 36 + 3 * Math.sin(2 * b);
      lobe2.push([108 + rx * Math.cos(b), 55 + ry * Math.sin(b)]);
    }
    e.push(dxfSplineCurve('CUT', lobe2));

    // Duplicate partial arc on left lobe
    e.push(dxfArc('CUT', 52, 55, 42, 110, 250));

    // Two interior bolt holes (must survive Outer Envelope Union!)
    e.push(dxfCircle('CUT', 42, 55, 11));
    e.push(dxfCircle('CUT', 118, 55, 11));

    return dxfWrap(e);
  }

  function buildPresetExplodedScribe() {
    var e = [];
    // Clean 180x110 plate with rounded corners (4 lines + 4 arcs)
    var r = 14;
    e.push(dxfLine('CUT', r, 0, 180 - r, 0));
    e.push(dxfArc('CUT', 180 - r, r, r, 270, 360));
    e.push(dxfLine('CUT', 180, r, 180, 110 - r));
    e.push(dxfArc('CUT', 180 - r, 110 - r, r, 0, 90));
    e.push(dxfLine('CUT', 180 - r, 110, r, 110));
    e.push(dxfArc('CUT', r, 110 - r, r, 90, 180));
    e.push(dxfLine('CUT', 0, 110 - r, 0, r));
    e.push(dxfArc('CUT', r, r, r, 180, 270));
    // Two bolt holes
    e.push(dxfCircle('CUT', 22, 55, 8));
    e.push(dxfCircle('CUT', 158, 55, 8));

    // Exploded SCRIBE layer: scrambled bend grid + stick letters "H E F"
    // Deliberately scrambled order so rapid travel before Eulerian + 2-opt is huge!
    var scribeSegs = [
      // Grid box & crossbars
      [45, 18, 135, 18],
      [135, 92, 45, 92],
      [45, 55, 135, 55],
      [45, 18, 45, 92],
      [135, 18, 135, 92],
      [90, 18, 90, 92],
      // Letter 'H' (height 12mm, 6mm half-stem -> pneumatic <= 4mm or short stem)
      [54, 64, 54, 80],
      [66, 64, 66, 80],
      [54, 72, 66, 72],
      // Letter 'E' (compact 8mm height so half-stem is 4mm, ideal for pneumatic Mode B!)
      [100, 66, 100, 74],
      [100, 74, 108, 74],
      [100, 70, 106, 70],
      [100, 66, 108, 66],
      // Letter 'F' (compact 8mm height)
      [116, 66, 116, 74],
      [116, 74, 124, 74],
      [116, 70, 122, 70],
      // Bottom ticks
      [56, 26, 80, 26],
      [80, 26, 80, 44],
      [80, 44, 56, 44],
      [56, 44, 56, 26],
      [102, 26, 126, 26],
      [126, 26, 126, 44],
      [126, 44, 102, 44],
      [102, 44, 102, 26]
    ];
    // Shuffle deterministically (interleave opposite ends of plate)
    var order = [0, 14, 5, 19, 2, 11, 22, 7, 1, 16, 9, 20, 4, 12, 23, 6, 3, 15, 8, 18, 10, 21, 13, 17];
    for (var k = 0; k < order.length; k++) {
      var s = scribeSegs[order[k]];
      e.push(dxfLine('SCRIBE', s[0], s[1], s[2], s[3]));
    }
    return dxfWrap(e);
  }

  var PRESETS = {
    bracket: {
      filename: 'dirty-bracket.dxf',
      label: 'Broken Bracket Soup',
      defaultPolicy: 'split',
      defaultHead: 'drag_tip',
      content: buildPresetBracket()
    },
    curves: {
      filename: 'overlapping-flange-curves.dxf',
      label: 'Overlapping Curves & Biarcs',
      defaultPolicy: 'union',
      defaultHead: 'drag_tip',
      content: buildPresetOverlappingCurves()
    },
    scribe: {
      filename: 'exploded-scribe-plate.dxf',
      label: 'Exploded Scribe Grid & Text',
      defaultPolicy: 'split',
      defaultHead: 'pneumatic',
      content: buildPresetExplodedScribe()
    },
    gusset: {
      filename: 'mountain-truss-gusset-bracket.svg',
      label: 'Mountain-Truss Bracket (.svg)',
      defaultPolicy: 'union',
      defaultHead: 'pneumatic',
      defaultShowBiarcs: true,
      url: '../assets/mountain-truss-gusset-bracket.svg',
      content: null
    }
  };

  // --- WASM Loader ---
  var wasmInstancePromise = null;
  function getWasm() {
    if (!wasmInstancePromise) {
      wasmInstancePromise = fetch(WASM_URL)
        .then(function (resp) {
          if (!resp.ok) throw new Error('HTTP ' + resp.status + ' loading ' + WASM_URL);
          return resp.arrayBuffer();
        })
        .then(function (bytes) {
          return WebAssembly.instantiate(bytes, {});
        })
        .then(function (res) {
          return res.instance.exports;
        });
    }
    return wasmInstancePromise;
  }

  function runWasmHeal(exports, payloadObj) {
    var encoder = new TextEncoder();
    var decoder = new TextDecoder();
    var reqBytes = encoder.encode(JSON.stringify(payloadObj));
    var inPtr = exports.wasm_alloc(reqBytes.length);
    if (!inPtr) throw new Error('WASM allocation failed');

    try {
      new Uint8Array(exports.memory.buffer, inPtr, reqBytes.length).set(reqBytes);
      var t0 = performance.now();
      var outLen = exports.wasm_heal_dxf_json(inPtr, reqBytes.length);
      var elapsedMs = performance.now() - t0;
      var outPtr = exports.wasm_last_output_ptr();
      var outBytes = new Uint8Array(exports.memory.buffer, outPtr, outLen);
      var parsed = JSON.parse(decoder.decode(outBytes));
      parsed._elapsedMs = elapsedMs;
      return parsed;
    } finally {
      exports.wasm_dealloc(inPtr, reqBytes.length);
    }
  }

  // --- Canvas Rendering ---
  function setupCanvas(canvas) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(280, Math.round(rect.width));
    var h = Math.max(220, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function makeTransform(bounds, w, h) {
    var pad = 22;
    var bw = Math.max(1e-3, bounds[2] - bounds[0]);
    var bh = Math.max(1e-3, bounds[3] - bounds[1]);
    var scale = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
    var ox = (w - bw * scale) * 0.5 - bounds[0] * scale;
    var oy = (h - bh * scale) * 0.5 + bounds[3] * scale;
    return {
      scale: scale,
      tx: function (x) { return ox + x * scale; },
      ty: function (y) { return oy - y * scale; }
    };
  }

  function drawGrid(ctx, w, h) {
    ctx.fillStyle = '#0b111a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    var step = 28;
    ctx.beginPath();
    for (var x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (var y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  function strokePolyline(ctx, tf, pts, color, width, dash) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(tf.tx(pts[0][0]), tf.ty(pts[0][1]));
    for (var i = 1; i < pts.length; i++) {
      ctx.lineTo(tf.tx(pts[i][0]), tf.ty(pts[i][1]));
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawBefore(canvas, data) {
    var view = setupCanvas(canvas);
    var ctx = view.ctx;
    drawGrid(ctx, view.w, view.h);
    var tf = makeTransform(data.bounds, view.w, view.h);

    // Raw cut entities
    for (var i = 0; i < data.rawCut.length; i++) {
      strokePolyline(ctx, tf, data.rawCut[i], '#cbd5e1', 1.8, null);
    }
    // Raw scribe rapid hops (red dashed)
    for (var r = 1; r < data.rawScribe.length; r++) {
      var prev = data.rawScribe[r - 1];
      var curr = data.rawScribe[r];
      if (prev.length && curr.length) {
        strokePolyline(ctx, tf, [prev[prev.length - 1], curr[0]], 'rgba(244, 63, 94, 0.55)', 1.1, [4, 4]);
      }
    }
    // Raw scribe strokes
    for (var s = 0; s < data.rawScribe.length; s++) {
      strokePolyline(ctx, tf, data.rawScribe[s], '#a78bfa', 1.8, null);
    }
  }

  function drawAfter(canvas, data, showBiarcs) {
    var view = setupCanvas(canvas);
    var ctx = view.ctx;
    drawGrid(ctx, view.w, view.h);
    var tf = makeTransform(data.bounds, view.w, view.h);

    // Healed CCW outer loops (emerald fill + stroke)
    for (var i = 0; i < data.healedOuter.length; i++) {
      var pts = data.healedOuter[i];
      if (pts.length >= 3) {
        ctx.save();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.10)';
        ctx.beginPath();
        ctx.moveTo(tf.tx(pts[0][0]), tf.ty(pts[0][1]));
        for (var k = 1; k < pts.length; k++) {
          ctx.lineTo(tf.tx(pts[k][0]), tf.ty(pts[k][1]));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      strokePolyline(ctx, tf, pts, '#10b981', 2.2, null);
    }

    // Healed CW holes (dark cutout + cyan stroke)
    for (var h = 0; h < data.healedHoles.length; h++) {
      var hpts = data.healedHoles[h];
      if (hpts.length >= 3) {
        ctx.save();
        ctx.fillStyle = '#0b111a';
        ctx.beginPath();
        ctx.moveTo(tf.tx(hpts[0][0]), tf.ty(hpts[0][1]));
        for (var j = 1; j < hpts.length; j++) {
          ctx.lineTo(tf.tx(hpts[j][0]), tf.ty(hpts[j][1]));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      strokePolyline(ctx, tf, hpts, '#06b6d4', 2.0, null);
    }

    // Healed open cut paths (dashed orange, distinct from gold G2/G3 arcs)
    for (var o = 0; o < data.healedOpenCut.length; o++) {
      strokePolyline(ctx, tf, data.healedOpenCut[o], '#f97316', 2.0, [6, 3]);
    }

    // Remaining scribe rapid hops (faint rose dashed)
    for (var r = 1; r < data.healedScribe.length; r++) {
      var prev = data.healedScribe[r - 1];
      var curr = data.healedScribe[r];
      if (prev.length && curr.length) {
        strokePolyline(ctx, tf, [prev[prev.length - 1], curr[0]], 'rgba(244, 63, 94, 0.45)', 1.0, [4, 4]);
      }
    }
    // Eulerian merged scribe trails
    for (var s = 0; s < data.healedScribe.length; s++) {
      strokePolyline(ctx, tf, data.healedScribe[s], '#a78bfa', 2.1, null);
    }

    // Optional G2/G3 biarc overlay
    if (showBiarcs && data.biarcArcs && data.biarcArcs.length) {
      ctx.save();
      for (var a = 0; a < data.biarcArcs.length; a++) {
        var arc = data.biarcArcs[a];
        var cx = tf.tx(arc.center[0]);
        var cy = tf.ty(arc.center[1]);
        var rad = arc.radius * tf.scale;
        if (!isFinite(rad) || rad < 0.5 || rad > 50000) continue;
        // Canvas Y is inverted relative to math Y, so math CCW = canvas anticlockwise=true
        var ang0 = Math.atan2(tf.ty(arc.start[1]) - cy, tf.tx(arc.start[0]) - cx);
        var ang1 = Math.atan2(tf.ty(arc.end[1]) - cy, tf.tx(arc.end[0]) - cx);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, ang0, ang1, arc.ccw);
        ctx.stroke();

        // Join endpoint dot
        ctx.fillStyle = '#0b111a';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(tf.tx(arc.start[0]), tf.ty(arc.start[1]), 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function formatBanner(stats, elapsedMs, filename) {
    var parts = [];
    if (stats.duplicatesMerged > 0) {
      parts.push(stats.duplicatesMerged + (stats.duplicatesMerged === 1 ? ' duplicate merged' : ' duplicates merged'));
    }
    if (stats.tJunctionsResolved > 0) {
      parts.push(stats.tJunctionsResolved + (stats.tJunctionsResolved === 1 ? ' T-junction resolved' : ' T-junctions resolved'));
    }
    if (stats.selfIntersectionsSplit > 0) {
      parts.push(stats.selfIntersectionsSplit + (stats.selfIntersectionsSplit === 1 ? ' self-intersection split' : ' self-intersections split'));
    }
    if (stats.microSliversRemoved > 0) {
      parts.push(stats.microSliversRemoved + (stats.microSliversRemoved === 1 ? ' sliver removed' : ' slivers removed'));
    }
    if (stats.cleanBypassContours > 0 && parts.length === 0) {
      parts.push(stats.cleanBypassContours + ' clean contours bypassed BSP');
    }
    var summary = parts.length ? parts.join(', ') : 'Geometry verified clean (0 repairs needed)';
    return filename + ' healed in ' + elapsedMs.toFixed(2) + ' ms: ' + summary;
  }

  function initWidget() {
    var root = document.getElementById('dxf-healer-playground');
    if (!root) return;

    var state = {
      filename: PRESETS.bracket.filename,
      content: PRESETS.bracket.content,
      policy: PRESETS.bracket.defaultPolicy,
      scribeHead: PRESETS.bracket.defaultHead,
      fallbackUnits: 'metric',
      showBiarcs: true,
      lastData: null
    };

    var presetBtns = root.querySelectorAll('[data-preset]');
    var policySel = root.querySelector('#dxf-policy');
    var headSel = root.querySelector('#dxf-scribe-head');
    var unitSel = root.querySelector('#dxf-units');
    var biarcChk = root.querySelector('#dxf-show-biarcs');
    var fileInput = root.querySelector('#dxf-file-input');
    var dropZone = root.querySelector('#dxf-dropzone');
    var bannerEl = root.querySelector('#dxf-banner');
    var canvasBefore = root.querySelector('#dxf-canvas-before');
    var canvasAfter = root.querySelector('#dxf-canvas-after');
    var mTime = root.querySelector('#dxf-m-time');
    var mTimeSub = root.querySelector('#dxf-m-time-sub');
    var mRepairs = root.querySelector('#dxf-m-repairs');
    var mRepairsSub = root.querySelector('#dxf-m-repairs-sub');
    var mBiarcs = root.querySelector('#dxf-m-biarcs');
    var mBiarcsSub = root.querySelector('#dxf-m-biarcs-sub');
    var mScribe = root.querySelector('#dxf-m-scribe');
    var mScribeSub = root.querySelector('#dxf-m-scribe-sub');

    function setActivePreset(key) {
      for (var i = 0; i < presetBtns.length; i++) {
        var b = presetBtns[i];
        b.classList.toggle('is-active', b.getAttribute('data-preset') === key);
      }
    }

    function runAndRender() {
      bannerEl.textContent = 'Running pure-Rust WebAssembly healer...';
      getWasm()
        .then(function (exports) {
          var data = runWasmHeal(exports, {
            filename: state.filename,
            content: state.content,
            policy: state.policy,
            scribeHead: state.scribeHead,
            maxOvertraceMm: state.scribeHead === 'pneumatic' ? 4.0 : 0.0,
            fallbackUnits: state.fallbackUnits
          });
          if (!data.ok) {
            bannerEl.textContent = 'Error: ' + (data.error || 'Unable to parse file');
            return;
          }
          state.lastData = data;
          var st = data.stats;
          bannerEl.textContent = formatBanner(st, data._elapsedMs, state.filename);

          mTime.textContent = data._elapsedMs.toFixed(2) + ' ms';
          var openCount = data.healedOpenCut ? data.healedOpenCut.length : 0;
          var loopTxt = st.closedLoopsOutput + (st.closedLoopsOutput === 1 ? ' closed loop' : ' closed loops');
          var openTxt = openCount + (openCount === 1 ? ' open cut' : ' open cuts');
          mTimeSub.textContent = st.bspNodesVisited > 0
            ? loopTxt + ', ' + openTxt
            : 'Fast clean-plate bypass, ' + loopTxt;

          var totalFixes = st.duplicatesMerged + st.tJunctionsResolved + st.selfIntersectionsSplit + st.microSliversRemoved;
          mRepairs.textContent = totalFixes + (totalFixes === 1 ? ' fix' : ' fixes');
          mRepairsSub.textContent =
            st.duplicatesMerged + ' dup, ' +
            st.tJunctionsResolved + ' T-junc, ' +
            st.selfIntersectionsSplit + ' split' +
            (st.exactArcCirclesPreserved ? ', ' + st.exactArcCirclesPreserved + (st.exactArcCirclesPreserved === 1 ? ' exact circle' : ' exact circles') : '');

          if (st.rawG1Blocks > 0) {
            var ratio = st.fittedTotalBlocks > 0 ? (st.rawG1Blocks / st.fittedTotalBlocks) : 1;
            mBiarcs.textContent = st.rawG1Blocks + ' -> ' + st.fittedTotalBlocks + ' blocks';
            mBiarcsSub.textContent = st.fittedArcCount + ' G2/G3 arcs (' + ratio.toFixed(1) + 'x compression)';
          } else {
            mBiarcs.textContent = '0 cut blocks';
            mBiarcsSub.textContent = 'No cut contours in file';
          }

          if (st.scribeInputStrokes > 0) {
            var savedPct = Math.round((1 - st.scribeOutputTrails / st.scribeInputStrokes) * 100);
            mScribe.textContent = st.scribeInputStrokes + ' -> ' + st.scribeOutputTrails + ' lifts';
            mScribeSub.textContent =
              (savedPct >= 0 ? '-' + savedPct + '% lifts' : 'optimal') +
              ', rapid ' + Math.round(st.scribeRapidBeforeMm) + ' -> ' + Math.round(st.scribeRapidAfterMm) + ' mm';
          } else {
            mScribe.textContent = 'No scribe layer';
            mScribeSub.textContent = 'Cut-only file';
          }

          drawBefore(canvasBefore, data);
          drawAfter(canvasAfter, data, state.showBiarcs);
        })
        .catch(function (err) {
          bannerEl.textContent = 'WASM load error: ' + err.message;
        });
    }

    for (var i = 0; i < presetBtns.length; i++) {
      presetBtns[i].addEventListener('click', function () {
        var key = this.getAttribute('data-preset');
        var p = PRESETS[key];
        if (!p) return;
        function applyPreset(text) {
          state.filename = p.filename;
          state.content = text;
          state.policy = p.defaultPolicy;
          state.scribeHead = p.defaultHead;
          state.showBiarcs = p.defaultShowBiarcs !== undefined ? Boolean(p.defaultShowBiarcs) : true;
          policySel.value = state.policy;
          headSel.value = state.scribeHead;
          biarcChk.checked = state.showBiarcs;
          setActivePreset(key);
          runAndRender();
        }
        if (p.content != null) {
          applyPreset(p.content);
        } else if (p.url) {
          bannerEl.textContent = 'Loading ' + p.filename + '...';
          fetch(p.url)
            .then(function (r) {
              if (!r.ok) throw new Error('HTTP ' + r.status);
              return r.text();
            })
            .then(function (txt) {
              p.content = txt;
              applyPreset(txt);
            })
            .catch(function (err) {
              bannerEl.textContent = 'Failed to load preset: ' + err.message;
            });
        }
      });
    }

    policySel.addEventListener('change', function () {
      state.policy = policySel.value;
      runAndRender();
    });
    headSel.addEventListener('change', function () {
      state.scribeHead = headSel.value;
      runAndRender();
    });
    unitSel.addEventListener('change', function () {
      state.fallbackUnits = unitSel.value;
      runAndRender();
    });
    biarcChk.addEventListener('change', function () {
      state.showBiarcs = biarcChk.checked;
      if (state.lastData) {
        drawAfter(canvasAfter, state.lastData, state.showBiarcs);
      }
    });

    function loadFile(file) {
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        state.filename = file.name || 'uploaded.dxf';
        state.content = String(reader.result || '');
        setActivePreset('');
        runAndRender();
      };
      reader.readAsText(file);
    }

    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) {
        loadFile(fileInput.files[0]);
      }
    });

    dropZone.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      dropZone.classList.add('is-dragover');
    });
    dropZone.addEventListener('dragleave', function () {
      dropZone.classList.remove('is-dragover');
    });
    dropZone.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dropZone.classList.remove('is-dragover');
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]) {
        loadFile(ev.dataTransfer.files[0]);
      }
    });

    window.addEventListener('resize', function () {
      if (state.lastData) {
        drawBefore(canvasBefore, state.lastData);
        drawAfter(canvasAfter, state.lastData, state.showBiarcs);
      }
    });

    setActivePreset('bracket');
    policySel.value = state.policy;
    headSel.value = state.scribeHead;
    biarcChk.checked = state.showBiarcs;
    runAndRender();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWidget);
  } else {
    initWidget();
  }
})();
