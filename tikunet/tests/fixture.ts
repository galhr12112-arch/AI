/** A small Hebrew shop with known faults, plus a repaired copy and hostile pages. */
import http from "node:http";
import type { AddressInfo } from "node:net";
const nav = `<nav><ul><li><a href="/">בית</a></li><li><a href="/about">אודות</a></li><li><a href="/contact">צור קשר</a></li></ul></nav>`;
const text = "אנחנו מאפייה משפחתית קטנה שאופה לחם מחמצת בכל בוקר, ומוכרת עוגות ומאפים לאירועים בכל הארץ. אפשר להזמין בטלפון או באתר, והמשלוח מגיע עד הבית.";
const px = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
const broken = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, user-scalable=no"><style>body{font:16px sans-serif;direction:rtl}*:focus{outline:none}.pale{color:#aaaaaa;background:#fff}</style></head><body>${nav}<main><h1>${title}</h1><p>${text}</p><p class="pale">שעות פתיחה: כל יום מ־7 עד 19</p><a href="https://wa.me/1"><svg width="24" height="24"><circle r="9"/></svg></a>${body}</main></body></html>`;
const fixed = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>מאפייה</title><meta name="viewport" content="width=device-width"></head><body><a href="#m">דלג לתוכן</a><main id="m"><h1>מאפייה</h1><p>${text}</p><a href="/about">אודות</a> <a href="/accessibility">הצהרת נגישות</a> <a href="/privacy">מדיניות פרטיות</a></main></body></html>`;
export let repaired = false;
export const setRepaired = (v: boolean) => { repaired = v; };
export async function startFixture() {
  const server = http.createServer((req, res) => {
    const p = (req.url ?? "/").split("?")[0];
    const send = (h: string, code = 200) => { res.writeHead(code, { "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'none'" }); res.end(h); };
    if (repaired) return send(fixed);
    if (p === "/") return send(broken("מאפייה", `<img src="${px}" width="40" height="40"><img src="${px}" width="41" height="41"><a href="/file.pdf">תפריט</a>`));
    if (p === "/about") return send(broken("אודות", `<img src="${px}" width="50" height="40"><div style="width:700px">תוכן רחב</div>`));
    if (p === "/contact") return send(broken("צור קשר", `<form><input type="tel" placeholder="טלפון"><button><svg width="9" height="9"></svg></button></form>`));
    if (p === "/xss") return send(`<!doctype html><html><head><title>&lt;script&gt;alert(1)&lt;/script&gt;</title></head><body><h1>x</h1><img src="${px}" class='"><script>window.pwned=1</script>'></body></html>`);
    if (p === "/redirect-private") { res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }); return res.end(); }
    send("not found", 404);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
