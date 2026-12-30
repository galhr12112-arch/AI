// BACKUP_KEY=… DATABASE_URL=… npm run restore -- <backup file>
import { readFileSync } from "node:fs";
import { config } from "../src/config.ts";
import { readBackup, restore } from "../src/backup.ts";
import { closeDb, openDb } from "../src/db.ts";
const file = process.argv[2];
if (!file || !config.backupKey) { console.error("Usage: BACKUP_KEY=… npm run restore -- <file>"); process.exit(1); }
const b = readBackup(readFileSync(file), config.backupKey);
await openDb();
console.log(`Backup from ${b.at} restored:`, await restore(b));
await closeDb();
