const addons = new Set(["bazbags","bazbars","bazchat","bazdps","bazfish","bazgps","bazloot",
  "bazmap","bazplates","bazquest","baztip","bazui","wow-fm"]);

const digest = async value => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,"0")).join("");
};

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
  if (request.method === "GET") {
    if (!cookie) headers.set("Set-Cookie", "baz_voter="+id+"; HttpOnly; Secure; SameSite=Lax; Path=/api/ideas; Max-Age=31536000");
    const {results} = await db.prepare(`
      SELECT i.id, title, detail, created, status, count(v.voter) AS votes,
        coalesce(max(v.voter = ?),0) AS voted
      FROM ideas i LEFT JOIN votes v ON i.id=v.idea
      WHERE i.addon=? AND status!='hidden' GROUP BY i.id ORDER BY i.id DESC
    `).bind(voter,addon).all();
    return reply(results);
  }
  if (request.method !== "POST") return error("Method not allowed.",405);
  if (!cookie) return error("Allow cookies and refresh the board to participate.",403);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type") !== "application/json") return error("Invalid request.",403);
  if (Number(request.headers.get("Content-Length") || Infinity)>8192) return error("Request too large.",413);
  const input = await request.json().catch(()=>null);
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
