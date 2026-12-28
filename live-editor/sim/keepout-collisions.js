/**
 * keepout-collisions.js -- Zero-Three.js Canonical Keep-Out Collision Normalization & Banner HTML
 *
 * Classic IIFE exposing `globalThis.RotaryKeepOut` (and `window.RotaryKeepOut` / `module.exports`).
 * Shared by both classic `<script>` `session-sim.js` and lazy ESM `simulator.js` so SSR banners
 * and 3D simulator overlays share one canonical normalization, zone detection, and HTML renderer.
 */
(function(root) {
  'use strict';

  var MM_PER_INCH = 25.4;

  function captureKeepOutError(err, action) {
    if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
      window.RotaryErrors.capture(err, { action: action, kind: 'caught_error' });
    } else if (root && root.RotaryErrors && typeof root.RotaryErrors.capture === 'function') {
      root.RotaryErrors.capture(err, { action: action, kind: 'caught_error' });
    } else if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[RotaryKeepOut]', action, err);
    }
  }

  function escKeepOutHtml(v) {
    return String(v !== undefined && v !== null ? v : '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseKeepOutArray(input) {
    if (Array.isArray(input)) return input;
    if (typeof input === 'string' && input.trim()) {
      try {
        var parsed = JSON.parse(input);
        return Array.isArray(parsed) ? parsed : [];
      } catch (err) {
        if (typeof window !== 'undefined' && window.RotaryErrors && typeof window.RotaryErrors.capture === 'function') {
          window.RotaryErrors.capture(err, { action: 'keepout.parseKeepOutArray', kind: 'caught_error' });
        } else {
          captureKeepOutError(err, 'keepout.parseKeepOutArray');
        }
      }
    }
    return [];
  }

  function normalizeKeepOutKind(rawKind, msg) {
    var k = String(rawKind || '').toLowerCase().trim();
    if (k === 'steady_rest' || k === 'steadyrest' || k === 'roller' || k === 'support') return 'steady_rest';
    if (k === 'chuck_jaw' || k === 'chuckjaw' || k === 'chuck') return 'chuck_jaw';
    return /steady[\s_-]?rest|roller|support/i.test(String(msg || '')) ? 'steady_rest' : 'chuck_jaw';
  }

  function defaultKeepOutSuggestions(kind, overlapStart, overlapEnd, zoneEnd) {
    var delta = Math.max(0, Number((overlapEnd - overlapStart).toFixed(1)));
    if (kind === 'steady_rest') {
      return [{
        action: 'shift_steady_rest',
        label: 'Shift steady rest outside X=' + overlapStart.toFixed(0) + '\u2013' + overlapEnd.toFixed(0) + ' mm',
        detail: 'Reposition the roller support clear of X=' + overlapStart.toFixed(1) + '..' + overlapEnd.toFixed(1) + ' mm or acknowledge the M0 operator pause.',
        deltaMm: delta
      }];
    }
    var addMm = delta > 0 ? delta : Math.max(0, zoneEnd - overlapStart);
    return [
      {
        action: 'increase_stock_length',
        label: addMm > 0 ? ('Load +' + addMm.toFixed(1) + ' mm longer stock') : 'Load longer stock past chuck dead zone',
        detail: 'Add at least ' + addMm.toFixed(1) + ' mm of grip allowance so all cuts clear the chuck jaws.',
        deltaMm: addMm
      },
      {
        action: 'flip_part',
        label: 'Flip part 180\u00b0',
        detail: 'Flip the part end-for-end so the uncut end sits inside the chuck jaws.',
        deltaMm: 0
      },
      {
        action: 'adjust_part_gap',
        label: 'Adjust part gap',
        detail: 'Shift pack spacing or leading trim allowance away from the chuck dead zone.',
        deltaMm: 0
      }
    ];
  }

  function normalizeKeepOutCollisions(rawCollisions, legacyWarnings) {
    var structured = parseKeepOutArray(rawCollisions);
    var out = [];
    if (structured.length > 0) {
      structured.forEach(function(item, idx) {
        if (!item || typeof item !== 'object') return;
        var msg = String(item.message !== undefined ? item.message : (item.Message !== undefined ? item.Message : ''));
        var kind = normalizeKeepOutKind(item.kind !== undefined ? item.kind : item.Kind, msg);
        var z0 = Number(item.zone_start_x_mm !== undefined ? item.zone_start_x_mm : (item.zoneStartXMm !== undefined ? item.zoneStartXMm : (item.ZoneStartXMm !== undefined ? item.ZoneStartXMm : 0)));
        var z1 = Number(item.zone_end_x_mm !== undefined ? item.zone_end_x_mm : (item.zoneEndXMm !== undefined ? item.zoneEndXMm : (item.ZoneEndXMm !== undefined ? item.ZoneEndXMm : 0)));
        var zoneStartXMm = Number.isFinite(z0) && Number.isFinite(z1) ? Math.min(z0, z1) : 0;
        var zoneEndXMm = Number.isFinite(z0) && Number.isFinite(z1) ? Math.max(z0, z1) : 0;
        var o0Raw = item.overlap_start_x_mm !== undefined ? item.overlap_start_x_mm : (item.overlapStartXMm !== undefined ? item.overlapStartXMm : item.OverlapStartXMm);
        var o1Raw = item.overlap_end_x_mm !== undefined ? item.overlap_end_x_mm : (item.overlapEndXMm !== undefined ? item.overlapEndXMm : item.OverlapEndXMm);
        var o0 = o0Raw !== undefined && o0Raw !== null ? Number(o0Raw) : zoneStartXMm;
        var o1 = o1Raw !== undefined && o1Raw !== null ? Number(o1Raw) : zoneEndXMm;
        var overlapStartXMm = Number.isFinite(o0) && Number.isFinite(o1) ? Math.min(o0, o1) : zoneStartXMm;
        var overlapEndXMm = Number.isFinite(o0) && Number.isFinite(o1) ? Math.max(o0, o1) : zoneEndXMm;
        var blocked = item.blocked !== undefined ? Boolean(item.blocked) : (item.Blocked !== undefined ? Boolean(item.Blocked) : kind === 'chuck_jaw');
        var m0PauseInjected = item.m0_pause_injected !== undefined
          ? Boolean(item.m0_pause_injected)
          : (item.m0PauseInjected !== undefined ? Boolean(item.m0PauseInjected) : (item.M0PauseInjected !== undefined ? Boolean(item.M0PauseInjected) : kind === 'steady_rest'));
        var sevRaw = item.severity !== undefined ? item.severity : (item.Severity !== undefined ? item.Severity : (blocked ? 'error' : 'warning'));
        var severity = String(sevRaw).toLowerCase() === 'error' ? 'error' : 'warning';
        var zoneLabel = String(item.zone_label !== undefined ? item.zone_label : (item.zoneLabel !== undefined ? item.zoneLabel : (item.ZoneLabel !== undefined ? item.ZoneLabel : (kind === 'chuck_jaw' ? 'Chuck Jaw Dead Zone' : 'Steady Rest Keep-Out'))));
        var featureLabel = String(item.feature_label !== undefined ? item.feature_label : (item.featureLabel !== undefined ? item.featureLabel : (item.FeatureLabel !== undefined ? item.FeatureLabel : '')));
        var rawSugsCand = item.suggestions !== undefined ? item.suggestions : item.Suggestions;
        var rawSugs = Array.isArray(rawSugsCand) ? rawSugsCand : [];
        var suggestions = rawSugs.length > 0 ? rawSugs.map(function(s) {
          return {
            action: String(s.action !== undefined ? s.action : (s.Action !== undefined ? s.Action : 'resolve')),
            label: String(s.label !== undefined ? s.label : (s.Label !== undefined ? s.Label : '')),
            detail: String(s.detail !== undefined ? s.detail : (s.Detail !== undefined ? s.Detail : '')),
            deltaMm: Number(s.delta_mm !== undefined ? s.delta_mm : (s.deltaMm !== undefined ? s.deltaMm : (s.DeltaMm !== undefined ? s.DeltaMm : 0))) || 0
          };
        }).filter(function(s) { return Boolean(s.label); }) : defaultKeepOutSuggestions(kind, overlapStartXMm, overlapEndXMm, zoneEndXMm);
        var id = String(item.id !== undefined ? item.id : (item.ID !== undefined ? item.ID : (kind + '_' + Math.round(zoneStartXMm) + '_' + Math.round(overlapStartXMm) + '_' + Math.round(overlapEndXMm) + '_' + idx)));
        out.push({
          id: id,
          kind: kind,
          severity: severity,
          zoneLabel: zoneLabel,
          zoneStartXMm: zoneStartXMm,
          zoneEndXMm: zoneEndXMm,
          overlapStartXMm: overlapStartXMm,
          overlapEndXMm: overlapEndXMm,
          featureLabel: featureLabel,
          blocked: blocked,
          m0PauseInjected: m0PauseInjected,
          message: msg || (zoneLabel + ' collision across X=' + overlapStartXMm.toFixed(1) + '..' + overlapEndXMm.toFixed(1) + ' mm.'),
          suggestions: suggestions
        });
      });
      return out;
    }

    var warnings = parseKeepOutArray(legacyWarnings);
    warnings.forEach(function(rawMsg, idx) {
      var msg = String(rawMsg || '').trim();
      if (!msg) return;
      var kind = normalizeKeepOutKind('', msg);
      var zoneMatch = msg.match(/\[\s*(-?[\d.]+)\s*(?:\.\.|[-\u2013\u2014])\s*(-?[\d.]+)\s*(?:mm)?\s*\]/i);
      var xMatch = msg.match(/X\s*=\s*(-?[\d.]+)\s*(?:\.\.|[-\u2013\u2014])\s*(-?[\d.]+)/i);
      var featMatch = msg.match(/Cut\s+['"]([^'"]+)['"]/i) || msg.match(/Feature\s+['"]([^'"]+)['"]/i);
      var zoneNameMatch = msg.match(/Steady[\s_-]?Rest\s+['"]([^'"]+)['"]/i);
      var z0 = zoneMatch ? Number(zoneMatch[1]) : 0;
      var z1 = zoneMatch ? Number(zoneMatch[2]) : (xMatch ? Number(xMatch[2]) : 0);
      var o0 = xMatch ? Number(xMatch[1]) : z0;
      var o1 = xMatch ? Number(xMatch[2]) : z1;
      if (!Number.isFinite(z0)) z0 = 0;
      if (!Number.isFinite(z1)) z1 = 0;
      if (!Number.isFinite(o0)) o0 = z0;
      if (!Number.isFinite(o1)) o1 = z1;
      var zoneStartXMm = Math.min(z0, z1);
      var zoneEndXMm = Math.max(z0, z1);
      var overlapStartXMm = Math.min(o0, o1);
      var overlapEndXMm = Math.max(o0, o1);
      var blocked = kind === 'chuck_jaw';
      out.push({
        id: 'legacy_' + kind + '_' + idx,
        kind: kind,
        severity: blocked ? 'error' : 'warning',
        zoneLabel: zoneNameMatch ? zoneNameMatch[1] : (kind === 'chuck_jaw' ? 'Chuck Jaw Dead Zone' : 'Steady Rest Keep-Out'),
        zoneStartXMm: zoneStartXMm,
        zoneEndXMm: zoneEndXMm,
        overlapStartXMm: overlapStartXMm,
        overlapEndXMm: overlapEndXMm,
        featureLabel: featMatch ? featMatch[1] : '',
        blocked: blocked,
        m0PauseInjected: kind === 'steady_rest',
        message: msg,
        suggestions: defaultKeepOutSuggestions(kind, overlapStartXMm, overlapEndXMm, zoneEndXMm)
      });
    });
    return out;
  }

  function detectCollidingKeepOutZones(collisionsInput, chuckDeadZoneMm, rollerKeepOutZonesMm) {
    var collisions = normalizeKeepOutCollisions(collisionsInput, []);
    var chuckCollisions = collisions.filter(function(c) { return c.kind === 'chuck_jaw'; });
    var steadyCollisions = collisions.filter(function(c) { return c.kind === 'steady_rest'; });
    var rawRollers = parseKeepOutArray(rollerKeepOutZonesMm);
    var rollerZones = rawRollers.map(function(z, idx) {
      var s = Number(z.start_x_mm !== undefined ? z.start_x_mm : (z.startXMm !== undefined ? z.startXMm : (z.start_mm !== undefined ? z.start_mm : (z.startMm !== undefined ? z.startMm : (z.StartXMm !== undefined ? z.StartXMm : (z.StartMm !== undefined ? z.StartMm : 0))))));
      var e = Number(z.end_x_mm !== undefined ? z.end_x_mm : (z.endXMm !== undefined ? z.endXMm : (z.end_mm !== undefined ? z.end_mm : (z.endMm !== undefined ? z.endMm : (z.EndXMm !== undefined ? z.EndXMm : (z.EndMm !== undefined ? z.EndMm : 0))))));
      var startXMm = Math.min(s, e);
      var endXMm = Math.max(s, e);
      var label = String(z.label !== undefined ? z.label : (z.Label !== undefined ? z.Label : ('Steady Rest #' + (idx + 1))));
      var matched = steadyCollisions.filter(function(c) {
        return (c.zoneLabel && c.zoneLabel === label) || (c.overlapEndXMm >= startXMm && c.overlapStartXMm <= endXMm);
      });
      return { label: label, startXMm: startXMm, endXMm: endXMm, colliding: matched.length > 0, collisions: matched };
    }).filter(function(z) { return z.endXMm > z.startXMm; });

    for (var i = 0; i < steadyCollisions.length; i++) {
      var sc = steadyCollisions[i];
      var alreadyMapped = rollerZones.some(function(rz) { return rz.collisions.indexOf(sc) !== -1; });
      if (!alreadyMapped && (sc.zoneEndXMm > sc.zoneStartXMm || sc.overlapEndXMm > sc.overlapStartXMm)) {
        rollerZones.push({
          label: sc.zoneLabel || 'Steady Rest Keep-Out',
          startXMm: sc.zoneEndXMm > sc.zoneStartXMm ? sc.zoneStartXMm : sc.overlapStartXMm,
          endXMm: sc.zoneEndXMm > sc.zoneStartXMm ? sc.zoneEndXMm : sc.overlapEndXMm,
          colliding: true,
          collisions: [sc]
        });
      }
    }

    var maxChuck = Number(chuckDeadZoneMm) || 0;
    for (var j = 0; j < chuckCollisions.length; j++) {
      var zEnd = chuckCollisions[j].zoneEndXMm || 0;
      if (zEnd > maxChuck) maxChuck = zEnd;
    }

    return {
      chuckColliding: chuckCollisions.length > 0,
      chuckDeadZoneMm: maxChuck,
      chuckCollisions: chuckCollisions,
      rollerZones: rollerZones,
      overlapSpans: collisions.map(function(c) {
        return {
          id: c.id,
          kind: c.kind,
          severity: c.severity,
          zoneLabel: c.zoneLabel,
          featureLabel: c.featureLabel,
          overlapStartXMm: c.overlapStartXMm,
          overlapEndXMm: c.overlapEndXMm,
          zoneStartXMm: c.zoneStartXMm,
          zoneEndXMm: c.zoneEndXMm,
          blocked: c.blocked,
          m0PauseInjected: c.m0PauseInjected
        };
      })
    };
  }

  function renderKeepOutCollisionBannerHtml(collisionsInput, options) {
    var opts = options || {};
    var collisions = normalizeKeepOutCollisions(collisionsInput, opts.legacyWarnings || []);
    if (!collisions.length) return '';
    var isImp = /^(in|imperial)$/i.test(String(opts.units || ''));
    var fmtSpan = function(a, b) {
      return isImp
        ? ('X=' + (a / MM_PER_INCH).toFixed(2) + '\u2013' + (b / MM_PER_INCH).toFixed(2) + ' in')
        : ('X=' + Number(a).toFixed(1) + '\u2013' + Number(b).toFixed(1) + ' mm');
    };
    var ctx = escKeepOutHtml(opts.context || 'sim');
    var overrides = opts.overrides || {};

    var cardsHtml = collisions.map(function(c) {
      var isChuck = c.kind === 'chuck_jaw';
      var badgeClass = isChuck ? 'keepout-badge-blocked' : 'keepout-badge-pause';
      var badgeText = isChuck
        ? (c.blocked ? '\ud83d\udeab CHUCK JAW COLLISION \u2014 EXPORT BLOCKED' : '\u26a0\ufe0f CHUCK JAW COLLISION')
        : (c.m0PauseInjected ? '\u26a0\ufe0f STEADY-REST INTERSECTION \u2014 M0 PAUSE INJECTED' : '\u26a0\ufe0f STEADY-REST INTERSECTION');
      var idAttr = escKeepOutHtml(c.id);
      var chipsHtml = (c.suggestions || []).map(function(s) {
        return '<button type="button" class="keepout-suggestion-chip" data-suggestion-action="' + escKeepOutHtml(s.action) +
          '" data-delta-mm="' + Number(s.deltaMm || 0) + '" data-collision-id="' + idAttr +
          '" title="' + escKeepOutHtml(s.detail || s.label) +
          '" onclick="window.applyKeepOutSuggestion && window.applyKeepOutSuggestion(\'' + escKeepOutHtml(s.action) + '\', ' + Number(s.deltaMm || 0) + ', \'' + idAttr + '\')">' +
          '<span class="keepout-suggestion-label">' + escKeepOutHtml(s.label) + '</span>' +
          (s.detail ? ('<span class="keepout-suggestion-detail">' + escKeepOutHtml(s.detail) + '</span>') : '') +
          '</button>';
      }).join('');
      return '<div class="' + (isChuck ? 'keepout-banner-card is-blocked' : 'keepout-banner-card is-pause') +
        '" data-collision-id="' + idAttr + '" data-collision-kind="' + escKeepOutHtml(c.kind) + '">' +
        '<div class="keepout-card-header">' +
        '<span class="keepout-status-badge ' + badgeClass + '">' + badgeText + '</span>' +
        '<div class="keepout-meta-row">' +
        '<span class="keepout-zone-pill">' + escKeepOutHtml(c.zoneLabel) + '</span>' +
        (c.featureLabel ? ('<span class="keepout-feature-pill">Cut: ' + escKeepOutHtml(c.featureLabel) + '</span>') : '') +
        '<span class="keepout-x-span">' + escKeepOutHtml(fmtSpan(c.overlapStartXMm, c.overlapEndXMm)) + '</span>' +
        '</div>' +
        '<button type="button" class="btn btn-xs keepout-focus-btn" data-focus-collision-id="' + idAttr +
        '" onclick="window.focusKeepOutCollision && window.focusKeepOutCollision(\'' + idAttr + '\')">\ud83c\udfaf Focus in 3D</button>' +
        '</div>' +
        '<div class="keepout-card-message">' + escKeepOutHtml(c.message) + '</div>' +
        (chipsHtml ? ('<div class="keepout-suggestions-list">' + chipsHtml + '</div>') : '') +
        '</div>';
    }).join('');

    var overrideRow = function(key, cls, label, btnLabel) {
      var chkId = key.replace(/_/g, '-') + '-' + ctx;
      var btnId = key.replace(/_/g, '-') + '-btn-' + ctx;
      var checked = Boolean(overrides[key]);
      return '<div class="keepout-override-row ' + cls + '" data-override-key="' + key + '">' +
        '<label class="keepout-override-label" for="' + chkId + '">' +
        '<input type="checkbox" id="' + chkId + '" name="' + key + '" ' + (checked ? 'checked' : '') +
        ' onchange="window.toggleKeepOutOverrideConfirm && window.toggleKeepOutOverrideConfirm(\'' + key + '\', this.checked, \'' + btnId + '\')">' +
        '<span>' + label + '</span></label>' +
        '<button type="button" id="' + btnId + '" class="btn btn-xs keepout-override-btn" ' + (checked ? '' : 'disabled') +
        ' onclick="window.applyKeepOutOverride && window.applyKeepOutOverride(\'' + key + '\', true)">' + btnLabel + '</button>' +
        '</div>';
    };

    var overrideBlocks = [];
    var hasBlockedChuck = collisions.some(function(c) { return c.kind === 'chuck_jaw' && c.blocked; });
    if (hasBlockedChuck) {
      var splitSug = null;
      for (var k = 0; k < collisions.length && !splitSug; k++) {
        var col = collisions[k];
        if (col.kind === 'chuck_jaw' && col.blocked && Array.isArray(col.suggestions)) {
          for (var m = 0; m < col.suggestions.length; m++) {
            if (col.suggestions[m] && col.suggestions[m].action === 'split_to_extra_stick') {
              splitSug = col.suggestions[m];
              break;
            }
          }
        }
      }
      if (splitSug) {
        overrideBlocks.push(
          '<div class="keepout-override-row is-caution" data-override-key="split_to_extra_stick">' +
          '<div class="keepout-override-label"><span><strong>Recommended:</strong> Move the chuck-end part onto an extra stick so all cuts clear the chuck jaws safely.</span></div>' +
          '<button type="button" id="split-chuck-stick-btn-' + ctx + '" class="btn btn-xs btn-primary keepout-split-btn"' +
          ' onclick="window.splitChuckCollisionToExtraStick && window.splitChuckCollisionToExtraStick(' + Number(splitSug.deltaMm || 0) + ')">\u2702 Split onto +1 Stick</button>' +
          '</div>'
        );
      }
      overrideBlocks.push(overrideRow(
        'override_chuck_jaw_block',
        'is-danger',
        'I verified physical chuck jaw clearance \u2014 cut with risk (override export block)',
        'Override &amp; Compile'
      ));
    }
    if (collisions.some(function(c) { return c.kind === 'steady_rest' && c.m0PauseInjected; })) {
      overrideBlocks.push(overrideRow(
        'override_steady_rest_pause',
        'is-caution',
        'Steady rest already removed \u2014 suppress M0 operator pause',
        'Suppress M0 &amp; Compile'
      ));
    }
    return '<div class="keepout-collision-banner-inner" data-collision-count="' + collisions.length + '">' +
      cardsHtml +
      (overrideBlocks.length ? ('<div class="keepout-overrides-bar">' + overrideBlocks.join('') + '</div>') : '') +
      '</div>';
  }

  var api = {
    escKeepOutHtml: escKeepOutHtml,
    parseKeepOutArray: parseKeepOutArray,
    normalizeKeepOutKind: normalizeKeepOutKind,
    defaultKeepOutSuggestions: defaultKeepOutSuggestions,
    normalizeKeepOutCollisions: normalizeKeepOutCollisions,
    detectCollidingKeepOutZones: detectCollidingKeepOutZones,
    renderKeepOutCollisionBannerHtml: renderKeepOutCollisionBannerHtml
  };

  if (typeof window !== 'undefined') {
    window.RotaryKeepOut = api;
  }
  if (root && root !== (typeof window !== 'undefined' ? window : null)) {
    root.RotaryKeepOut = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.RotaryKeepOut = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
