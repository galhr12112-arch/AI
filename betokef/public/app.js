// Progressive enhancement only: every form works without this file.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  document.addEventListener('submit', (e) => {
    const f = e.target; if (f.dataset.confirm && !confirm(f.dataset.confirm)) { e.preventDefault(); return; }
    if (f.id !== 'chat-form') { const b = f.querySelector('button:not([type=button])'); if (b && f.method === 'post') setTimeout(() => { b.disabled = true; }, 0); }
  });
  addEventListener('pageshow', () => document.querySelectorAll('button[disabled]').forEach((b) => { b.disabled = false; }));
  document.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { const t = $(c.dataset.copy); try { await navigator.clipboard.writeText(t.value ?? t.textContent); const o = c.textContent; c.textContent = 'הועתק'; setTimeout(() => { c.textContent = o; }, 1800); } catch { getSelection().selectAllChildren(t); } }
  });
  document.querySelectorAll('[data-autosubmit]').forEach((s) => s.addEventListener('change', () => s.form.submit()));
  if ($('[data-refresh]')) setTimeout(() => location.reload(), 5000);
  const box = $('#chat'), open = $('#chat-open'); if (!box) return;
  const log = $('.log', box), form = $('#chat-form'), input = $('input', form);
  const add = (t, me) => { const p = document.createElement('p'); p.className = me ? 'me' : 'it'; p.textContent = t; log.append(p); log.scrollTop = log.scrollHeight; return p; };
  let loaded = false;
  const show = async () => { box.hidden = false; open.hidden = true; input.focus(); if (!loaded) { loaded = true; try { const r = await fetch('/support/history'); for (const m of (await r.json()).messages) add(m.content, m.role === 'user'); } catch {} } };
  const hide = () => { box.hidden = true; open.hidden = false; open.focus(); };
  open.addEventListener('click', show); $('header button', box).addEventListener('click', hide); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const t = input.value.trim(); if (!t || form.dataset.busy) return; form.dataset.busy = 1; input.value = ''; add(t, true); const w = add('…', false);
    try { const r = await fetch('/support/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t }) }); const j = await r.json(); w.textContent = j.reply ?? j.error; }
    catch { w.textContent = 'החיבור נקטע. אפשר לנסות שוב או לפתוח פנייה.'; }
    delete form.dataset.busy; log.scrollTop = log.scrollHeight;
  });
})();
