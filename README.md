# bazaddons.com

The website for my World of Warcraft addons.

`build_site.py` builds the site into `public/`, which Cloudflare Pages serves as is. It reads the art and page text from the other folders on my machine, so `public/` is committed rather than built on Cloudflare.

```
python build_site.py
```

## Feature boards

Each addon links to /addons/<slug>/ideas/. When adding an addon, include its slug in functions/api/ideas.js. The board uses a Cloudflare Pages Function and D1. Production uses bazaddons-ideas and previews use bazaddons-ideas-preview. Apply new migrations with Wrangler before deploying the generated site.

Run `npx wrangler d1 migrations apply IDEAS --local`, then `npx wrangler pages dev public --port 8796`. In another terminal run `node tests/ideas.mjs`. The integration test adds local sample posts.

Posts are public immediately. To moderate, open the production D1 console and inspect the matching addon and ID. Set status to open, planned, building, shipped or hidden. Shipped ideas stop accepting votes. Hidden ideas disappear without losing their history.

```sql
SELECT id, title, status FROM ideas WHERE addon='bazfish' ORDER BY id DESC;
-- Replace 0 with the verified ID before running the update.
UPDATE ideas SET status='planned' WHERE addon='bazfish' AND id=0;
```

Each browser gets a random HttpOnly cookie. Clearing it loses vote history on that browser. Only hashes of voter IDs are stored. Hourly network limits allow six submission attempts and 180 vote actions. The database stores salted hourly network hashes and prunes expired limits on new activity.
