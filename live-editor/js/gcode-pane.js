/**
 * Virtualized G-Code Preview Pane (RFC v3 Section 8.1).
 *
 * Renders 20,000+ G-code lines smoothly at 60fps via fixed-height row virtualization,
 * syntax-colors CNC plasma tokens, manages the 5 flagship controller pills +
 * full 19-dialect plasma picker, surfaces live `on_validate` diagnostics with 1-click quick-fix
 * pills, and links clicked G-code lines back to the 3D torch scrubber and `.rcam` span.
 */

import { ALL_DIALECTS, DIALECT_BY_ID, FLAGSHIP_DIALECT_IDS } from './examples.js';

const ROW_HEIGHT_PX = 21;
const OVERSCAN_ROWS = 14;

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const GCODE_TOKEN_RE =
  /\b(?:(G0?0)(?=\s|$)|(G0?[123])(?=\s|$)|(G\d+(?:\.\d+)?)\b|(M0?[35]|M6[23]|M66[67]|M20[5-9]|M21[0-2]|M30|M0?2)\b|([XYZABCIJKF])([-+]?\d+(?:\.\d+)?))/gi;

function highlightCodeSegment(segment) {
  if (!segment) return '';
  return escapeHtml(segment).replace(
    GCODE_TOKEN_RE,
    (match, rapid, cut, otherG, mCode, axis, num) => {
      if (rapid) return `<span class="gc-rapid">${rapid}</span>`;
      if (cut) return `<span class="gc-cut">${cut}</span>`;
      if (otherG) return `<span class="gc-g">${otherG}</span>`;
      if (mCode) return `<span class="gc-m">${mCode}</span>`;
      if (axis) return `<span class="gc-axis">${axis}</span><span class="gc-num">${num}</span>`;
      return match;
    }
  );
}

