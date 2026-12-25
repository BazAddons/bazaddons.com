const addons = new Set(["bazbags","bazbars","bazchat","bazdps","bazfish","bazgps","bazloot",
  "bazmap","bazplates","bazquest","baztip","bazui","wow-fm"]);

const digest = async value => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,"0")).join("");
};

// The matching non-exportable signing key stays in the owner's Windows profile.
const ownerPublicKey = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAzePbCcSdaIQJP1nrVhuqyqrOMXae8P0j+9oaukXJXG+I2nuUOymUhwylCuB7w4hz2zwsE882wQvKyCmXPyAmQSxTne6IXSdyoN3uCAKO8/EJZI3qOf1jcoZGqYYtQBu0UKYCNYgSuFIt2mqtYRXuEZXbkpLT/JwqSOKPuMMs7D/LGcnQv3tN+6r8oouQVQ/X8ifhaTFGwtTtEOiyL0uSLX37lSv+hHPIn5F75IBlSOIebUV1m9eEPIId3ltVK8YHoErPQmB1amOJggyXIGFHcx1YEh5XzJ72/8Xl4bo9N1nkCarNu0NrXt0Rqv8elanLLAfrKM4PtdJvJYr/VvtNsfWkO+nsxP3+jPmv41k2FZczQG3lSSL8abbVG9WHnOxRu+jdm7WG1NGgkMnjd3rXcju4YBEFWsnUNbZ1ZGkPnRRHZHDwxs7Noxf9JbZ2TW+mwib6TjuXkSoq+ZGM1f9Ca0p+Xfh7l0DkGmJam6OHsfvUfg46W56VO4nU9yWESuSRAgMBAAE=";
const bytes = b64 => Uint8Array.from(atob(b64), c=>c.charCodeAt(0));
const sessionCookie = (value,age) =>
  "__Host-baz_owner="+value+"; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age="+age;

