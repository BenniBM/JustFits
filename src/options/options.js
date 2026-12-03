/* Options-Seite: liest/schreibt chrome.storage.local.settings, speichert automatisch. */
(function () {
  'use strict';
  const form = document.getElementById('form');
  const saved = document.getElementById('saved');
  const rateSelect = form.elements.planningRate;

  for (const r of JF.RATE_CHOICES) {
    const opt = document.createElement('option');
    opt.value = String(r);
    opt.textContent = JF.rateLabel(r);
    rateSelect.append(opt);
  }

  const NUMBER_FIELDS = ['defaultBudgetMin', 'lockMin', 'warnMin', 'graceMaxMin', 'bufferPct', 'bufferMinSec', 'dailyLimitMin'];

  function fill(settings) {
    for (const name of NUMBER_FIELDS) form.elements[name].value = settings[name];
    rateSelect.value = String(settings.planningRate);
    form.elements.popupStart.checked = !!settings.popupStart;
  }

  function read() {
    const out = {};
    for (const name of NUMBER_FIELDS) {
      const el = form.elements[name];
      const min = Number(el.min);
      const max = Number(el.max);
      let v = Math.round(Number(el.value));
      if (!Number.isFinite(v)) v = JF.DEFAULT_SETTINGS[name];
      out[name] = Math.min(max, Math.max(min, v));
    }
    out.planningRate = Number(rateSelect.value) || 1;
    out.popupStart = form.elements.popupStart.checked;
    return out;
  }

  let hideTimer = null;
  async function save() {
    const settings = read();
    fill(settings); // korrigierte Werte anzeigen
    await chrome.storage.local.set({ settings });
    saved.textContent = 'Gespeichert ✓';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => (saved.textContent = ''), 1800);
  }

  form.addEventListener('change', save);
  form.addEventListener('submit', (e) => e.preventDefault());
  document.getElementById('reset').addEventListener('click', async () => {
    fill(JF.DEFAULT_SETTINGS);
    await save();
  });

  chrome.storage.local.get('settings').then(({ settings }) => fill(JF.withDefaults(settings)));
})();