export function highlightGcodeLine(rawLine) {
  const trimmed = rawLine.trim();
  if (!trimmed) return '&nbsp;';

  // Tokenize comments (`(...)`, `[...]`, `;...`) cleanly so code regexes never run inside comments
  let html = '';
  let i = 0;
  let codeStart = 0;
  const n = rawLine.length;

  while (i < n) {
    const ch = rawLine[i];
    if (ch === ';') {
      html += highlightCodeSegment(rawLine.slice(codeStart, i));
      html += `<span class="gc-cm">${escapeHtml(rawLine.slice(i))}</span>`;
      codeStart = n;
      break;
    }
    if (ch === '(' || ch === '[') {
      const closeCh = ch === '(' ? ')' : ']';
      const closeIdx = rawLine.indexOf(closeCh, i + 1);
      if (closeIdx >= 0) {
        html += highlightCodeSegment(rawLine.slice(codeStart, i));
        html += `<span class="gc-cm">${escapeHtml(rawLine.slice(i, closeIdx + 1))}</span>`;
        i = closeIdx + 1;
        codeStart = i;
        continue;
      }
    }
    i += 1;
  }

  if (codeStart < n) {
    html += highlightCodeSegment(rawLine.slice(codeStart));
  }
  return html;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0.0 s';
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export class GcodePane {
  constructor(rootEl, callbacks = {}) {
    this.root = rootEl;
    this.onSelectDialect = callbacks.onSelectDialect || (() => {});
    this.onSelectLine = callbacks.onSelectLine || (() => {});
    this.onApplyQuickFix = callbacks.onApplyQuickFix || (() => {});
    this.onError = callbacks.onError || ((msg) => console.error('[gcode-pane]', msg));

    this.pillsEl = rootEl.querySelector('[data-dialect-pills]');
    this.selectEl = rootEl.querySelector('[data-dialect-select]');
    this.validateBannerEl = rootEl.querySelector('[data-validate-banner]');
    this.statsTimeEl = rootEl.querySelector('[data-stat-time]');
    this.statsPiercesEl = rootEl.querySelector('[data-stat-pierces]');
    this.statsCutsEl = rootEl.querySelector('[data-stat-cuts]');
    this.statsIrEl = rootEl.querySelector('[data-stat-ir]');
    this.copyBtn = rootEl.querySelector('[data-gcode-copy]');
    this.downloadBtn = rootEl.querySelector('[data-gcode-download]');
    this.scrollerEl = rootEl.querySelector('[data-gcode-scroller]');
    this.spacerEl = rootEl.querySelector('[data-gcode-spacer]');
    this.rowsEl = rootEl.querySelector('[data-gcode-rows]');
    this.emptyEl = rootEl.querySelector('[data-gcode-empty]');

    this.lines = [];
    this.rawGcode = '';
    this.currentDialectId = 'simcnc';
    this.fileExtension = '.nc';
    this.activeMember = 'part';
    this.activeLine = 0; // 1-based cursor/scrubber line
    this.highlightRange = null; // [startLine, endLine] 1-based
    this._rafPending = false;
    this._lastRangeKey = '';

    this._buildDialectControls();
    this._wireEvents();
  }

  _buildDialectControls() {
    if (this.pillsEl) {
      this.pillsEl.innerHTML = '';
      for (const id of FLAGSHIP_DIALECT_IDS) {
        const d = DIALECT_BY_ID[id];
        if (!d) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dialect-pill';
        btn.dataset.dialectId = d.id;
        btn.textContent = d.label;
        btn.title = `${d.fullName} (${d.ext})`;
        btn.addEventListener('click', () => {
          this.onSelectDialect(d.id);
        });
        this.pillsEl.appendChild(btn);
      }
    }

    if (this.selectEl) {
      this.selectEl.innerHTML = '';
      const plasmaGroup = document.createElement('optgroup');
      plasmaGroup.label = `Plasma Controllers (${ALL_DIALECTS.length})`;

      for (const d of ALL_DIALECTS) {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = `${d.fullName} (${d.ext})`;
        plasmaGroup.appendChild(opt);
      }
      this.selectEl.appendChild(plasmaGroup);
      this.selectEl.addEventListener('change', () => {
        if (this.selectEl.value) {
          this.onSelectDialect(this.selectEl.value);
        }
      });
    }
  }

  _wireEvents() {
    if (this.scrollerEl) {
      this.scrollerEl.addEventListener(
        'scroll',
        () => {
          if (!this._rafPending) {
            this._rafPending = true;
            requestAnimationFrame(() => {
              this._rafPending = false;
              this._renderVisibleRows();
            });
          }
        },
        { passive: true }
      );
    }

    if (this.rowsEl) {
      this.rowsEl.addEventListener('click', (event) => {
        const row = event.target.closest('[data-line-no]');
        if (!row) return;
        const lineNo = Number(row.dataset.lineNo);
        if (Number.isInteger(lineNo) && lineNo > 0) {
          this.setActiveLine(lineNo, false);
          this.onSelectLine(lineNo);
        }
      });
    }

    if (this.copyBtn) {
      this.copyBtn.addEventListener('click', async () => {
        if (!this.rawGcode) return;
        try {
          await navigator.clipboard.writeText(this.rawGcode);
          const prev = this.copyBtn.textContent;
          this.copyBtn.textContent = 'Copied';
          setTimeout(() => {
            this.copyBtn.textContent = prev;
          }, 1400);
        } catch (err) {
          this.onError(`Clipboard copy failed: ${err.message}`);
        }
      });
    }

    if (this.downloadBtn) {
      this.downloadBtn.addEventListener('click', () => {
        if (!this.rawGcode) return;
        try {
          const ext = this.fileExtension.startsWith('.') ? this.fileExtension : `.${this.fileExtension}`;
          const filename = `${this.activeMember || 'rotarycam'}-${this.currentDialectId}${ext}`;
          const blob = new Blob([this.rawGcode], { type: 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
          this.onError(`Download failed: ${err.message}`);
        }
      });
    }
  }

  setDialect(dialectId) {
    this.currentDialectId = dialectId;
    const meta = DIALECT_BY_ID[dialectId];
    if (meta) {
      this.fileExtension = meta.ext;
      if (this.downloadBtn) {
        this.downloadBtn.textContent = `Download ${meta.ext}`;
      }
    }
    if (this.pillsEl) {
      for (const btn of this.pillsEl.querySelectorAll('.dialect-pill')) {
        const active = btn.dataset.dialectId === dialectId;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
    if (this.selectEl && this.selectEl.value !== dialectId) {
      this.selectEl.value = dialectId;
    }
  }

  update({ gcode, summary, diagnostics }) {
    if (summary) {
      this.activeMember = summary.activeMember || this.activeMember;
      if (summary.dialectId) {
        this.setDialect(summary.dialectId);
      }
      if (summary.fileExtension) {
        this.fileExtension = summary.fileExtension;
        if (this.downloadBtn) {
          const ext = summary.fileExtension.startsWith('.')
            ? summary.fileExtension
            : `.${summary.fileExtension}`;
          this.downloadBtn.textContent = `Download ${ext}`;
        }
      }
      if (this.statsTimeEl) {
        this.statsTimeEl.textContent = formatDuration(summary.estCycleSec);
      }
      if (this.statsPiercesEl) {
        this.statsPiercesEl.textContent = String(summary.pierceCount ?? 0);
      }
      if (this.statsCutsEl) {
        this.statsCutsEl.textContent = String(summary.cutCount ?? 0);
      }
      if (this.statsIrEl) {
        const st = summary.irStatus || 'PASS';
        this.statsIrEl.textContent = `IR ${st}`;
        this.statsIrEl.dataset.irStatus = st.toLowerCase();
      }
    }

    this._renderValidateBanner(diagnostics || []);

    if (typeof gcode === 'string') {
      this.rawGcode = gcode;
      this.lines = gcode.length > 0 ? gcode.split('\n') : [];
      this._lastRangeKey = '';
      if (this.spacerEl) {
        this.spacerEl.style.height = `${this.lines.length * ROW_HEIGHT_PX}px`;
      }
      if (this.emptyEl) {
        this.emptyEl.hidden = this.lines.length > 0;
      }
      if (this.copyBtn) this.copyBtn.disabled = this.lines.length === 0;
      if (this.downloadBtn) this.downloadBtn.disabled = this.lines.length === 0;
      this._renderVisibleRows(true);
    }
  }

  _renderValidateBanner(diagnostics) {
    if (!this.validateBannerEl) return;
    const postDiags = diagnostics.filter(
      (d) => d.stage === 'post' || (typeof d.code === 'string' && d.code.startsWith('V'))
    );
    if (postDiags.length === 0) {
      this.validateBannerEl.hidden = true;
      this.validateBannerEl.innerHTML = '';
      return;
    }

    this.validateBannerEl.hidden = false;
    this.validateBannerEl.innerHTML = '';
    const hasError = postDiags.some((d) => d.severity === 'error');
    this.validateBannerEl.dataset.severity = hasError ? 'error' : 'warning';

    for (const d of postDiags.slice(0, 4)) {
      const row = document.createElement('div');
      row.className = 'validate-item';

      const textWrap = document.createElement('div');
      textWrap.className = 'validate-msg';
      const codeEl = document.createElement('span');
      codeEl.className = 'validate-code';
      codeEl.textContent = d.code || 'POST';
      textWrap.appendChild(codeEl);
      textWrap.appendChild(document.createTextNode(` ${d.message}`));
      row.appendChild(textWrap);

      if (d.quickFix) {
        const fixBtn = document.createElement('button');
        fixBtn.type = 'button';
        fixBtn.className = 'validate-fix-btn';
        fixBtn.textContent = d.quickFix.label || 'Apply Fix';
        fixBtn.addEventListener('click', () => {
          this.onApplyQuickFix(d.quickFix);
        });
        row.appendChild(fixBtn);
      }

      this.validateBannerEl.appendChild(row);
    }
  }

  setActiveLine(lineNo, scrollIntoView = true) {
    const next = Math.max(0, Math.min(this.lines.length, Math.trunc(lineNo || 0)));
    if (next === this.activeLine && !scrollIntoView) return;
    this.activeLine = next;

    if (scrollIntoView && next > 0 && this.scrollerEl) {
      const targetTop = (next - 1) * ROW_HEIGHT_PX;
      const viewTop = this.scrollerEl.scrollTop;
      const viewHeight = this.scrollerEl.clientHeight || 400;
      if (targetTop < viewTop + ROW_HEIGHT_PX * 2 || targetTop > viewTop + viewHeight - ROW_HEIGHT_PX * 3) {
        this.scrollerEl.scrollTop = Math.max(0, targetTop - Math.floor(viewHeight * 0.35));
      }
    }
    this._renderVisibleRows(true);
  }

  setHighlightRange(range, scrollIntoView = false) {
    this.highlightRange = Array.isArray(range) && range.length === 2 ? range : null;
    if (scrollIntoView && this.highlightRange && this.highlightRange[0] > 0) {
      this.setActiveLine(this.highlightRange[0], true);
      return;
    }
    this._renderVisibleRows(true);
  }

  _renderVisibleRows(force = false) {
    if (!this.scrollerEl || !this.rowsEl) return;
    const total = this.lines.length;
    if (total === 0) {
      this.rowsEl.innerHTML = '';
      return;
    }

    const scrollTop = this.scrollerEl.scrollTop;
    const viewHeight = this.scrollerEl.clientHeight || 480;
    const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT_PX) - OVERSCAN_ROWS);
    const endIdx = Math.min(total, Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT_PX) + OVERSCAN_ROWS);

    const rangeKey = `${startIdx}:${endIdx}:${this.activeLine}:${this.highlightRange ? this.highlightRange.join('-') : ''}`;
    if (!force && rangeKey === this._lastRangeKey) return;
    this._lastRangeKey = rangeKey;

    this.rowsEl.style.transform = `translateY(${startIdx * ROW_HEIGHT_PX}px)`;

    const hlStart = this.highlightRange ? this.highlightRange[0] : -1;
    const hlEnd = this.highlightRange ? this.highlightRange[1] : -1;
    const parts = [];

    for (let i = startIdx; i < endIdx; i += 1) {
      const lineNo = i + 1;
      let cls = 'gcode-row';
      if (lineNo === this.activeLine) cls += ' is-active';
      else if (lineNo >= hlStart && lineNo <= hlEnd) cls += ' is-feature-hl';

      parts.push(
        `<div class="${cls}" data-line-no="${lineNo}"><span class="gc-ln">${lineNo}</span><span class="gc-code">${highlightGcodeLine(this.lines[i])}</span></div>`
      );
    }

    this.rowsEl.innerHTML = parts.join('');
  }
}
