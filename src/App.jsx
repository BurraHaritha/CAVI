import React,{useState} from "react";
import {get,set,hash,ollama} from "./store.js";

const RULES={"Easy":"Use simple words and short examples. Explain each idea in one or two short sentences.","Medium":"Give key ideas with moderate detail. Explain each idea in two to four sentences and give one example.","Very brief":"Give at most 8 short bullet points. Cover only the most important ideas.","High standard":"Give detailed, precise notes with correct terminology. Explain each idea fully. Include the examples, numbers and steps from the transcript.","Exam ready":"Give detailed notes with definitions, key points, examples, likely questions with short answers, and a revision list."};
const PAGES=["Dashboard","New notebook","My notebooks","API key","Sign out"];
const CREDITS="Site created by Karthikeya Ayyagari and Burra Haritha.";

const glow=e=>{const b=e.target.closest("button");if(!b)return;const r=b.getBoundingClientRect();b.style.setProperty("--x",e.clientX-r.left+"px");b.style.setProperty("--y",e.clientY-r.top+"px")};

export default function App(){
  const [user,setUser]=useState(()=>get("session",null));
  const enter=u=>{set("session",u);setUser(u)};
  return <div onPointerMove={glow}>{user?<Shell key={user} user={user} leave={()=>enter(null)}/>:<Login enter={enter}/>}</div>;
}

function Login({enter}){
  const [join,setJoin]=useState(()=>!Object.keys(get("users",{})).length);
  const [name,setName]=useState(""),[pass,setPass]=useState(""),[msg,setMsg]=useState("");
  async function submit(e){
    e.preventDefault();
    const users=get("users",{}),id=name.trim().toLowerCase(),has=Object.hasOwn(users,id);
    if(!id||pass.length<6)return setMsg("Enter a username and a password of at least 6 characters.");
    if(join&&has){setJoin(false);return setMsg("You are already registered. Sign in below.")}
    const h=await hash(id+":"+pass);
    if(join){set("users",{...users,[id]:h});return enter(id)}
    if(!has)return setMsg("No account with that username. Create one first.");
    if(users[id]!==h)return setMsg("Wrong password.");
    enter(id);
  }
  return <main className="login"><form className="card page" key={String(join)} onSubmit={submit}>
    <h1 className="brand">Video Notes</h1><h2>{join?"Create account":"Sign in"}</h2>
    <label>Username<input value={name} onChange={e=>setName(e.target.value)} autoComplete="username"/></label>
    <label>Password<input type="password" value={pass} onChange={e=>setPass(e.target.value)} autoComplete={join?"new-password":"current-password"}/></label>
    <button className="primary">Submit</button>
    <p className="msg" role="status">{msg}</p>
    <button type="button" onClick={()=>{setJoin(!join);setMsg("")}}>{join?"I already have an account":"Create a new account"}</button>
  </form><p className="credits">{CREDITS}</p></main>;
}

function Shell({user,leave}){
  const [page,setPage]=useState("Dashboard");
  const [books,setBooks]=useState(()=>get("books:"+user,[]));
  const [cfg,setCfg]=useState(()=>get("cfg:"+user,{host:"https://ollama.com",key:"",model:""}));
  const [openId,setOpenId]=useState(null);
  const saveBooks=b=>{setBooks(b);set("books:"+user,b)};
  const saveCfg=c=>{setCfg(c);set("cfg:"+user,c)};
  const open=id=>{setOpenId(id);setPage("My notebooks")};
  const nav=p=><button key={p} className={page===p?"on":""} onClick={()=>setPage(p)}>{p}</button>;
  return <div className="shell">
    <aside><h1 className="brand">Video Notes</h1><nav>{PAGES.map(nav)}</nav>
      <button className={"profile"+(page==="Profile"?" on":"")} onClick={()=>setPage("Profile")}><i>{user[0].toUpperCase()}</i>{user}</button></aside>
    <main><div className="page" key={page}>
      {page==="Dashboard"&&<>
        <section className="hero"><h2>Turn videos into notes you can revise</h2><button onClick={()=>setPage("New notebook")}>Create a notebook</button></section>
        <div className="grid"><section className="card"><h3>Notebooks</h3><p className="count">{books.length}</p></section>
        <section className="card"><h3>About</h3><p>Paste a YouTube link and its transcript, choose a note level, and keep the summary as a notebook. You can also make a prompt for Gemini Notebook.</p><p className="credits">{CREDITS}</p></section></div>
        <p className="credits">{CREDITS}</p></>}
      {page==="New notebook"&&<Create cfg={cfg} add={n=>{const next=[n,...get("books:"+user,[])];saveBooks(next);setOpenId(n.id)}} done={()=>setPage("My notebooks")}/>}
      {page==="My notebooks"&&<Library books={books} openId={openId} open={open} remove={id=>saveBooks(books.filter(b=>b.id!==id))}/>}
      {page==="API key"&&<Key cfg={cfg} save={saveCfg}/>}
      {page==="Sign out"&&<section className="card"><h2>Sign out</h2><p>Your notebooks stay saved in this browser.</p><button className="primary" onClick={leave}>Sign out</button></section>}
      {page==="Profile"&&<section className="card"><h2>Profile</h2><p>Username: {user}</p><p>Notebooks: {books.length}</p><p>Model: {cfg.model||"Not chosen yet"}</p></section>}
    </div></main>
  </div>;
}

