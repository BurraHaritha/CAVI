export const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
export const set=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
export const hash=async t=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t)))].map(b=>b.toString(16).padStart(2,"0")).join("");
export async function ollama(cfg,path,body){
  let r;
  try{r=await fetch(cfg.host+"/api/"+path,{method:body?"POST":"GET",headers:{...(cfg.key&&{Authorization:"Bearer "+cfg.key}),...(body&&{"Content-Type":"application/json"})},body:body&&JSON.stringify(body)})}
  catch{throw Error("The browser could not reach Ollama. Try http://localhost:11434 as the address.")}
  if(!r.ok)throw Error("Ollama returned error "+r.status+". Check your key and model.");
  return r.json();
}
