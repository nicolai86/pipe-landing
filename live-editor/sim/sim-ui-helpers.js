/**
 * sim-ui-helpers.js — Pure UI/DOM helpers and WASM G-code parser entry point.
 *
 * All G-code parsing delegates unconditionally to native Rust `rotary-nester-wasm`
 * (`WasmGCodeState`) with zero JS parser fallback.
 */

export function parseGCodeToSegments(gcodeText, stockRadius = 25.0, rapidFeed = 3000.0, options = {}) {
  const wasm = (typeof globalThis !== 'undefined' && globalThis.RotaryNesterWasm) ? globalThis.RotaryNesterWasm : null;
  if (!wasm || typeof wasm.isReady !== 'function' || !wasm.isReady() || typeof wasm.parseGCode !== 'function') {
    const err = new Error('rotary-nester-wasm is not initialized; G-code simulation parser unavailable');
    if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
      window.RotaryErrors.capture(err, { action: 'parseGCodeToSegments', kind: 'caught_error' });
    }
    throw err;
  }
  const result = wasm.parseGCode(gcodeText, stockRadius, rapidFeed, options);
  if (!result) {
    const err = new Error('rotary-nester-wasm parseGCode failed to produce simulation segments');
    if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
      window.RotaryErrors.capture(err, { action: 'parseGCodeToSegments', kind: 'caught_error' });
    }
    throw err;
  }
  return result;
}

export function drawRoundedRect(ctx, w, h, radius) {
  const r = Math.min(Math.max(radius || 0, 0), w / 2 - 0.5, h / 2 - 0.5);
  const hw = w / 2, hh = h / 2;
  if (r <= 0.5) {
    ctx.moveTo(-hw, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.closePath();
    return;
  }
  ctx.moveTo(-hw + r, -hh); ctx.lineTo(hw - r, -hh);
  ctx.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false); ctx.lineTo(hw, hh - r);
  ctx.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false); ctx.lineTo(-hw + r, hh);
  ctx.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false); ctx.lineTo(-hw, -hh + r);
  ctx.absarc(-hw + r, -hh + r, r, Math.PI, (3 * Math.PI) / 2, false); ctx.closePath();
}

/** Maps simulator telemetry to 1-based G-code listing line (0 when idle at t = 0). */
export function listingLineForTelemetry(t) {
  if (!t || (t.playbackState === 'idle' && !(t.currentTime > 0))) return 0;
  const n = Number(t.lineNum);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Normalises G-code text (CRLF -> LF, trim trailing whitespace) without altering line numbering. */
export function normalizeGCodeForCompare(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
}

/** Returns first right-pane G-code panel whose text matches the simulated program, or null. */
export function pickPanelForProgram(candidates, gcodeText) {
  const want = normalizeGCodeForCompare(gcodeText);
  if (!want || !candidates) return null;
  for (const el of candidates) {
    if (el && normalizeGCodeForCompare(el.textContent) === want) return el;
  }
  return null;
}

/** Formats KinematicsDiagnostics telemetry into a compact shop-floor summary string without internal solver details. */
export function formatKinematicsTelemetrySummary(diag) {
  if (!diag || typeof diag !== 'object') return '';
  const cycleRaw = Number(diag.estimated_cycle_time_sec ?? diag.EstimatedCycleTimeSec);
  const cycleSec = Number.isFinite(cycleRaw) && cycleRaw > 0 ? cycleRaw : 0;
  const rawWarnings = Array.isArray(diag.warnings) ? diag.warnings : (Array.isArray(diag.Warnings) ? diag.Warnings : []);
  const warnings = rawWarnings.filter((w) => typeof w === 'string' && w.trim() !== '');

  const parts = [];
  if (warnings.length > 0) parts.push(`${warnings.length} warning${warnings.length === 1 ? '' : 's'}`);
  if (parts.length === 0 && cycleSec > 0) parts.push(`Est. cycle ${cycleSec.toFixed(1)}s`);
  return parts.join(' • ');
}

/** Forwards non-empty KinematicsDiagnostics warnings to window.RotaryErrors.capture when present. */
export function reportKinematicsWarnings(diag) {
  if (!diag || typeof diag !== 'object') return [];
  const rawWarnings = Array.isArray(diag.warnings) ? diag.warnings : (Array.isArray(diag.Warnings) ? diag.Warnings : []);
  const forwarded = [];
  const captureFn = (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function')
    ? window.RotaryErrors.capture.bind(window.RotaryErrors)
    : null;
  for (const w of rawWarnings) {
    if (typeof w !== 'string') continue;
    const msg = w.trim();
    if (!msg) continue;
    forwarded.push(msg);
    if (captureFn) {
      captureFn(new Error(msg), { action: 'kinematicsDiagnostics', kind: 'kinematics_warning' });
    }
  }
  return forwarded;
}

function parseGCodeLineParts(rawLine) {
  const s = String(rawLine || '');
  let code = '';
  const comments = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === ';') {
      comments.push(s.slice(i + 1));
      break;
    }
    if (ch === '(' || ch === '[') {
      const closeCh = ch === '(' ? ')' : ']';
      let depth = 1;
      let j = i + 1;
      while (j < s.length && depth > 0) {
        if (s[j] === ch) depth++;
        else if (s[j] === closeCh) depth--;
        j++;
      }
      comments.push(depth === 0 ? s.slice(i + 1, j - 1) : s.slice(i + 1));
      code += ' ';
      i = j;
      continue;
    }
    code += ch;
    i++;
  }
  return { code: code.trim(), comments };
}

