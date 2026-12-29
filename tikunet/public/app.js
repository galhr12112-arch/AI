// Small helpers. Every page also works without this file, except copying and logo upload.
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
  if (q && !confirm(q)) e.preventDefault();
});
const logo = document.getElementById("logofile");
logo?.addEventListener("change", () => {
  const f = logo.files[0], say = document.getElementById("logosay");
  if (!f) return;
  if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > 150000) { logo.value = ""; say.textContent = "צריך קובץ PNG או JPG עד 150KB."; return; }
  const r = new FileReader();
  r.onload = () => { document.getElementById("logodata").value = r.result; say.textContent = "הלוגו נבחר. הוא יישמר בלחיצה על שמירה."; };
  r.readAsDataURL(f);
});
const poll = document.querySelector("[data-poll]");
if (poll) setInterval(async () => {
  try {
    const s = await (await fetch(poll.dataset.poll)).json();
    if (s.status === "done" || s.status === "failed") location.reload();
    else document.getElementById("pollsay").textContent = s.text;
  } catch { /* try again on the next round */ }
}, 2500);
