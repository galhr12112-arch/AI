// Small helpers. Every page also works without this file, except copying.
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.copy) {
    const el = document.getElementById(b.dataset.copy);
    const text = el.value ?? el.innerText;
    const old = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = "הועתק"; } catch { b.textContent = "לא הצלחנו להעתיק. סמנו והעתיקו ידנית"; }
    setTimeout(() => (b.textContent = old), 2500);
  }
  if (b.dataset.print !== undefined) {
    document.querySelectorAll("details").forEach((d) => (d.open = true));
    window.print();
  }
  if (b.dataset.addline !== undefined) {
    const body = document.querySelector(".lines tbody");
    const row = body.rows[body.rows.length - 1].cloneNode(true);
    row.querySelectorAll("input").forEach((i) => (i.value = ""));
    body.append(row);
    row.querySelector("input").focus();
  }
});
document.addEventListener("submit", (e) => {
  const q = e.target.dataset.confirm;
  if (q && !confirm(q)) return e.preventDefault();
  const b = e.target.dataset.busy && e.target.querySelector("button.go, button:not([type=button])");
  if (b) { b.textContent = e.target.dataset.busy; setTimeout(() => (b.disabled = true)); }
});
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
const poll = document.querySelector("[data-poll]");
if (poll) setInterval(async () => {
  try { if (!(await (await fetch(poll.dataset.poll)).json()).busy) location.reload(); } catch { /* try again on the next round */ }
}, 2500);
for (const d of document.querySelectorAll(".drop")) {
  const input = d.querySelector("input");
  for (const n of ["dragover", "dragleave", "drop"]) d.addEventListener(n, (e) => { e.preventDefault(); d.classList.toggle("over", n === "dragover"); if (n === "drop") input.files = e.dataTransfer.files; });
}
let tip;
document.addEventListener("pointerover", (e) => {
  const t = e.target.dataset?.tip;
  tip?.remove(); tip = null;
  if (!t) return;
  tip = document.body.appendChild(Object.assign(document.createElement("div"), { className: "tip", textContent: t }));
  const r = e.target.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, r.x + r.width / 2 - w / 2))}px`; tip.style.top = `${r.y - 8}px`;
});
