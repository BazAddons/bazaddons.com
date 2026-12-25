(() => {
  const $ = id => document.getElementById(id);
  const board = $("ideas"), form = $("compose"), list = $("suggestions");
  const endpoint = "/api/ideas?addon=" + board.dataset.addon;
  const labels = {open:"Open",planned:"Planned",building:"In progress",shipped:"Completed",hidden:"Deleted"};
  const dates = new Intl.DateTimeFormat("en", {month:"short",day:"numeric",year:"numeric"});
  const ticket = location.hash.startsWith("#owner=") ? location.hash.slice(7) : null;
  if (ticket) history.replaceState(null,"",location.pathname+location.search);
  let owner = false, trash = false;
  const toolbar = document.createElement("div");
  $("notice").before(toolbar);
  let ideas = [], busy = false;
  const element = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  async function api(data) {
    const response = await fetch(endpoint, {
      cache:"no-store", signal:AbortSignal.timeout(12000),
      ...(data ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)} : {})
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Please try again.");
    if (!data) owner = response.headers.get("X-Board-Owner")==="1";
    return result;
  }
  function message(err) {
    return err instanceof TypeError || err instanceof SyntaxError || err.name==="TimeoutError"
      ? "Could not reach the board. Refresh and try again." : err.message;
  }
  function voteLabel(button, idea) {
    const action = idea.voted ? "Remove vote for " : "Upvote ";
    button.setAttribute("aria-label",action+idea.title+", "+idea.votes+(idea.votes===1?" vote":" votes"));
    button.setAttribute("aria-pressed",!!idea.voted);
    button.title = idea.voted ? "Remove vote" : "Upvote";
    button.textContent = idea.votes;
  }
  function control(label,run,danger=false) {
    const button = element("button",label,danger?"danger":"");
    button.type = "button";
    button.onclick = async () => {
      if (busy) return;
      busy = button.disabled = true;
      $("notice").textContent = "";
      try { await run(); }
      catch (err) {
        $("notice").textContent = message(err);
        $("notice").scrollIntoView({block:"nearest"});
      } finally { busy = button.disabled = false; }
    };
    return button;
  }
  function actions(idea) {
    const bar = element("div",null,"owner-actions");
    const change = action => async () => {
      if (action==="delete" && !confirm('Move “'+idea.title+'” to Trash? It will disappear from the public board.')) return;
      Object.assign(idea,await api({action,id:idea.id,status:idea.status}));
      render();
    };
    if (trash) bar.append(control("Restore",change("restore")));
    else bar.append(idea.status==="shipped" ? control("Reopen",change("reopen"))
      : control("Mark complete",change("complete")), control("Delete",change("delete"),true));
    return bar;
  }
  function card(idea) {
    const item = element("article",null,"idea");
    const shipped = idea.status==="shipped" || trash;
    const vote = element(shipped?"span":"button",idea.votes,"upvote");
    if (!shipped) {
      voteLabel(vote,idea);
      vote.onclick = async () => {
        if (busy) return;
        busy = true;
        vote.disabled = true;
        $("notice").textContent = "";
        try {
          Object.assign(idea,await api({action:"vote",id:idea.id,up:!idea.voted}));
          render();
          $("idea-"+idea.id)?.querySelector("button")?.focus({preventScroll:true});
        } catch (err) { $("notice").textContent = message(err); }
        finally { busy = false; vote.disabled = false; }
      };
    } else vote.title = "Final votes";
    item.id = "idea-"+idea.id;
    const body = element("div"), date = new Date(idea.created*1000);
    const stamp = element("time",dates.format(date));
    stamp.dateTime = date.toISOString();
    body.append(element("h3",idea.title),element("p",idea.detail),stamp,
      element("span",labels[idea.status],idea.status==="open"?"pill":"pill pill-forever"));
    if (owner) body.append(actions(idea));
    item.append(vote,body);
    return item;
  }
  function render() {
    toolbar.replaceChildren();
    if (!owner) trash = false;
    else {
      toolbar.className = "owner-actions owner-bar";
      toolbar.append(element("strong",trash?"Trash":"Owner"),
        control(trash?"Back to ideas":"Trash ("+ideas.filter(i=>i.status==="hidden").length+")",()=>{
          trash = !trash;
          $("search").value = "";
          render();
        }),
        control("Sign out",async ()=>{
          await api({action:"logout"});
          location.reload();
        }));
    }
    const term = $("search").value.trim().toLowerCase();
    const rows = ideas.filter(i=>(i.status==="hidden")===trash && (i.title+" "+i.detail).toLowerCase().includes(term));
    if ($("sort").value==="top") rows.sort((a,b)=>b.votes-a.votes || b.id-a.id);
    $("total").textContent = rows.length;
    list.replaceChildren(...rows.map(card));
    if (rows.length) return;
    const empty = element("div",null,"board-empty");
    if (trash) { empty.textContent = term?"No matching deleted ideas":"Trash is empty"; list.append(empty); return; }
    const gem = element("img");
    gem.src = "/assets/gem.png";
    gem.alt = "";
    empty.append(gem,element("strong",term?"No matching ideas":"Be the first to suggest a feature"),
      element("p",term?"Try another keyword or suggest a new feature.":"What would make "+board.dataset.name+" better for you?"));
    list.append(empty);
  }
  async function load() {
    ideas = await api();
    render();
    $("post").disabled = false;
  }
  $("switch").onchange = e => location.assign(e.target.value);
  $("search").oninput = $("sort").onchange = () => { if (!$("post").disabled) render(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    $("post").disabled = true;
    $("feedback").textContent = "Posting…";
    try {
      const {id} = await api({action:"suggest",title:$("title").value,detail:$("detail").value});
      trash = false;
      form.reset();
      $("sort").value = "new";
      $("search").value = "";
      $("feedback").textContent = "Your idea is on the board.";
      await load();
      $("idea-"+id)?.scrollIntoView({block:"center"});
    } catch (err) { $("feedback").textContent = message(err); }
    finally { busy = false; $("post").disabled = false; }
  };
  async function start() {
    if (ticket) {
      try { await api({action:"login",ticket}); }
      catch (err) { $("notice").textContent = message(err); }
    }
    await load();
  }
  start().catch(err=>{list.textContent = message(err);});
})();
