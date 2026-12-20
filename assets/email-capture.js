/*
 * RotaryCAM email capture (POST /subscribe on the license worker).
 *
 * Renders a small form into every placeholder like:
 *   <div data-email-capture="home-mobile" data-copy-url="https://rotarycam.app/#download"></div>
 *
 * Sources: home-mobile | download-mobile | download-desktop | pricing.
 * "pricing" is a purely marketing placement, so the consent checkbox must be ticked.
 * Everyone else gets ONE transactional email with the download links; only people who
 * tick the (unchecked by default) box are added to the reminder list.
 *
 * The checkbox wording is recorded server-side as consent proof
 * (license-worker/src/subscribe.mjs CONSENT_WORDING / CONSENT_WORDING_VERSION).
 * Change both together.
 */
(function () {
  'use strict';

  var CONSENT_LABEL = 'Also email me setup tips and a reminder before launch pricing ends. Unsubscribe anytime.';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  var PLACEMENTS = {
    'home-mobile': {
      title: 'Browsing on your phone? Email yourself the download link for your shop PC.',
      button: 'Email me the link',
      note: 'One email with the download links. Tips and the reminder only if you tick the box. We never share your address.',
      requireConsent: false
    },
    'download-mobile': {
      title: '',
      button: 'Email me the download link',
      note: 'One email with the download links. Tips and the reminder only if you tick the box. We never share your address.',
      requireConsent: false
    },
    'download-desktop': {
      title: 'Get setup tips and a reminder before launch pricing ends.',
      button: 'Send',
      note: 'You get one email with the download links for your other shop computers. Tips and the reminder only if you tick the box. We never share your address.',
      requireConsent: false
    },
    pricing: {
      title: 'Not ready yet? Get a reminder before launch pricing ends.',
      button: 'Remind me',
      note: 'You also get the free trial download links right away. Unsubscribe anytime. We never share your address.',
      requireConsent: true
    }
  };

  function apiBase() {
    var params = new URLSearchParams(window.location.search);
    return params.get('stripe_env') === 'test' ? 'https://license-test.rotarycam.app' : 'https://license.rotarycam.app';
  }

  function recordError(err, context) {
    var e = err instanceof Error ? err : new Error(String(err));
    e.rotaryContext = 'email-capture:' + context;
    if (window.RotaryErrors && typeof window.RotaryErrors.push === 'function') {
      window.RotaryErrors.push(e);
    }
    if (window.console && console.warn) console.warn('[email-capture]', context, e.message);
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text) node.textContent = text;
    return node;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function (err) {
        recordError(err, 'clipboard');
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      recordError(err, 'execCommand-copy');
    }
    document.body.removeChild(tmp);
    return ok;
  }

  function currentOs(host) {
    var os = host.getAttribute('data-os') || (window.RotaryDownload && window.RotaryDownload.os) || '';
    return /^(windows|macos|linux)$/.test(os) ? os : '';
  }

  function render(host, index) {
    var source = host.getAttribute('data-email-capture');
    var cfg = PLACEMENTS[source];
    if (!cfg) {
      recordError(new Error('Unknown email capture placement "' + source + '"'), 'render');
      return;
    }
    var id = 'ec-' + source + '-' + index;
    host.classList.add('ec-box', 'ec-' + source);
    host.textContent = '';

    if (cfg.title) host.appendChild(el('p', { class: 'ec-title', id: id + '-title' }, cfg.title));

    var form = el('form', { class: 'ec-form', novalidate: '', 'aria-labelledby': cfg.title ? id + '-title' : id + '-label' });
    var label = el('label', { class: 'ec-label', for: id + '-email', id: id + '-label' }, 'Email address');
    var row = el('div', { class: 'ec-row' });
    var input = el('input', {
      class: 'ec-input', id: id + '-email', type: 'email', name: 'email', autocomplete: 'email',
      inputmode: 'email', placeholder: 'you@yourshop.com', required: '', maxlength: '254',
      'aria-describedby': id + '-msg'
    });
    var button = el('button', { class: 'ec-submit', type: 'submit' }, cfg.button);

    var consentWrap = el('label', { class: 'ec-consent', for: id + '-consent' });
    var consent = el('input', { type: 'checkbox', id: id + '-consent', name: 'consent', value: 'yes' });
    consentWrap.appendChild(consent);
    consentWrap.appendChild(el('span', {}, CONSENT_LABEL));

    // Consent sits between the email field and the button so visitors see it before they submit.
    row.appendChild(input);
    row.appendChild(consentWrap);
    row.appendChild(button);

    // Honeypot: off-screen, never focused by keyboard users, ignored by password managers.
    var trap = el('div', { class: 'ec-hp', 'aria-hidden': 'true' });
    var trapLabel = el('label', { for: id + '-website' }, 'Website');
    var trapInput = el('input', { id: id + '-website', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' });
    trap.appendChild(trapLabel);
    trap.appendChild(trapInput);

    var msg = el('p', { class: 'ec-msg', id: id + '-msg', role: 'status', 'aria-live': 'polite' });
    var note = el('p', { class: 'ec-note' }, cfg.note);

    form.appendChild(label);
    form.appendChild(row);
    form.appendChild(trap);
    form.appendChild(msg);
    form.appendChild(note);
    host.appendChild(form);

    var copyUrl = host.getAttribute('data-copy-url');
    if (copyUrl) {
      var copyRow = el('div', { class: 'ec-copy-row' });
      copyRow.appendChild(el('span', {}, 'Prefer not to share an email?'));
      var copyBtn = el('button', { type: 'button', class: 'ec-copy' }, 'Copy link');
      copyBtn.addEventListener('click', function () {
        copyText(copyUrl).then(function (ok) {
          copyBtn.textContent = ok ? 'Link copied' : copyUrl;
          setTimeout(function () { copyBtn.textContent = 'Copy link'; }, 2200);
        }, function (err) {
          recordError(err, 'copy');
          copyBtn.textContent = copyUrl;
        });
      });
      copyRow.appendChild(copyBtn);
      host.appendChild(copyRow);
    }

    function setMsg(text, kind) {
      msg.textContent = text;
      msg.className = 'ec-msg' + (kind ? ' ec-msg-' + kind : '');
    }

    input.addEventListener('input', function () {
      input.removeAttribute('aria-invalid');
      if (msg.classList.contains('ec-msg-error')) setMsg('', '');
    });
    consent.addEventListener('change', function () {
      if (consent.checked && msg.classList.contains('ec-msg-error')) setMsg('', '');
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = input.value.trim();
      if (!EMAIL_RE.test(email) || email.length > 254) {
        input.setAttribute('aria-invalid', 'true');
        setMsg('Please enter a valid email address, like you@yourshop.com.', 'error');
        input.focus();
        return;
      }
      if (cfg.requireConsent && !consent.checked) {
        setMsg('Tick the box so we can send you the launch pricing reminder.', 'error');
        consent.focus();
        return;
      }

      var payload = { email: email, consent: consent.checked, source: source, website: trapInput.value };
      var os = currentOs(host);
      if (os) payload.os = os;

      button.disabled = true;
      button.textContent = 'Sending...';
      setMsg('', '');

      fetch(apiBase() + '/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch (parseErr) {
            recordError(parseErr, 'parse-response');
          }
          if (!res.ok || !data || data.ok !== true) {
            var reason = (data && data.error) || ('Signup failed (HTTP ' + res.status + ').');
            throw new Error(reason);
          }
          return data;
        });
      }).then(function (data) {
        var done = data.subscribed ? 'Sent. Check your inbox. You are on the reminder list.' : 'Sent. Check your inbox.';
        setMsg(done, 'ok');
        host.classList.add('ec-done');
        input.value = '';
        consent.checked = false;
      }).catch(function (err) {
        recordError(err, 'submit');
        var text = err && err.message && !/Failed to fetch|NetworkError|Load failed/i.test(err.message)
          ? err.message
          : 'Could not reach the server. Check your connection and try again.';
        setMsg(text, 'error');
      }).then(function () {
        button.disabled = false;
        button.textContent = cfg.button;
      });
    });
  }

  function init() {
    var hosts = document.querySelectorAll('[data-email-capture]');
    for (var i = 0; i < hosts.length; i++) {
      try {
        render(hosts[i], i);
      } catch (err) {
        recordError(err, 'init');
      }
    }
  }

  window.RotaryEmailCapture = { init: init, consentLabel: CONSENT_LABEL };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
