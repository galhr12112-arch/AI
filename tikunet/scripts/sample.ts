// Rebuilds src/sample.json by really scanning the demo shop: ALLOW_PRIVATE_SCAN=1 npx tsx scripts/sample.ts
import { writeFileSync } from "node:fs";
import { scanSite } from "../src/scan/scanner.ts";
import { score } from "../src/scan/types.ts";
import { startFixture } from "../tests/fixture.ts";
const f = await startFixture();
const { result } = await scanSite(f.url + "/", 10);
f.close();
writeFileSync(new URL("../src/sample.json", import.meta.url), JSON.stringify({ score: score(result.issues), result }).replaceAll(f.url, "https://demo.example"));
console.log(score(result.issues), result.issues.length);