function cleanM0CommentText(raw) {
  let text = String(raw || '').trim();
  if (!text) return '';
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/^(?:MSG|MESSAGE)(?:\s*[:,;-]\s*|\s+|$)/i, '')
      .replace(/^PAUSE\s*[:,-]\s*/i, '')
      .trim();
  }
  return text;
}

/**
 * Extracts M0 / M00 program pause commands and their operator messages from G-code.
 * Maps each M0 lineNum (1-based) to segIdx: first segment with seg.lineNum > m0LineNum
 * (or segments.length if M0 follows the last motion segment).
 */
export function extractM0Pauses(gcodeText, segments) {
  if (!gcodeText) return [];
  const lines = String(gcodeText).split(/\r?\n/);
  const segs = Array.isArray(segments) ? segments : [];
  const pauses = [];
  let prevCommentMsg = '';

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const { code, comments } = parseGCodeLineParts(rawLine);
    const codeBody = code.replace(/^N\d+\s*/i, '').trim();
    const inlineMsg = comments.map(cleanM0CommentText).filter(Boolean).join(' ').trim();
    const isMsgOnlyLine = /^(?:MSG|MESSAGE)(?:\s*[:,;-]\s*|\s+)/i.test(codeBody);
    const hasM0 = !isMsgOnlyLine && /(?:^|\s)M0{1,2}(?=\s|$)/i.test(codeBody);

    if (hasM0) {
      const lineNum = i + 1;
      let segIdx = segs.findIndex((s) => Number(s && s.lineNum) > lineNum);
      if (segIdx === -1) segIdx = segs.length;
      const message = inlineMsg || prevCommentMsg || 'Operator pause (M0)';
      pauses.push({ lineNum, segIdx, message, rawLine });
      prevCommentMsg = '';
    } else if (codeBody === '' && inlineMsg) {
      prevCommentMsg = inlineMsg;
    } else if (isMsgOnlyLine) {
      prevCommentMsg = cleanM0CommentText(codeBody) || inlineMsg;
    } else {
      prevCommentMsg = '';
    }
  }
  return pauses;
}

/** Returns the first pending M0 pause matching segIdx whose lineNum is not yet cleared, or null. */
export function findPendingM0Pause(m0Pauses, segIdx, clearedLinesSet) {
  if (!Array.isArray(m0Pauses) || m0Pauses.length === 0) return null;
  for (const p of m0Pauses) {
    if (!p || p.segIdx !== segIdx) continue;
    if (clearedLinesSet && typeof clearedLinesSet.has === 'function' && clearedLinesSet.has(p.lineNum)) continue;
    return p;
  }
  return null;
}

/** Updates #sim-m0-pause-overlay visibility, title, and line badge from simulator telemetry. */
export function syncM0PauseOverlay(doc, telemetry) {
  if (!doc || typeof doc.getElementById !== 'function') return;
  const overlay = doc.getElementById('sim-m0-pause-overlay');
  if (!overlay) return;
  const pause = telemetry && telemetry.activeM0Pause ? telemetry.activeM0Pause : null;
  if (pause) {
    const titleEl = doc.getElementById('sim-m0-pause-title');
    const lineEl = doc.getElementById('sim-m0-pause-line');
    if (titleEl) titleEl.textContent = 'Pause - ' + String(pause.message || 'Operator pause (M0)');
    if (lineEl) lineEl.textContent = 'Line ' + String(pause.lineNum || 0);
    if (overlay.style) overlay.style.display = 'flex';
  } else {
    if (overlay.style) overlay.style.display = 'none';
    if (telemetry && telemetry.playbackState === 'paused') {
      const badge = doc.getElementById('sim-status-badge');
      const playBtn = doc.getElementById('sim-play-btn');
      if (badge && badge.innerText === 'M0 Pause') { badge.innerText = 'Ready'; badge.className = 'badge badge-blue'; }
      if (playBtn && playBtn.innerText === '▶ Continue') { playBtn.innerText = '▶ Play'; playBtn.className = 'btn btn-blue btn-sm btn-play'; }
    }
  }
}
