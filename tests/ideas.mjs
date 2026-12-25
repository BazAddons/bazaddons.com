// Integration test against the local Wrangler database only.
import assert from "node:assert/strict";
const base = "http://127.0.0.1:8796";
async function request(cookie, data, addon="bazfish", code=200) {
  const response = await fetch(base+"/api/ideas?addon="+addon,{
    method:data?"POST":"GET",
    headers:{"Content-Type":"application/json",Origin:base,Cookie:cookie},
    body:data ? JSON.stringify(data) : undefined
  });
  const text = await response.text();
  assert.equal(response.status,code,text.slice(0,200));
  return [response.headers.get("set-cookie")?.split(";")[0],JSON.parse(text)];
}
const [a]=await request(""),[b]=await request("");
assert.ok(a && b && a!==b);
const post={action:"suggest",title:"Remember fishing spots "+Date.now(),detail:"Let me save a favorite fishing spot for each zone."};
const [, {id}]=await request(a,post,"bazfish",201);
await request(b,post,"bazfish",409);
const vote={action:"vote",id,up:true};
await request(a,vote,"bazdps");
const row=async cookie=>(await request(cookie))[1].find(i=>i.id===id);
assert.equal((await row(a)).votes,0);
await request(a,vote);
await request(a,vote);
assert.equal((await row(b)).voted,0);
assert.equal((await row(b)).votes,1);
await request(b,vote);
assert.equal((await row(a)).votes,2);
await request(a,{...vote,up:false});
assert.equal((await row(b)).votes,1);
assert.equal((await row(b)).voted,1);
assert.equal((await row(a)).voted,0);
await request("",vote,"bazfish",403);
await request("",null,"unknown",404);
console.log("Duplicate protection, cross-board isolation, two browsers and undo passed.");