function Create({cfg,add,done}){
  const [f,setF]=useState({name:"",url:"",text:"",level:""}),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
  const bind=k=>({value:f[k],onChange:e=>setF({...f,[k]:e.target.value})});
  async function make(e){
    e.preventDefault();
    if(!cfg.model)return setMsg("Open API key and connect Ollama first.");
    if(!f.url.trim()&&!f.text.trim())return setMsg("Paste a YouTube link or the video transcript.");
    if(!f.level)return setMsg("Choose a note level.");
    setBusy(true);setMsg("");
    try{
      let text=f.text.trim(),name=f.name.trim();
      if(!text&&f.url.trim()){
        setMsg("Reading the video captions.");
        const r=await fetch("/api/transcript?url="+encodeURIComponent(f.url.trim()));
        const j=await r.json().catch(()=>({}));
        if(!r.ok)throw Error(j.error||"Could not read this YouTube video. Paste the transcript by hand.");
        text=j.transcript;if(!name)name=j.title;
        setF(v=>({...v,text:j.transcript,name:v.name.trim()||j.title}));
      }
      if(!text)throw Error("Could not read the video captions. Paste the transcript by hand.");
      setMsg("Writing notes.");
      const out=await ollama(cfg,"chat",{model:cfg.model,stream:false,options:{num_ctx:16384},messages:[{role:"system",content:"Write detailed study notes from the video transcript. "+RULES[f.level]+" Use plain text. Give each main topic a short heading and hyphen bullets under it. Keep the order of the transcript. Cover every main idea, not only a few. Define the key terms. Include the examples, numbers and steps that the transcript gives. End with a short recap. No emojis. Use only what the transcript says."},{role:"user",content:"Transcript:\n"+text.slice(0,55000)}]});
      add({id:Date.now(),name:name||"Untitled notebook",url:f.url.trim(),level:f.level,notes:out.message.content});
      done();
    }catch(x){setMsg(x.message)}finally{setBusy(false)}
  }
  return <form className="card" onSubmit={make}><h2>Create a notebook</h2>
    <label>Name<input {...bind("name")}/></label>
    <label>YouTube link<input type="url" {...bind("url")}/></label>
    <label>Transcript (filled from the link when the video has captions. You can also paste it yourself.)<textarea rows="7" {...bind("text")}/></label>
    <p>Which level of notes do you want?</p>
    <div className="row">{Object.keys(RULES).map(l=><button type="button" key={l} className={f.level===l?"on":""} aria-pressed={f.level===l} onClick={()=>setF({...f,level:l})}>{l}</button>)}</div>
    <p className="msg" role="status">{msg}</p>
    <button className="primary" disabled={busy}>{busy?"Writing notes":"Create notes"}</button>
    {busy&&<div className="bar"/>}
  </form>;
}

function Library({books,openId,open,remove}){
  const b=books.find(x=>x.id===openId);
  return <><h2>My notebooks</h2>
    {!books.length&&<p>No notebooks yet. Create your first one.</p>}
    <div className="row">{books.map(x=><button key={x.id} className={x.id===openId?"on":""} onClick={()=>open(x.id)}>{x.name}</button>)}</div>
    {b&&<Note key={b.id} b={b} remove={()=>remove(b.id)}/>}</>;
}

