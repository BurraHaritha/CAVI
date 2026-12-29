import {build} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
const r=await build({entryPoints:["src/main.jsx"],bundle:true,minify:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const css=readFileSync("src/styles.css","utf8");
const js=r.outputFiles[0].text.replace(/<\/script/g,"<\\/script");
writeFileSync("index.html",`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Video Notes</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
