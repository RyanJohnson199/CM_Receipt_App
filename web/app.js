(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const NEW_EVENT = '__new__';
  const MAX_EDGE = 2000;      // longest side of the saved image, in pixels
  const JPEG_QUALITY = 0.82;

  // ---------- Settings (saved on this phone) ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem('cm.' + key); return v === null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) { localStorage.setItem('cm.' + key, JSON.stringify(value)); },
  };

  const settings = () => ({
    name: store.get('name', ''),
    passcode: store.get('passcode', ''),
    url: store.get('url', '') || (window.CM_CONFIG && window.CM_CONFIG.SCRIPT_URL) || '',
  });

  // ---------- Server calls ----------
  // A text/plain POST is a "simple" request, so the browser sends no CORS
  // preflight (Apps Script can't answer one).
  async function api(action, payload) {
    const s = settings();
    if (!s.url) throw new Error('No server URL set. Open Settings.');
    const res = await fetch(s.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action, passcode: s.passcode }, payload || {})),
    });
    if (!res.ok) throw new Error('Server error ' + res.status);
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || 'Server error');
      err.fatal = /passcode/i.test(err.message);
      throw err;
    }
    return data;
  }

  // ---------- Status ----------
  function setStatus(msg, kind) {
    const el = $('status');
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  // ---------- Events dropdown ----------
  function currentEvent() {
    const id = store.get('eventId', '');
    return store.get('events', []).find((e) => e.id === id) || null;
  }

  function renderEvents() {
    const events = store.get('events', []);
    const sel = $('eventSelect');
    const current = store.get('eventId', '');
    sel.innerHTML = '';
    if (!events.length) {
      sel.add(new Option('— No events yet —', ''));
    } else if (!events.some((e) => e.id === current)) {
      sel.add(new Option('— Choose an event —', ''));
    }
    for (const e of events) sel.add(new Option(e.name, e.id));
    sel.add(new Option('+ New event…', NEW_EVENT));
    sel.value = events.some((e) => e.id === current) ? current : '';
    $('eventHint').textContent = currentEvent()
      ? 'Receipts will be saved to the “' + currentEvent().name + '” folder.'
      : 'Pick the event these receipts belong to.';
  }

  async function loadEvents(quiet) {
    try {
      if (!quiet) setStatus('Loading events…');
      const data = await api('events');
      store.set('events', data.events);
      renderEvents();
      if (!quiet) setStatus('');
    } catch (err) {
      setStatus('Could not load events: ' + err.message, 'error');
    }
  }

  async function onEventChange() {
    const sel = $('eventSelect');
    if (sel.value === NEW_EVENT) {
      const name = (prompt('Name of the new event (this creates a new Drive folder):') || '').trim();
      if (!name) { renderEvents(); return; }
      try {
        setStatus('Creating “' + name + '”…');
        const data = await api('createEvent', { name });
        const events = store.get('events', []).filter((e) => e.id !== data.event.id);
        events.push(data.event);
        events.sort((a, b) => a.name.localeCompare(b.name));
        store.set('events', events);
        store.set('eventId', data.event.id);
        setStatus('Created event “' + data.event.name + '”.', 'ok');
      } catch (err) {
        setStatus('Could not create event: ' + err.message, 'error');
      }
    } else {
      store.set('eventId', sel.value);
    }
    renderEvents();
  }

  // ---------- Photo capture and editing ----------
  let photo = null;   // the original image, already upright
  let rotation = 0;   // extra rotation chosen by the user, in degrees

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')); };
      img.src = url;
    });
  }

  // Draws the photo, downscaled and rotated, onto a canvas.
  // iOS Safari applies the photo's orientation tag automatically.
  function renderPhoto() {
    const canvas = $('preview');
    const srcW = photo.naturalWidth;
    const srcH = photo.naturalHeight;
    const scale = Math.min(1, MAX_EDGE / Math.max(srcW, srcH));
    const w = Math.round(srcW * scale);
    const h = Math.round(srcH * scale);
    const sideways = rotation % 180 !== 0;
    canvas.width = sideways ? h : w;
    canvas.height = sideways ? w : h;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(photo, -w / 2, -h / 2, w, h);
    ctx.restore();

    if ($('enhanceToggle').checked) enhance(ctx, canvas.width, canvas.height);
  }

  // Grayscale plus automatic contrast: makes faded receipts easier to read.
  function enhance(ctx, w, h) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
      d[i] = g;
      hist[g]++;
    }
    // Treat the bright end (the paper) as white. Pull the black point up to
    // at least the darkest 1%, but never more than ~55% of the paper's
    // brightness, so a mostly-blank receipt doesn't turn grey or black.
    const total = w * h;
    const percentile = (p) => {
      let acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * p) return v; }
      return 255;
    };
    const hi = Math.max(percentile(0.90), 60);
    const lo = Math.min(percentile(0.01), Math.round(hi * 0.55));
    const k = 255 / (hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(0, Math.min(255, (d[i] - lo) * k));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  }

  async function onPhotoPicked(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // so picking the same photo again still fires
    if (!file) return;
    try {
      photo = await loadImage(file);
      rotation = 0;
      $('noteInput').value = '';
      renderPhoto();
      $('captureCard').hidden = true;
      $('reviewCard').hidden = false;
      setStatus('');
      $('reviewCard').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function resetCapture() {
    photo = null;
    $('reviewCard').hidden = true;
    $('captureCard').hidden = false;
  }

  function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        if (!blob) return reject(new Error('Could not process the photo'));
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, 'image/jpeg', JPEG_QUALITY);
    });
  }

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function makeFilename(name, note, when) {
    const date = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
    const time = `${pad(when.getHours())}.${pad(when.getMinutes())}.${pad(when.getSeconds())}`;
    const clean = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
    return [`${date} ${time}`, clean(name), clean(note)].filter(Boolean).join(' - ') + '.pdf';
  }

  async function onUpload() {
    const s = settings();
    const ev = currentEvent();
    if (!s.name || !s.passcode) { openSettings(); return; }
    if (!ev) { setStatus('Pick an event first.', 'error'); $('eventSelect').focus(); return; }

    const btn = $('uploadBtn');
    btn.disabled = true;
    try {
      setStatus('Making PDF…');
      const canvas = $('preview');
      const jpeg = await canvasToJpeg(canvas);
      const pdf = CMPdf.jpegToPdf(jpeg, canvas.width, canvas.height);
      const now = new Date();
      const note = $('noteInput').value.trim();
      await queue.add({
        id: now.getTime() + '-' + Math.random().toString(36).slice(2, 8),
        filename: makeFilename(s.name, note, now),
        folderId: ev.id,
        eventName: ev.name,
        note,
        submittedBy: s.name,
        capturedAt: now.toISOString(),
        pdfBase64: toBase64(pdf),
      });
      resetCapture();
      await processQueue();
    } catch (err) {
      setStatus('Something went wrong: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Upload queue ----------
  // Every receipt is saved on the phone first, then uploaded. If there's no
  // signal, it waits and is sent automatically when the connection returns.
  const queue = (() => {
    let dbPromise = null;
    const db = () => dbPromise || (dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('cm-receipts', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('pending', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
    const run = async (mode, fn) => {
      const d = await db();
      return new Promise((resolve, reject) => {
        const tx = d.transaction('pending', mode);
        const r = fn(tx.objectStore('pending'));
        tx.oncomplete = () => resolve(r && r.result);
        tx.onerror = () => reject(tx.error);
      });
    };
    return {
      add: (item) => run('readwrite', (s) => s.put(item)),
      remove: (id) => run('readwrite', (s) => s.delete(id)),
      all: () => run('readonly', (s) => s.getAll()),
    };
  })();

  let processing = false;

  async function processQueue() {
    if (processing) return;
    processing = true;
    try {
      const items = (await queue.all()).sort((a, b) => a.id.localeCompare(b.id));
      let sent = 0;
      for (const item of items) {
        setStatus(`Uploading ${item.filename}…`);
        try {
          await api('upload', item);
          await queue.remove(item.id);
          addRecent(item);
          sent++;
        } catch (err) {
          const offline = !navigator.onLine || err instanceof TypeError;
          setStatus(offline
            ? 'No connection. Saved on this phone; it will upload when you are back online.'
            : 'Upload failed: ' + err.message + (err.fatal ? ' (check Settings)' : ' — saved, will retry.'), 'error');
          break;
        }
      }
      if (sent) setStatus(sent === 1 ? '✓ Receipt uploaded.' : `✓ ${sent} receipts uploaded.`, 'ok');
    } finally {
      processing = false;
      await renderQueue();
    }
  }

  async function renderQueue() {
    const n = (await queue.all()).length;
    $('queueBox').hidden = n === 0;
    $('queueText').textContent = n === 1 ? '1 receipt waiting to upload' : `${n} receipts waiting to upload`;
  }

  function addRecent(item) {
    const recent = store.get('recent', []);
    recent.unshift({ filename: item.filename, eventName: item.eventName, at: new Date().toISOString() });
    store.set('recent', recent.slice(0, 10));
    renderRecent();
  }

  function renderRecent() {
    const list = $('recentList');
    list.innerHTML = '';
    const recent = store.get('recent', []);
    if (!recent.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Nothing uploaded yet.';
      list.appendChild(li);
      return;
    }
    for (const r of recent) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = r.filename;
      const ev = document.createElement('small');
      ev.textContent = r.eventName;
      li.append(name, ev);
      list.appendChild(li);
    }
  }

  // ---------- Settings dialog ----------
  function openSettings() {
    const s = settings();
    $('nameInput').value = s.name;
    $('passcodeInput').value = s.passcode;
    $('urlInput').value = s.url;
    $('settingsError').textContent = '';
    $('settingsCancel').hidden = !(s.name && s.passcode && s.url);
    $('settingsDialog').showModal();
  }

  async function saveSettings(e) {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    const passcode = $('passcodeInput').value.trim();
    const url = $('urlInput').value.trim();
    if (!name || !passcode) { $('settingsError').textContent = 'Name and passcode are required.'; return; }
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) {
      $('settingsError').textContent = 'Enter the server URL (under Advanced). Ask the app owner for it.';
      $('settingsForm').querySelector('details').open = true;
      return;
    }
    store.set('name', name);
    store.set('url', url === (window.CM_CONFIG && window.CM_CONFIG.SCRIPT_URL) ? '' : url);
    store.set('passcode', passcode);

    $('settingsSave').disabled = true;
    $('settingsError').textContent = 'Checking…';
    try {
      const data = await api('events');
      store.set('events', data.events);
      renderEvents();
      $('settingsDialog').close();
      setStatus('Settings saved.', 'ok');
      processQueue();
    } catch (err) {
      $('settingsError').textContent = err.message;
    } finally {
      $('settingsSave').disabled = false;
    }
  }

  // ---------- Start ----------
  function init() {
    $('eventSelect').addEventListener('change', onEventChange);
    $('refreshEventsBtn').addEventListener('click', () => loadEvents(false));
    $('cameraInput').addEventListener('change', onPhotoPicked);
    $('libraryInput').addEventListener('change', onPhotoPicked);
    $('rotateLeftBtn').addEventListener('click', () => { rotation = (rotation + 270) % 360; renderPhoto(); });
    $('rotateRightBtn').addEventListener('click', () => { rotation = (rotation + 90) % 360; renderPhoto(); });
    $('enhanceToggle').addEventListener('change', () => { store.set('enhance', $('enhanceToggle').checked); renderPhoto(); });
    $('retakeBtn').addEventListener('click', resetCapture);
    $('uploadBtn').addEventListener('click', onUpload);
    $('retryBtn').addEventListener('click', processQueue);
    $('settingsBtn').addEventListener('click', openSettings);
    $('settingsForm').addEventListener('submit', saveSettings);
    $('settingsCancel').addEventListener('click', () => $('settingsDialog').close());
    window.addEventListener('online', processQueue);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') processQueue();
    });

    $('enhanceToggle').checked = store.get('enhance', false);
    renderEvents();
    renderRecent();
    renderQueue();

    const s = settings();
    if (!s.name || !s.passcode || !s.url) {
      openSettings();
    } else {
      loadEvents(true);
      processQueue();
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  init();
})();
