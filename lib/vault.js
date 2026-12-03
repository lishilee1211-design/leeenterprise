/* M/s Lee Enterprise — client-only project pages.
   Every drawing, video, model and the page itself are stored encrypted (AES-256-GCM).
   Only the client code unlocks them, inside the client's own browser. */
(function () {
  const te = new TextEncoder(), td = new TextDecoder();
  const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64e = u => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  const norm = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const skey = id => 'lee-vault:' + id;

  async function aes(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']); }
  async function dec(key, buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12));
  }
  async function unwrap(k, code) {
    const base = await crypto.subtle.importKey('raw', te.encode(norm(code)), 'PBKDF2', false, ['deriveKey']);
    const kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64d(k.salt), iterations: k.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(k.iv) }, kek, b64d(k.wk)));
  }
  async function get(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error('Not found: ' + url); return r; }

  /* A project = a folder with v/k.json (public lock data) and v/m.bin (encrypted file list). */
  function Project(id, base) {
    this.id = id; this.base = new URL(base, location.href); this.cache = {};
  }
  Project.prototype.lockData = async function () { return (await get(new URL('v/k.json', this.base))).json(); };
  Project.prototype.useKey = async function (raw) {
    this.key = await aes(raw);
    this.man = JSON.parse(td.decode(await dec(this.key, await (await get(new URL('v/m.bin', this.base))).arrayBuffer())));
    return this;
  };
  Project.prototype.tryStored = async function () {
    const s = store.get(skey(this.id)); if (!s) return false;
    try { await this.useKey(b64d(s)); return true; } catch (e) { store.del(skey(this.id)); return false; }
  };
  Project.prototype.unlock = async function (code, remember) {
    const k = await this.lockData();
    let raw; try { raw = await unwrap(k, code); } catch (e) { throw new Error('wrong'); }
    await this.useKey(raw);
    if (remember !== false) store.set(skey(this.id), b64e(raw));
    return this;
  };
  Project.prototype.has = function (p) { return !!this.man.files[p]; };
  Project.prototype.buf = async function (p) {
    const f = this.man.files[p]; if (!f) throw new Error('Not in project: ' + p);
    return dec(this.key, await (await get(new URL('v/' + f.f, this.base))).arrayBuffer());
  };
  Project.prototype.text = async function (p) { return td.decode(await this.buf(p)); };
  Project.prototype.url = function (p) {
    if (!this.cache[p]) this.cache[p] = this.buf(p).then(b => URL.createObjectURL(new Blob([b], { type: this.man.files[p].t })));
    return this.cache[p];
  };
  Project.prototype.forget = function () { store.del(skey(this.id)); };

  /* ---------- page rendering ---------- */
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  async function render(P) {
    let html = await P.text('__page__');
    const paths = Object.keys(P.man.files).filter(p => p !== '__page__').sort((a, b) => b.length - a.length);
    for (const p of paths) {
      if (/\.js$/.test(p)) {   // private scripts are placed inline
        const re = new RegExp('<script\\s+src=(["\'])' + esc(p) + '\\1\\s*>\\s*</script>', 'g');
        if (re.test(html)) { const js = (await P.text(p)).replace(/<\/script/gi, '<\\/script'); html = html.replace(re, () => '<script>' + js + '</script>'); }
      }
      html = html.replace(new RegExp('(\\s)(src|href|poster)=(["\'])' + esc(p) + '\\3', 'g'), '$1data-v$2=$3' + p + '$3');
    }
    document.open(); document.write(html); document.close();
    hydrate(P, document);
    lockButton(P);
  }

  function hydrate(P, doc) {
    const done = new WeakMap();
    const media = [];
    function one(el) {
      const d = done.get(el) || {}; done.set(el, d);
      ['src', 'poster'].forEach(a => {
        const v = el.getAttribute('data-v' + a); if (!v || d[a] === v || !P.has(v)) return; d[a] = v;
        const set = () => P.url(v).then(u => { if (el.getAttribute('data-v' + a) === v) el.setAttribute(a, u); }).catch(() => {});
        if (a === 'src' && /^(VIDEO|AUDIO)$/.test(el.tagName)) media.push(set); else set();
      });
      const h = el.getAttribute('data-vhref');
      if (h && P.has(h) && d.href !== h) { d.href = h; el.setAttribute('href', '#'); P.cache[h] && P.cache[h].then(u => { if (el.getAttribute('data-vhref') === h) el.setAttribute('href', u); }); }
    }
    const all = root => { if (root.nodeType !== 1) return; if (root.matches('[data-vsrc],[data-vposter],[data-vhref]')) one(root); root.querySelectorAll('[data-vsrc],[data-vposter],[data-vhref]').forEach(one); };
    all(doc.documentElement);
    // videos load after the pictures, one at a time
    (async () => { await new Promise(r => setTimeout(r, 400)); while (media.length) await media.shift()(); })();
    new MutationObserver(ms => ms.forEach(m => {
      if (m.type === 'attributes') { one(m.target); while (media.length) media.shift()(); }
      else m.addedNodes.forEach(all);
    })).observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-vsrc', 'data-vposter', 'data-vhref'] });
    // downloads / links open the file only when asked
    doc.addEventListener('click', async e => {
      const a = e.target.closest && e.target.closest('a[data-vhref]'); if (!a) return;
      const h = a.getAttribute('data-vhref'); if (!P.has(h)) return;
      if (a.getAttribute('href') && a.getAttribute('href').indexOf('blob:') === 0) return; // already open
      e.preventDefault();
      const w = a.target === '_blank' ? window.open('', '_blank') : null;
      const old = a.textContent; a.style.opacity = '.6'; if (!w) a.textContent = 'Opening…';
      try {
        const u = await P.url(h); a.setAttribute('href', u);
        if (w) w.location = u; else a.click();
      } catch (err) { if (w) w.close(); alert('Could not open the file. Please check your connection and try again.'); }
      a.textContent = old; a.style.opacity = '';
    }, true);
  }

  function lockButton(P) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = '🔒 Lock page';
    b.title = 'Remove the client code from this device';
    b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99;font:600 14px system-ui,sans-serif;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #0f2a5c;background:#fff;color:#0f2a5c;box-shadow:0 2px 10px rgba(0,0,0,.18);cursor:pointer';
    b.onclick = () => { if (confirm('Lock this page on this device? The client code will be needed again.')) { P.forget(); location.reload(); } };
    document.body.appendChild(b);
  }

  /* ---------- the code form ---------- */
  function wireForm(form, P, onOpen) {
    const inp = form.querySelector('input[name=code]'), msg = form.querySelector('.vmsg'), btn = form.querySelector('button');
    const rem = form.querySelector('input[name=remember]');
    inp.addEventListener('input', () => { const c = norm(inp.value).slice(0, 8); inp.value = c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c; msg.textContent = ''; });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (norm(inp.value).length < 8) { msg.textContent = 'Please enter the full 8-character code.'; return; }
      btn.disabled = true; const t = btn.textContent; btn.textContent = 'Checking…'; msg.textContent = '';
      try { await P.unlock(inp.value, !rem || rem.checked); await onOpen(P); }
      catch (err) {
        msg.textContent = err.message === 'wrong' ? 'That code is not correct. Please check and try again.' : 'Could not open. Please check your internet and try again.';
        btn.disabled = false; btn.textContent = t; inp.select();
      }
    });
    setTimeout(() => inp.focus(), 50);
  }

  function formHTML(title) {
    return '<form class="vform" autocomplete="off">' +
      '<div class="vlock">🔒</div><h2>Client access</h2>' +
      '<p>' + (title ? '<b>' + title.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</b><br>' : '') + 'This page is private. Enter the client code you received from M/s Lee Enterprise.</p>' +
      '<input name="code" inputmode="text" autocapitalize="characters" spellcheck="false" maxlength="9" placeholder="XXXX-XXXX" aria-label="Client code">' +
      '<label class="vrem"><input type="checkbox" name="remember" checked> Remember on this device</label>' +
      '<button type="submit">Open project</button><div class="vmsg" role="alert"></div>' +
      '<p class="vask">No code? <a href="https://wa.me/917628990989?text=' + encodeURIComponent('Hello, please share the client code for ' + (title || 'my project')) + '" target="_blank" rel="noopener">Ask us on WhatsApp</a></p></form>';
  }
  const CSS = '.vform{max-width:420px;margin:0 auto;background:#fff;color:#141821;border-radius:18px;padding:26px 22px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.25);font:16px/1.5 system-ui,sans-serif}' +
    '.vform h2{margin:4px 0 6px;font-size:24px;color:#0f2a5c}.vform p{margin:0 0 6px;color:#4b5565}.vlock{font-size:34px}' +
    '.vform input[name=code]{display:block;width:100%;max-width:280px;margin:16px auto 10px;text-align:center;font:700 26px/1 ui-monospace,monospace;letter-spacing:.18em;padding:12px;border:2px solid #c8d2e3;border-radius:12px;text-transform:uppercase}' +
    '.vform input[name=code]:focus{outline:none;border-color:#0f2a5c}.vrem{display:block;font-size:14px;color:#4b5565;margin-bottom:12px}' +
    '.vform button{font:600 16px system-ui,sans-serif;min-height:48px;width:100%;max-width:280px;border:0;border-radius:12px;background:#b00000;color:#fff;cursor:pointer}.vform button:disabled{opacity:.6}' +
    '.vmsg{color:#b00000;font-weight:600;min-height:1.5em;margin-top:10px}.vask{font-size:14px;margin-top:8px!important}.vask a{color:#0f2a5c;font-weight:600}';

  window.VAULT = {
    /* lock page: <div id="vault"></div> + VAULT.page({id, title}) */
    page: async function (o) {
      const P = new Project(o.id, './');
      const box = document.getElementById('vault');
      if (!window.crypto || !crypto.subtle) { box.innerHTML = '<p>Please open this page in an up-to-date browser (Chrome, Safari, Edge).</p>'; return; }
      box.innerHTML = '<p class="vwait">Opening…</p>';
      if (await P.tryStored()) { try { await render(P); return; } catch (e) { P.forget(); } }
      const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      box.innerHTML = formHTML(o.title);
      wireForm(box.querySelector('form'), P, render);
    },
    /* other pages (3D viewer): resolves with the opened project, asking for the code if needed */
    gate: async function (id, base, title) {
      const P = new Project(id, base);
      if (await P.tryStored()) return P;
      return new Promise(res => {
        const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(10,20,40,.92);display:grid;place-items:center;padding:16px;overflow:auto';
        ov.innerHTML = formHTML(title); document.body.appendChild(ov);
        wireForm(ov.querySelector('form'), P, p => { ov.remove(); res(p); });
      });
    },
    exists: async function (base) { try { const r = await fetch(new URL('v/k.json', new URL(base, location.href)), { cache: 'no-cache' }); return r.ok; } catch (e) { return false; } }
  };
})();