function Note({b,remove}){
  const [prompt,setPrompt]=useState(""),[msg,setMsg]=useState(""),[sure,setSure]=useState(false);
  const gen=()=>setPrompt(`Using the sources in this notebook, make ${b.level.toLowerCase()} notes on "${b.name}". ${RULES[b.level]} Use clear headings, cite the sources, and add no facts they do not contain.\n\n${b.url?"Video source to add: "+b.url:"Add the transcript as a source."}\n\nDraft notes to check:\n${b.notes}`);
  return <article className="card page"><h3>{b.name} ({b.level})</h3><div className="notes">{b.notes}</div>
    <div className="row"><button onClick={gen}>Generate Gemini Notebook prompt</button><button onClick={()=>sure?remove():setSure(true)}>{sure?"Confirm delete":"Delete notebook"}</button></div>
    {prompt&&<><textarea rows="9" value={prompt} onChange={e=>setPrompt(e.target.value)}/><button onClick={()=>navigator.clipboard.writeText(prompt).then(()=>setMsg("Prompt copied."),()=>setMsg("Select the text and copy it."))}>Copy prompt</button></>}
    <p className="msg" role="status">{msg}</p></article>;
}

function Key({cfg,save}){
  const [host,setHost]=useState(cfg.host),[key,setKey]=useState(cfg.key),[models,setModels]=useState([]),[msg,setMsg]=useState("");
  async function connect(e){
    e.preventDefault();setMsg("Connecting");
    const c={host:host.trim().replace(/\/+$/,""),key:key.trim(),model:cfg.model};
    try{const list=(await ollama(c,"tags")).models.map(m=>m.name);
      setModels(list);save({...c,model:list.includes(c.model)?c.model:list[0]||""});setMsg(list.length?"Saved. Choose a model.":"Connected. No models found. Pull a model in Ollama first.")}
    catch(x){setMsg(x.message)}
  }
  const opts=models.length?models:[cfg.model].filter(Boolean);
  return <><form className="card" onSubmit={connect}><h2>Ollama API key</h2>
    <label>Ollama address<input value={host} onChange={e=>setHost(e.target.value)}/></label>
    <label>Paste your key<input type="password" value={key} onChange={e=>setKey(e.target.value)} autoComplete="off"/></label>
    <button className="primary">Save key and load models</button>
    <label>Model<select value={cfg.model} disabled={!opts.length} onChange={e=>save({...cfg,model:e.target.value})}>{!opts.length&&<option value="">Connect to load models</option>}{opts.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
    <p className="msg" role="status">{msg}</p></form>
    <section className="card guide">
      <h3>How to install Ollama on your computer</h3>
      <ol>
        <li>Open <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com/download</a> in your browser.</li>
        <li>Download the installer for your system: Windows, macOS or Linux.</li>
        <li>Run the installer and open the Ollama app. The app starts a server on your computer at <code>http://localhost:11434</code>.</li>
        <li>Open a terminal and pull one model. For example, run: <code>ollama pull llama3.2</code></li>
        <li>Come back to this page. Set the Ollama address to <code>http://localhost:11434</code>.</li>
        <li>Leave the key box empty. A local Ollama server does not need a key.</li>
        <li>Click <b>Save key and load models</b>. Then choose a model.</li>
      </ol>
      <h3>How to create an Ollama API key (cloud, no install)</h3>
      <ol>
        <li>Open <a href="https://ollama.com/signin" target="_blank" rel="noreferrer">ollama.com/signin</a> and sign in. Create an account if you do not have one.</li>
        <li>Open <a href="https://ollama.com/settings/keys" target="_blank" rel="noreferrer">ollama.com/settings/keys</a>.</li>
        <li>Click the button to create a new API key.</li>
        <li>Give the key a name, for example "Video Notes".</li>
        <li>Copy the key. You will not see it again after you close the box.</li>
        <li>Come back to this page. Set the Ollama address to <code>https://ollama.com</code>.</li>
        <li>Paste the key in the key box. Click <b>Save key and load models</b>. Then choose a model.</li>
      </ol>
      <p className="warn" role="note">Do not expose your API key anywhere. Never share it, post it in chat, put it in a screenshot or add it to code. Anyone with your key can use your Ollama account and your credits.</p>
    </section></>;
}
