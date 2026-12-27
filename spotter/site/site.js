const c = window.SPOTTER;
for (const e of document.querySelectorAll('[data-support]')) { if (c.supportEmail) { const a = document.createElement('a'); a.href = `mailto:${c.supportEmail}`; a.textContent = c.supportEmail; e.replaceChildren(a); } }
for (const e of document.querySelectorAll('[data-legal]')) if (c.legalName) e.textContent = c.legalName;
if (c.supportEmail && c.legalName) document.querySelectorAll('[data-draft]').forEach((e) => e.remove());
const f = document.querySelector('#waitlist');
if (f) {
  const say = document.querySelector('#say'), ok = !!(c.supabaseUrl && c.supabaseKey);
  if (!ok) { f.hidden = true; say.textContent = 'The early-access list opens soon.'; }
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = f.email.value.trim().toLowerCase(), b = f.querySelector('button');
    if (!f.checkValidity()) { say.textContent = 'Check that email address and try again.'; f.email.focus(); return; }
    b.disabled = true; say.textContent = '';
    try {
      const r = await fetch(`${c.supabaseUrl}/rest/v1/waitlist`, { method: 'POST', headers: { apikey: c.supabaseKey, authorization: `Bearer ${c.supabaseKey}`, 'content-type': 'application/json', prefer: 'return=minimal' }, body: JSON.stringify({ email }) });
      if (!r.ok && r.status !== 409) throw new Error(String(r.status)); // 409: already on the list
      f.hidden = true; say.textContent = 'You’re on the list. We’ll email you once, when it’s ready to try.';
    } catch { say.textContent = 'That didn’t go through. Please try again in a minute.'; b.disabled = false; }
  });
}
