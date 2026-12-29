/**
 * CodeMirror 6 RotaryScript (.rcam) Editor (RFC v3 Section 8.1).
 *
 * Features:
 *   - Custom RotaryScript syntax highlighter (`StreamLanguage`): keywords, catalog tokens
 *     (`W8x18`, `C8x11.5`, `L3x3x1/4`), shop fractions (`1-3/4"`), units, faces, comments
 *   - Real-time diagnostics squiggles with 1-click `[Apply Fix]` buttons for every `quickFix`
 *   - Contextual autocomplete (all 19 plasma dialects, AISC/EN/NPS catalogs, profile faces, keywords)
 *   - Alt/Option-drag numeric scrubber on any number token (`42in`, `1200mm`, `22.5deg`, etc.)
 *   - Bidirectional provenance highlight decoration (`setHighlightSpan`) + cursor/hover line events
 */

import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  Decoration,
  EditorState,
  StateField,
  StateEffect,
  StreamLanguage,
  HighlightStyle,
  syntaxHighlighting,
  bracketMatching,
  indentOnInput,
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  linter,
  lintGutter,
  setDiagnostics,
  autocompletion,
  completionKeymap,
  tags,
} from '../vendor/codemirror.bundle.mjs';

import { ALL_DIALECTS } from './examples.js';

const RCAM_KEYWORDS = new Set([
  'units', 'machine', 'process', 'material', 'chuck', 'nest', 'preview', 'let',
  'node', 'member', 'joint', 'stock', 'startcut', 'endcut',
  'hole', 'bolts', 'slot', 'cutout', 'notch', 'label', 'outline',
  'from', 'to', 'on', 'between', 'and', 'at', 'len', 'auto',
]);

const RCAM_PROFILES_AND_OPS = new Set([
  'tube', 'hss', 'channel', 'ibeam', 'angle', 'plate',
  'cope', 'fold', 'beam_cope', 'miter', 'tab_slot', 'straight',
  'circle', 'poly', 'rect', 'obround',
  'plasma',
  'daisy_chain', 'common_line', 'bridge', 'standard', 'off',
  'left', 'right', 'witness', 'cut', 'flush', 'dogbone', 'tbone',
  'arc_slot_wedge', 'astm_a500', 'branch_radial', 'crotch', 'true', 'false',
]);

const NEST_STRATEGY_COMPLETIONS = [
  { label: 'daisy_chain', type: 'keyword', detail: '1D stick & 2D sheet continuous daisy-chain cutting' },
  { label: 'common_line', type: 'keyword', detail: '1D stick & 2D sheet shared common-line severing' },
  { label: 'common_line daisy_chain', type: 'keyword', detail: '1D stick: share matching cuts, daisy-chain remaining gaps' },
  { label: 'bridge', type: 'keyword', detail: '2D flat-sheet Eulerian micro-bridge tabs' },
  { label: 'standard', type: 'keyword', detail: 'Separate pierces per nested part' },
  { label: 'off', type: 'keyword', detail: 'Disable auto-nesting (active member only)' },
];

const RCAM_FACES = new Set([
  'top', 'bottom', 'front', 'back', 'web', 'top_flange', 'bottom_flange', 'leg_a', 'leg_b',
]);

