(() => {
  const $ = id => document.getElementById(id);
  const board = $("ideas"), form = $("compose"), list = $("suggestions");
  const endpoint = "/api/ideas?addon=" + board.dataset.addon;
  const labels = {open:"Open",planned:"Planned",building:"In progress",shipped:"Shipped"};
  const dates = new Intl.DateTimeFormat("en", {month:"short",day:"numeric",year:"numeric"});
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
  function card(idea) {
    const item = element("article",null,"idea");
    const shipped = idea.status==="shipped";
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
    item.append(vote,body);
    return item;
  }
  function render() {
    const term = $("search").value.trim().toLowerCase();
    const rows = ideas.filter(i=>(i.title+" "+i.detail).toLowerCase().includes(term));
    if ($("sort").value==="top") rows.sort((a,b)=>b.votes-a.votes || b.id-a.id);
    $("total").textContent = rows.length;
    list.replaceChildren(...rows.map(card));
    if (rows.length) return;
    const empty = element("div",null,"board-empty");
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
      form.reset();
      $("sort").value = "new";
      $("search").value = "";
      $("feedback").textContent = "Your idea is on the board.";
      await load();
      $("idea-"+id)?.scrollIntoView({block:"center"});
    } catch (err) { $("feedback").textContent = message(err); }
    finally { busy = false; $("post").disabled = false; }
  };
  load().catch(err=>{list.textContent = message(err);});
})();
