# bazaddons.com

The website for my World of Warcraft addons.

`build_site.py` builds the site into `public/`, which Cloudflare Pages serves as is. It reads the art and page text from the other folders on my machine, so `public/` is committed rather than built on Cloudflare.

```
python build_site.py
```

## Feature boards

Each addon links to /addons/<slug>/ideas/. When adding an addon, include its slug in functions/api/ideas.js. The board uses a Cloudflare Pages Function and D1. Production uses bazaddons-ideas and previews use bazaddons-ideas-preview. Apply new migrations with Wrangler before deploying the generated site.

Run `npx wrangler d1 migrations apply IDEAS --local`, then `npx wrangler pages dev public --port 8796`. In another terminal run `node tests/ideas.mjs`. The integration test adds local sample posts.

Posts are public immediately. Run `tools/Manage-Ideas.ps1` from the owner's Windows account to open the BazFish board, then switch addons using the dropdown. Mark complete freezes voting. Reopen resumes voting. Delete moves an idea to owner-only Trash. Restore preserves its previous status and votes unless another idea has taken the title.

The launcher signs a 90-second single-use ticket with a non-exportable Windows CNG key. Only the public key is deployed. The ticket travels in the URL fragment and is removed on load. Sign out to invalidate the current eight-hour browser session. Anyone using the unlocked Windows profile or active browser session can moderate. To move PCs, provision a new signing key, replace ownerPublicKey in the function, deploy and clear owner_sessions in D1. Protect deployment and database access separately.

Run `tools/Manage-Ideas.ps1 -LocalTest` with local Wrangler running for signed integration tests. Local tickets are bound to the local origin.

Each browser gets a random HttpOnly cookie. Clearing it loses vote history on that browser. Only hashes of voter IDs are stored. Hourly network limits allow six submission attempts and 180 vote actions. The database stores salted hourly network hashes and prunes expired limits on new activity.