async function signIn(db,origin,ticket) {
  if (typeof ticket!=="string") return;
  const parts = /^(\d{10})\.([a-f0-9]{32})\.([A-Za-z0-9+/]{512})$/.exec(ticket);
  if (!parts) return;
  const [,time,nonce,signature] = parts;
  const age = Date.now()/1000 - Number(time);
  if (age < -15 || age > 90) return;
  const key = await crypto.subtle.importKey("spki",bytes(ownerPublicKey),
    {name:"RSA-PSS",hash:"SHA-256"},false,["verify"]);
  const payload = new TextEncoder().encode(["ideas-owner",origin,time,nonce].join("|"));
  if (!await crypto.subtle.verify({name:"RSA-PSS",saltLength:32},key,bytes(signature),payload)) return;
  const token = crypto.randomUUID();
  await db.prepare("DELETE FROM owner_sessions WHERE expires<=unixepoch()").run();
  const issued = await db.prepare(`INSERT OR IGNORE INTO owner_sessions VALUES (?,?,unixepoch()+28800)
    RETURNING nonce`).bind(nonce,await digest(token)).first();
  if (issued) return token;
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const addon = url.searchParams.get("addon");
  const db = env.IDEAS;
  const headers = new Headers({"Cache-Control":"private, no-store", "Vary":"Cookie"});
  const reply = (body, status=200) => Response.json(body,{status,headers});
  const error = (message,status=400) => reply({error:message},status);
  if (!addons.has(addon)) return error("Unknown addon.",404);
  if (!db) return error("The board is temporarily unavailable.",503);
  const cookie = request.headers.get("Cookie")?.match(/(?:^|; *)baz_voter=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const id = cookie || crypto.randomUUID();
  const voter = await digest(id);
  const session = request.headers.get("Cookie")?.match(/(?:^|; *)__Host-baz_owner=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const token = session && await digest(session);
  const authorized = async () => token && await db.prepare(
    "SELECT 1 FROM owner_sessions WHERE token=? AND expires>unixepoch()").bind(token).first();
  if (request.method === "GET") {
    if (!cookie) headers.set("Set-Cookie", "baz_voter="+id+"; HttpOnly; Secure; SameSite=Lax; Path=/api/ideas; Max-Age=31536000");
    const owner = !!await authorized();
    if (owner) headers.set("X-Board-Owner","1");
    const {results} = await db.prepare(`
      SELECT i.id, title, detail, created, status, count(v.voter) AS votes,
        coalesce(max(v.voter = ?),0) AS voted
      FROM ideas i LEFT JOIN votes v ON i.id=v.idea
      WHERE i.addon=? AND (status!='hidden' OR ?=1) GROUP BY i.id ORDER BY i.id DESC
    `).bind(voter,addon,Number(owner)).all();
    return reply(results);
  }
  if (request.method !== "POST") return error("Method not allowed.",405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type") !== "application/json") return error("Invalid request.",403);
  if (Number(request.headers.get("Content-Length") || Infinity)>8192) return error("Request too large.",413);
  const input = await request.json().catch(()=>null);
  if (input?.action==="login") {
    const issued = await signIn(db,url.origin,input.ticket);
    if (!issued) return error("Open Manage Ideas again to get a fresh sign-in.",403);
    headers.set("Set-Cookie",sessionCookie(issued,28800));
    return reply({ok:true});
  }
  if (["complete","reopen","delete","restore","logout"].includes(input?.action)) {
    if (!await authorized()) return error("Owner sign-in required. Open Manage Ideas again.",403);
    if (input.action==="logout") {
      // Keep the used nonce until expiry so a ticket cannot be replayed after logout.
      await db.prepare("UPDATE owner_sessions SET token=NULL WHERE token=?").bind(token).run();
      headers.set("Set-Cookie",sessionCookie("",0));
      return reply({ok:true});
    }
    const {id,status,action} = input;
    const allowed = {complete:["open","planned","building"],reopen:["shipped"],
      delete:["open","planned","building","shipped"],restore:["hidden"]};
    if (!Number.isSafeInteger(id) || !allowed[action].includes(status)) return error("Invalid change.");
    const changes = {
      complete:"status='shipped'", reopen:"status='open'",
      delete:"prior_status=status,status='hidden'",
      restore:"status=coalesce(prior_status,'open'),prior_status=NULL"
    };
    const row = await db.prepare(`UPDATE OR IGNORE ideas SET ${changes[action]}
      WHERE id=? AND addon=? AND status=? RETURNING id,status`).bind(id,addon,status).first();
    if (!row) return error("Refresh the board. The idea changed or its title is already in use.",409);
    return reply(row);
  }
  if (!cookie) return error("Allow cookies and refresh the board to participate.",403);
  const voting = input?.action === "vote";
  if (!voting && input?.action !== "suggest") return error("Unknown action.");
  // A rotating network bucket limits spam even if a client clears its cookie.
  const hour = Math.floor(Date.now()/3600000);
  const salt = await db.prepare("SELECT salt FROM settings").first("salt");
  const key = await digest([salt,hour,input.action,request.headers.get("CF-Connecting-IP") || voter].join(":"));
  const uses = await db.prepare(`INSERT INTO limits_by_hour VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET uses=uses+1 RETURNING uses`).bind(key,hour+1).first("uses");
  if (uses > (voting ? 180 : 6)) return error("Hourly limit reached. Please try again later.",429);
  if (uses===1) await db.prepare("DELETE FROM limits_by_hour WHERE expires<=?").bind(hour).run();
  if (voting) {
    if (!Number.isSafeInteger(input.id) || typeof input.up !== "boolean") return error("Invalid vote.");
    const sql = input.up
      ? "INSERT OR IGNORE INTO votes (voter,idea) SELECT ?,id FROM ideas WHERE id=? AND addon=? AND status NOT IN ('hidden','shipped')"
      : "DELETE FROM votes WHERE voter=? AND idea IN (SELECT id FROM ideas WHERE id=? AND addon=? AND status NOT IN ('hidden','shipped'))";
    const [,result] = await db.batch([
      db.prepare(sql).bind(voter,input.id,addon),
      db.prepare(`SELECT count(*) AS votes, coalesce(max(voter=?),0) AS voted FROM votes WHERE idea=?`).bind(voter,input.id)
    ]);
    return reply(result.results[0]);
  }
  const title = typeof input.title==="string" ? input.title.trim().replace(/\s+/gu," ") : "";
  const detail = typeof input.detail==="string" ? input.detail.trim() : "";
  if (title.length<6 || title.length>90 || detail.length<10 || detail.length>600)
    return error("Use 6–90 characters for the title and 10–600 for the description.");
  if (/https?:\/\/|www\.|discord\.gg\//i.test(title+" "+detail)) return error("Please remove links from your suggestion.");
  const normalized = title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  if (!normalized) return error("Please give the idea a descriptive title.");
  const row = await db.prepare(`INSERT INTO ideas (addon,title,detail,normalized)
    VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`).bind(addon,title,detail,normalized).first();
  if (!row) return error("That idea already exists. Search for it and add your vote.",409);
  return reply(row,201);
}