const CATALOG_COMPLETIONS = [
  // AISC Wide-Flange I-Beams
  { label: 'W4x13', type: 'type', detail: 'AISC I-Beam (d=4.16in)' },
  { label: 'W6x9', type: 'type', detail: 'AISC I-Beam (d=5.90in)' },
  { label: 'W6x15', type: 'type', detail: 'AISC I-Beam (d=5.99in)' },
  { label: 'W8x10', type: 'type', detail: 'AISC I-Beam (d=7.89in)' },
  { label: 'W8x18', type: 'type', detail: 'AISC I-Beam (d=8.14in)' },
  { label: 'W8x31', type: 'type', detail: 'AISC I-Beam (d=8.00in)' },
  { label: 'W10x22', type: 'type', detail: 'AISC I-Beam (d=10.2in)' },
  { label: 'W12x26', type: 'type', detail: 'AISC I-Beam (d=12.2in)' },
  // EN IPE / HEA
  { label: 'IPE100', type: 'type', detail: 'EN 10365 I-Beam (100mm)' },
  { label: 'IPE160', type: 'type', detail: 'EN 10365 I-Beam (160mm)' },
  { label: 'IPE200', type: 'type', detail: 'EN 10365 I-Beam (200mm)' },
  { label: 'HEA100', type: 'type', detail: 'EN 10365 H-Beam (96mm)' },
  { label: 'HEA160', type: 'type', detail: 'EN 10365 H-Beam (152mm)' },
  // AISC Channels & EN UPN
  { label: 'C4x5.4', type: 'type', detail: 'AISC Channel (d=4.0in)' },
  { label: 'C6x8.2', type: 'type', detail: 'AISC Channel (d=6.0in)' },
  { label: 'C8x11.5', type: 'type', detail: 'AISC Channel (d=8.0in)' },
  { label: 'C10x15.3', type: 'type', detail: 'AISC Channel (d=10.0in)' },
  { label: 'MC6x12', type: 'type', detail: 'AISC Misc Channel (d=6.0in)' },
  { label: 'UPN100', type: 'type', detail: 'EN 10365 Channel (100mm)' },
  { label: 'UPN160', type: 'type', detail: 'EN 10365 Channel (160mm)' },
  // AISC Equal & Unequal Angles
  { label: 'L2x2x1/4', type: 'type', detail: 'AISC Angle (2x2x0.25in)' },
  { label: 'L2.5x2.5x1/4', type: 'type', detail: 'AISC Angle (2.5x2.5x0.25in)' },
  { label: 'L3x3x1/4', type: 'type', detail: 'AISC Angle (3x3x0.25in)' },
  { label: 'L3x3x3/8', type: 'type', detail: 'AISC Angle (3x3x0.375in)' },
  { label: 'L4x4x1/4', type: 'type', detail: 'AISC Angle (4x4x0.25in)' },
  { label: 'L4x3x1/4', type: 'type', detail: 'AISC Unequal Angle' },
  // NPS Pipe
  { label: 'NPS1.5sch40', type: 'type', detail: 'ASME Pipe 1-1/2" Sch 40 (OD 1.90in)' },
  { label: 'NPS2sch40', type: 'type', detail: 'ASME Pipe 2" Sch 40 (OD 2.375in)' },
  { label: 'NPS3sch40', type: 'type', detail: 'ASME Pipe 3" Sch 40 (OD 3.50in)' },
  { label: 'NPS4sch40', type: 'type', detail: 'ASME Pipe 4" Sch 40 (OD 4.50in)' },
];

const rotaryScriptLanguage = StreamLanguage.define({
  name: 'rotaryscript',
  token(stream) {
    if (stream.eatSpace()) return null;

    // Comments (# ...)
    if (stream.peek() === '#') {
      stream.skipToEnd();
      return 'comment';
    }

    // Double-quoted strings
    if (stream.peek() === '"') {
      stream.next();
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\' && !stream.eol()) {
          stream.next();
        } else if (ch === '"') {
          break;
        }
      }
      return 'string';
    }

    // Structural catalog tokens: W8x18, C8x11.5, L3x3x1/4, IPE200, HEA160, UPN100, NPS2sch40, HSS2x2x0.120
    if (
      stream.match(
        /^(?:W|C|MC|L|HSS|IPE|HEA|HEB|UPN|NPS)\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?(?:\/\d+)?)*(?:sch\d+s?)?(?:mm|in)?\b/i
      )
    ) {
      return 'typeName';
    }

    // Cross-section X-tuple dimensions: 1.75x0.120in, 50.8x50.8x3.05mm, 2.5x1.0in, 2x2
    if (stream.match(/^\d+(?:\.\d+)?x\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)?(?:mm|in|deg|%)?/)) {
      return 'number';
    }

    // Shop fractions & numbers with optional units: 1-3/4", 3/8in, 13/16in, 22.5deg, 50%, 1200mm
    if (stream.match(/^[+-]?(?:\d+-\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)(?:mm|in|deg|%|")?/)) {
      return 'number';
    }

    // Axis vectors (+x, -y, +z, -z)
    if (stream.match(/^[+-][xyz]\b/i)) {
      return 'atom';
    }

    // Operators & arrows
    if (stream.match(/^(?:<->|->|@|[+,:=()[\]])/)) {
      return 'operator';
    }

    // Identifiers, attribute keys (`key=`), keywords, faces
    if (stream.match(/^[a-zA-Z_][a-zA-Z0-9_.]*/)) {
      const word = stream.current();
      if (stream.peek() === '=') {
        return 'attributeName';
      }
      if (RCAM_KEYWORDS.has(word)) {
        return 'keyword';
      }
      if (RCAM_FACES.has(word)) {
        return 'atom';
      }
      if (RCAM_PROFILES_AND_OPS.has(word)) {
        return 'typeName';
      }
      return 'variableName';
    }

    stream.next();
    return null;
  },
});

const rotaryHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--syn-kw)', fontWeight: '600' },
  { tag: tags.typeName, color: 'var(--syn-ty)', fontWeight: '600' },
  { tag: tags.atom, color: 'var(--syn-const)', fontWeight: '600' },
  { tag: tags.number, color: 'var(--syn-num)' },
  { tag: tags.string, color: 'var(--syn-str)' },
  { tag: tags.comment, color: 'var(--syn-cm)', fontStyle: 'italic' },
  { tag: tags.attributeName, color: 'var(--syn-attr)' },
  { tag: tags.operator, color: 'var(--syn-lt)' },
]);

const setProvenanceHighlightEffect = StateEffect.define();

const provenanceHighlightField = StateField.define({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    let next = decos.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setProvenanceHighlightEffect)) {
        if (!e.value) {
          next = Decoration.none;
        } else {
          const { from, to } = e.value;
          const clampedFrom = Math.max(0, Math.min(from, tr.state.doc.length));
          const clampedTo = Math.max(clampedFrom, Math.min(to, tr.state.doc.length));
          const line = tr.state.doc.lineAt(clampedFrom);
          const marks = [Decoration.line({ class: 'cm-provenance-line' }).range(line.from)];
          if (clampedTo > clampedFrom) {
            marks.push(Decoration.mark({ class: 'cm-provenance-span' }).range(clampedFrom, clampedTo));
          }
          next = Decoration.set(marks, true);
        }
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function rcamCompletions(context) {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const word = context.matchBefore(/[a-zA-Z0-9_./+-]*/);
  if (!word || (word.from === word.to && !context.explicit)) {
    return null;
  }

  // Contextual: `machine <dialect>`
  if (/^\s*machine\s+[a-z0-9_]*$/i.test(before)) {
    return {
      from: word.from,
      options: ALL_DIALECTS.map((d) => ({
        label: d.id,
        type: 'constant',
        detail: `${d.fullName} (${d.ext})`,
      })),
    };
  }

  // Contextual: `process plasma`
  if (/^\s*process\s+[a-z0-9_]*$/i.test(before)) {
    return {
      from: word.from,
      options: [
        { label: 'plasma', type: 'keyword', detail: 'CNC Plasma cutting' },
      ],
    };
  }

  // Contextual: `nest <strategy>`
  if (/^\s*nest\s+[a-z0-9_]*$/i.test(before)) {
    return {
      from: word.from,
      options: NEST_STRATEGY_COMPLETIONS,
    };
  }

  // Contextual: `nest common_line <daisy_chain | gap=...>`
  if (/^\s*nest\s+common_line\s+[a-z0-9_]*$/i.test(before)) {
    return {
      from: word.from,
      options: [
        { label: 'daisy_chain', type: 'keyword', detail: 'Combine with 1D daisy-chain cutting on remaining gaps' },
        { label: 'gap=', type: 'property', detail: 'Inter-part nesting gap (2 to 200 mm)' },
      ],
    };
  }

  // Contextual: `nest daisy_chain <common_line | gap=...>`
  if (/^\s*nest\s+daisy_chain\s+[a-z0-9_]*$/i.test(before)) {
    return {
      from: word.from,
      options: [
        { label: 'common_line', type: 'keyword', detail: 'Combine with 1D common-line severing on matching cuts' },
        { label: 'gap=', type: 'property', detail: 'Inter-part nesting gap (2 to 200 mm)' },
      ],
    };
  }

  // Contextual: `nest <strategy> gap=...` (including combined 1D forms)
  if (
    /^\s*nest\s+(?:common_line(?:\s*\+\s*|\s+)daisy_chain|daisy_chain(?:\s*\+\s*|\s+)common_line|bridge|standard|off)\s+[a-z0-9_]*$/i.test(
      before
    )
  ) {
    return {
      from: word.from,
      options: [
        { label: 'gap=', type: 'property', detail: 'Inter-part nesting gap (2 to 200 mm)' },
      ],
    };
  }

  // Contextual: `face=<face>`
  if (/face=[a-z_]*$/i.test(before)) {
    const eqIdx = word.text.lastIndexOf('=');
    const from = eqIdx >= 0 ? word.from + eqIdx + 1 : word.from;
    return {
      from,
      options: Array.from(RCAM_FACES).map((f) => ({ label: f, type: 'property', detail: 'Profile face' })),
    };
  }

  // Contextual: catalog after `stock`, `channel`, `ibeam`, `angle`
  if (/\b(?:stock|channel|ibeam|angle)\s+[A-Za-z0-9./x-]*$/i.test(before)) {
    return {
      from: word.from,
      options: CATALOG_COMPLETIONS,
    };
  }

  // General keyword + catalog completions
  const options = [
    ...Array.from(RCAM_KEYWORDS).map((k) => ({ label: k, type: 'keyword' })),
    ...Array.from(RCAM_PROFILES_AND_OPS).map((k) => ({ label: k, type: 'type' })),
    { label: 'qty=', type: 'property', detail: 'Nested piece quantity on stock/member (1 to 6)' },
    { label: 'gap=', type: 'property', detail: 'Inter-part nesting gap (2 to 200 mm)' },
    ...CATALOG_COMPLETIONS,
  ];
  return { from: word.from, options };
}

function spanToOffsets(doc, span) {
  if (!span || !span.startLine) return null;
  const maxLine = doc.lines;
  const sLine = Math.max(1, Math.min(maxLine, span.startLine));
  const eLine = Math.max(sLine, Math.min(maxLine, span.endLine || sLine));
  const startLineObj = doc.line(sLine);
  const endLineObj = doc.line(eLine);
  const sCol = Math.max(0, (span.startCol || 1) - 1);
  const eCol = span.endCol ? Math.max(0, span.endCol - 1) : endLineObj.length;
  const from = Math.min(startLineObj.to, startLineObj.from + sCol);
  const to = Math.max(from, Math.min(endLineObj.to, endLineObj.from + eCol));
  return { from, to };
}

const NUMBER_TOKEN_RE = /(-?\d+(?:\.\d+)?)(mm|in|deg|%|")?/g;

function findNumericTokenAtPos(doc, pos) {
  const line = doc.lineAt(pos);
  const offsetInLine = pos - line.from;
  NUMBER_TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = NUMBER_TOKEN_RE.exec(line.text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    // Skip numbers embedded inside identifiers like `C8x11.5`, `W8x18`, `4130_chromoly`
    const prevChar = start > 0 ? line.text[start - 1] : ' ';
    const nextChar = end < line.text.length ? line.text[end] : ' ';
    if (/[a-zA-Z_]/.test(prevChar) || /[a-zA-Z_/]/.test(nextChar)) {
      continue;
    }
    if (offsetInLine >= start && offsetInLine <= end) {
      const rawNum = match[1];
      const decimals = rawNum.includes('.') ? rawNum.split('.')[1].length : 0;
      return {
        from: line.from + start,
        to: line.from + start + rawNum.length,
        value: parseFloat(rawNum),
        decimals,
        unit: match[2] || '',
      };
    }
  }
  return null;
}

export class RotaryScriptEditor {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.onChange = callbacks.onChange || (() => {});
    this.onCursorLine = callbacks.onCursorLine || (() => {});
    this.onHoverLine = callbacks.onHoverLine || (() => {});
    this._suppressChange = false;
    this._lastCursorLine = -1;
    this._scrubState = null;

    const theme = EditorView.theme({
      '&': {
        height: '100%',
        backgroundColor: 'var(--code-bg)',
        color: 'var(--code-ink)',
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: '13px',
      },
      '.cm-scroller': {
        overflow: 'auto',
        lineHeight: '1.55',
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      },
      '.cm-content': {
        padding: '10px 0 36px 0',
        caretColor: 'var(--accent)',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--surface)',
        color: 'var(--dim)',
        borderRight: '1px solid var(--border-subtle)',
      },
      '.cm-activeLine': {
        backgroundColor: 'var(--row-hover)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'var(--surface-alt)',
        color: 'var(--ink)',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'var(--accent-soft)',
      },
      '.cm-provenance-line': {
        backgroundColor: 'var(--info-soft)',
      },
      '.cm-provenance-span': {
        outline: '1px solid var(--info-border)',
        borderRadius: '2px',
      },
    });

    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !this._suppressChange) {
        this.onChange(update.state.doc.toString());
      }
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head;
        const lineNo = update.state.doc.lineAt(head).number;
        if (lineNo !== this._lastCursorLine) {
          this._lastCursorLine = lineNo;
          this.onCursorLine(lineNo);
        }
      }
    });

    this.view = new EditorView({
      parent: containerEl,
      state: EditorState.create({
        doc: '',
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          history(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          bracketMatching(),
          rotaryScriptLanguage,
          syntaxHighlighting(rotaryHighlightStyle),
          linter(null),
          lintGutter(),
          autocompletion({ override: [rcamCompletions] }),
          keymap.of([...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
          provenanceHighlightField,
          theme,
          updateListener,
        ],
      }),
    });

    this._wireAltDragScrubber();
    this._wireHoverTracking();
  }

  _wireAltDragScrubber() {
    const dom = this.view.contentDOM;
    dom.addEventListener('pointerdown', (event) => {
      if (!event.altKey || event.button !== 0) return;
      const pos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return;
      const token = findNumericTokenAtPos(this.view.state.doc, pos);
      if (!token || !Number.isFinite(token.value)) return;

      event.preventDefault();
      const baseStep =
        token.unit === 'in'
          ? 0.0625
          : token.unit === 'deg'
          ? 1
          : token.decimals >= 2
          ? Math.pow(10, -token.decimals)
          : 1;

      this._scrubState = {
        startX: event.clientX,
        from: token.from,
        to: token.to,
        initialValue: token.value,
        decimals: Math.max(token.decimals, token.unit === 'in' ? 3 : 0),
        step: event.shiftKey ? baseStep * 10 : baseStep,
        currentLength: token.to - token.from,
      };
      document.body.classList.add('is-scrubbing-number');
    });

    window.addEventListener('pointermove', (event) => {
      if (!this._scrubState) return;
      const dx = event.clientX - this._scrubState.startX;
      const deltaSteps = Math.round(dx / 4);
      const nextVal = this._scrubState.initialValue + deltaSteps * this._scrubState.step;
      const formatted =
        this._scrubState.decimals > 0
          ? Number(nextVal.toFixed(this._scrubState.decimals)).toString()
          : String(Math.round(nextVal));

      const from = this._scrubState.from;
      const to = from + this._scrubState.currentLength;
      if (to <= this.view.state.doc.length) {
        this.view.dispatch({
          changes: { from, to, insert: formatted },
        });
        this._scrubState.currentLength = formatted.length;
      }
    });

    const endScrub = () => {
      if (!this._scrubState) return;
      this._scrubState = null;
      document.body.classList.remove('is-scrubbing-number');
    };
    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);
  }

  _wireHoverTracking() {
    let lastHovered = -1;
    this.view.contentDOM.addEventListener(
      'mousemove',
      (event) => {
        const pos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return;
        const lineNo = this.view.state.doc.lineAt(pos).number;
        if (lineNo !== lastHovered) {
          lastHovered = lineNo;
          this.onHoverLine(lineNo);
        }
      },
      { passive: true }
    );
    this.view.contentDOM.addEventListener('mouseleave', () => {
      if (lastHovered !== -1) {
        lastHovered = -1;
        this.onHoverLine(-1);
      }
    });
  }

  getValue() {
    return this.view.state.doc.toString();
  }

  setValue(text, silent = false) {
    const current = this.getValue();
    if (current === text) return;
    this._suppressChange = silent;
    try {
      this.view.dispatch({
        changes: { from: 0, to: current.length, insert: text },
      });
    } finally {
      this._suppressChange = false;
    }
  }

  setDiagnostics(diagnostics) {
    const doc = this.view.state.doc;
    const cmDiags = [];

    for (const d of diagnostics || []) {
      const offsets = spanToOffsets(doc, d.span) || { from: 0, to: Math.min(doc.length, doc.line(1).to) };
      const severity =
        d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info';

      const actions = [];
      if (d.quickFix && typeof d.quickFix.replacement === 'string') {
        const qf = d.quickFix;
        actions.push({
          name: qf.label || 'Apply Fix',
          apply: (view) => {
            const target = spanToOffsets(view.state.doc, qf.span) || offsets;
            view.dispatch({
              changes: { from: target.from, to: target.to, insert: qf.replacement },
            });
          },
        });
      }

      cmDiags.push({
        from: offsets.from,
        to: Math.max(offsets.from, offsets.to),
        severity,
        source: d.code || d.stage || 'rcam',
        message: d.code ? `[${d.code}] ${d.message}` : d.message,
        actions: actions.length > 0 ? actions : undefined,
      });
    }

    this.view.dispatch(setDiagnostics(this.view.state, cmDiags));
  }

  applyQuickFix(quickFix) {
    if (!quickFix || typeof quickFix.replacement !== 'string') return;
    const target = spanToOffsets(this.view.state.doc, quickFix.span);
    if (!target) return;
    this.view.dispatch({
      changes: { from: target.from, to: target.to, insert: quickFix.replacement },
    });
  }

  setHighlightSpan(span, scrollIntoView = false) {
    const offsets = spanToOffsets(this.view.state.doc, span);
    const effects = [setProvenanceHighlightEffect.of(offsets)];
    if (scrollIntoView && offsets) {
      effects.push(EditorView.scrollIntoView(offsets.from, { y: 'center' }));
    }
    this.view.dispatch({ effects });
  }

  /**
   * Updates or inserts a top-level directive line such as `machine <id>` or `preview <member>`.
   */
  upsertDirective(keyword, value) {
    const doc = this.view.state.doc;
    const re = new RegExp(`^(\\s*${keyword}\\s+)([^\\s#]+)(.*)$`, 'i');
    for (let i = 1; i <= doc.lines; i += 1) {
      const line = doc.line(i);
      const m = re.exec(line.text);
      if (m) {
        if (m[2] === value) return;
        const replacement = `${m[1]}${value}${m[3]}`;
        this.view.dispatch({
          changes: { from: line.from, to: line.to, insert: replacement },
        });
        return;
      }
    }
    // Insert after leading comment/units lines
    let insertLine = 1;
    for (let i = 1; i <= Math.min(doc.lines, 8); i += 1) {
      const t = doc.line(i).text.trim();
      if (t.startsWith('#') || t.startsWith('units ')) {
        insertLine = i + 1;
      } else {
        break;
      }
    }
    const lineObj = doc.line(Math.min(insertLine, doc.lines));
    const prefix = insertLine > doc.lines ? '\n' : '';
    const suffix = insertLine > doc.lines ? '' : '\n';
    const pos = insertLine > doc.lines ? doc.length : lineObj.from;
    this.view.dispatch({
      changes: { from: pos, to: pos, insert: `${prefix}${keyword} ${value}${suffix}` },
    });
  }

  destroy() {
    this.view.destroy();
  }
}
