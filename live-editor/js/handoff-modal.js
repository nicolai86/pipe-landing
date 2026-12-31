/**
 * "Open in RotaryCAM" Desktop Handoff Controller (RFC v3 Section 8.3).
 *
 * Compresses the active RotaryScript (.rcam) with deflate-raw + base64url,
 * probes `rotarycam://open-dsl?v=3&...` (for payloads <= 6 KiB) with a
 * 1,200 ms blur/visibilitychange window, and opens a native <dialog> fallback
 * offering .rcam download, .STEP export, copy, retry, and Track 1.1 RC1 download.
 */

import { deflateRawBase64Url } from './url-codec.js';

export const MAX_PROTOCOL_PAYLOAD_BYTES = 6 * 1024;
const PROTOCOL_PROBE_TIMEOUT_MS = 1200;

function slugifyName(raw) {
  const clean = String(raw || 'rotarycam-model')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'rotarycam-model';
}

function triggerBlobDownload(filename, text, mimeType) {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export class DesktopHandoffModal {
  constructor(dialogEl, callbacks) {
    this.dialogEl = dialogEl;
    this.callbacks = callbacks || {};
    this.lastState = null;
    this.lastDeepLink = '';
    this._probeTimer = 0;

    if (!this.dialogEl) return;

    this.closeBtn = this.dialogEl.querySelector('[data-handoff-close]');
    this.statusEl = this.dialogEl.querySelector('[data-handoff-status]');
    this.downloadRcamBtn = this.dialogEl.querySelector('[data-handoff-download-rcam]');
    this.exportStepBtn = this.dialogEl.querySelector('[data-handoff-export-step]');
    this.copyRcamBtn = this.dialogEl.querySelector('[data-handoff-copy-rcam]');
    this.retryBtn = this.dialogEl.querySelector('[data-handoff-retry]');

    this._wireEvents();
  }

  _wireEvents() {
    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', () => this.close());
    }
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      this.dialogEl.addEventListener('click', (e) => {
        if (e.target === this.dialogEl) this.close();
      });
    }
    if (this.downloadRcamBtn) {
      this.downloadRcamBtn.addEventListener('click', () => {
        if (!this.lastState) return;
        const filename = `${slugifyName(this.lastState.name)}.rcam`;
        triggerBlobDownload(filename, this.lastState.source, 'text/plain;charset=utf-8');
        this._flashButton(this.downloadRcamBtn, `Saved ${filename}`);
      });
    }
    if (this.exportStepBtn) {
      this.exportStepBtn.addEventListener('click', () => {
        if (typeof this.callbacks.onExportStep === 'function') {
          this.callbacks.onExportStep();
          this._flashButton(this.exportStepBtn, 'Exporting .STEP...');
        }
      });
    }
    if (this.copyRcamBtn) {
      this.copyRcamBtn.addEventListener('click', async () => {
        if (!this.lastState) return;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(this.lastState.source);
            this._flashButton(this.copyRcamBtn, 'Copied .rcam');
          }
        } catch (err) {
          if (typeof this.callbacks.onError === 'function') {
            this.callbacks.onError(`Copy .rcam failed: ${err.message}`);
          }
        }
      });
    }
    if (this.retryBtn) {
      this.retryBtn.addEventListener('click', () => {
        if (this.lastDeepLink) {
          this._launchProtocol(this.lastDeepLink);
        }
      });
    }
  }

  _flashButton(btn, label) {
    if (!btn) return;
    const prev = btn.dataset.origLabel || btn.textContent;
    btn.dataset.origLabel = prev;
    btn.textContent = label;
    setTimeout(() => {
      btn.textContent = prev;
    }, 1600);
  }

  _launchProtocol(uri) {
    const a = document.createElement('a');
    a.href = uri;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async open(state) {
    this.lastState = state;
    this.lastDeepLink = '';
    if (this._probeTimer) {
      clearTimeout(this._probeTimer);
      this._probeTimer = 0;
    }

    const slug = slugifyName(state && state.name);
    let encoded = '';
    try {
      const res = await deflateRawBase64Url(String((state && state.source) || ''));
      encoded = res.encoded;
    } catch (err) {
      if (typeof this.callbacks.onError === 'function') {
        this.callbacks.onError(`Could not encode script for desktop handoff: ${err.message}`);
      }
      this._showModal('Script could not be compressed for a direct link. Download the .rcam file and drop it into RotaryCAM Desktop.');
      return;
    }

    const params = new URLSearchParams();
    params.set('v', '3');
    if (state && state.dialect) params.set('dialect', state.dialect);
    if (state && state.process) params.set('process', state.process);
    if (state && state.member) params.set('preview', state.member);
    params.set('name', slug);
    params.set('rcam', encoded);

    const deepLink = `rotarycam://open-dsl?${params.toString()}`;
    if (encoded.length > MAX_PROTOCOL_PAYLOAD_BYTES) {
      this.lastDeepLink = '';
      this._showModal('This script is larger than the 6 KiB URL handoff limit. Download the .rcam script or .STEP assembly below and drop it into RotaryCAM Desktop.');
      return;
    }

    this.lastDeepLink = deepLink;
    let handoffDetected = false;
    const onClaimed = () => {
      handoffDetected = true;
      cleanup();
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        onClaimed();
      }
    };
    const cleanup = () => {
      window.removeEventListener('blur', onClaimed);
      document.removeEventListener('visibilitychange', onVisChange);
      if (this._probeTimer) {
        clearTimeout(this._probeTimer);
        this._probeTimer = 0;
      }
    };

    window.addEventListener('blur', onClaimed, { once: true });
    document.addEventListener('visibilitychange', onVisChange);

    this._launchProtocol(deepLink);

    this._probeTimer = window.setTimeout(() => {
      cleanup();
      if (!handoffDetected) {
        this._showModal('RotaryCAM Desktop did not respond to the rotarycam:// link. If it is already installed, make sure you are running Track 1.1 RC1 or newer, or transfer the file below.');
      }
    }, PROTOCOL_PROBE_TIMEOUT_MS);
  }

  _showModal(statusText) {
    if (!this.dialogEl) return;
    if (this.statusEl) {
      this.statusEl.textContent = statusText;
    }
    if (this.retryBtn) {
      this.retryBtn.hidden = !this.lastDeepLink;
    }
    if (!this.dialogEl.open) {
      if (typeof this.dialogEl.showModal === 'function') {
        this.dialogEl.showModal();
      } else {
        this.dialogEl.setAttribute('open', '');
      }
    }
  }

  close() {
    if (!this.dialogEl || !this.dialogEl.open) return;
    if (typeof this.dialogEl.close === 'function') {
      this.dialogEl.close();
    } else {
      this.dialogEl.removeAttribute('open');
    }
  }
}
