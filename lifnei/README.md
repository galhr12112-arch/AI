# לפני שחותמים

אתר בעברית שקורא הצעת מחיר של קבלן שיפוצים ומראה מה לא כתוב בה, מה לא ברור ומה לשאול לפני שחותמים. תשלום חד־פעמי בביט או בהעברה בנקאית, עם אישור ידני של כל תשלום.

- [מחקר שוק](docs/01-market-research.md)
- [מודל עסקי](docs/02-business-model.md)
- [ארכיטקטורה ואבטחה](docs/03-architecture.md)
- [הפעלה והעלאה לאוויר](docs/04-deploy.md)
- [תוכנית השקה](docs/05-launch.md)

```bash
npm ci
cp .env.example .env     # ADMIN_EMAIL ו־ADMIN_PASSWORD מספיקים להתחלה
npm start                # http://localhost:8791
npm run typecheck && npm test
npm run test:e2e         # רכישה מלאה בדפדפן, במחשב ובטלפון
npm run video            # יוצר את הסרטונים מ־src/content.ts (דורש ffmpeg)
npm run restore -- file  # שחזור גיבוי למסד ריק
```
