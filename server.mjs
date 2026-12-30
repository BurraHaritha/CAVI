// Video Notes local server.
// Serves index.html and one API route: GET /api/transcript?url=<YouTube link>
// The route reads the video page, takes its caption track, and returns the text.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

function videoId(input) {
  let u;
  try { u = new URL(String(input || "").trim()); } catch { return null; }
  const h = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  if (h === "youtu.be") return u.pathname.split("/")[1] || null;
  if (h === "youtube.com" || h === "music.youtube.com" || h === "youtube-nocookie.com") {
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
    return m ? m[1] : null;
  }
  return null;
}

const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|#39|apos|lt|gt|nbsp);/gi, (all, e) => {
  const k = e.toLowerCase();
  if (k === "amp") return "&";
  if (k === "quot") return '"';
  if (k === "lt") return "<";
  if (k === "gt") return ">";
  if (k === "nbsp") return " ";
  if (k === "apos" || k === "39" || k === "#39") return "'";
  if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
  if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10));
  return all;
});

function pageTitle(html) {
  const m = html.match(/<title>([^<]*)<\/title>/i);
  if (!m) return "";
  return decode(m[1]).replace(/\s*-\s*YouTube\s*$/i, "").trim();
}

function captionTracks(html) {
  let i = html.indexOf('"captionTracks":');
  if (i < 0) return null;
  i = html.indexOf("[", i);
  if (i < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(i, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function pickTrack(tracks) {
  const lang = t => String(t.languageCode || "").toLowerCase();
  return tracks.find(t => lang(t).startsWith("en") && !t.kind)
    || tracks.find(t => lang(t).startsWith("en"))
    || tracks.find(t => !t.kind)
    || tracks[0];
}

async function timedText(url) {
  const res = await fetch(url, {headers: {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"}, signal: AbortSignal.timeout(25000)});
  if (!res.ok) return "";
  const raw = await res.text();
  if (!raw.trim()) return "";
  try {
    const data = JSON.parse(raw);
    if (Array.isArray(data.events)) {
      return data.events
        .filter(e => Array.isArray(e.segs))
        .map(e => e.segs.map(s => s.utf8 || "").join(""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    }
  } catch {}
  if (raw.includes("<text")) {
    const parts = [...raw.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
      .map(m => decode(m[1].replace(/<[^>]+>/g, "")));
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }
  return "";
}

// The watch page's "Show transcript" panel uses this inner API. It returns
// the whole transcript in one JSON answer and needs no login or PO token.
async function panelTranscript(id, clientVersion) {
  const inner = Buffer.concat([Buffer.from([0x0a, id.length]), Buffer.from(id), Buffer.from([0x18, 0x01])]);
  const params = Buffer.concat([Buffer.from([0xaa, 0x09, inner.length]), inner]).toString("base64");
  const body = JSON.stringify({
    context: {client: {clientName: "WEB", clientVersion: clientVersion || "2.20240826.01.00", hl: "en"}},
    panelId: "PAmodern_transcript_view",
    params,
  });
  const res = await fetch("https://www.youtube.com/youtubei/v1/get_panel?prettyPrint=false", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      "Origin": "https://www.youtube.com",
      "Referer": "https://www.youtube.com/watch?v=" + id,
      "Accept-Language": "en-US,en;q=0.9",
    },
    body,
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) return "";
  const data = await res.json().catch(() => null);
  if (!data) return "";
  const parts = [];
  (function walk(o) {
    if (!o || typeof o !== "object") return;
    if (o.transcriptSegmentViewModel && typeof o.transcriptSegmentViewModel.simpleText === "string") {
      parts.push(o.transcriptSegmentViewModel.simpleText);
      return;
    }
    if (o.transcriptSegmentRenderer && o.transcriptSegmentRenderer.snippet && Array.isArray(o.transcriptSegmentRenderer.snippet.runs)) {
      parts.push(o.transcriptSegmentRenderer.snippet.runs.map(r => r.text || "").join(""));
      return;
    }
    for (const k in o) walk(o[k]);
  })(data);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

async function getTranscript(link) {
  const id = videoId(link);
  if (!id) throw Object.assign(new Error("That is not a YouTube video link."), {status: 400});
  const page = await fetch("https://www.youtube.com/watch?v=" + encodeURIComponent(id) + "&hl=en", {
    headers: {
      "User-Agent": UA,
      "Accept-Language": "en-US,en;q=0.9",
      "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+000; SOCS=CAI",
    },
    signal: AbortSignal.timeout(25000),
  });
  if (!page.ok) throw Object.assign(new Error("YouTube did not return the video page (" + page.status + ")."), {status: 502});
  const html = await page.text();
  const title = pageTitle(html);
  if (/This video is private|Video unavailable|This video is not available/i.test(html) && !captionTracks(html)) {
    throw Object.assign(new Error("This video is not available. Check the link."), {status: 404});
  }
  const tracks = captionTracks(html);
  const clientVersion = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1];
  let text = "";
  try { text = await panelTranscript(id, clientVersion); } catch { text = ""; }
  let lang = "", auto = false;
  if (tracks && tracks.length) {
    const track = pickTrack(tracks);
    lang = track.languageCode || "";
    auto = track.kind === "asr";
    if (!text) {
      const u = new URL(track.baseUrl);
      u.searchParams.set("fmt", "json3");
      text = await timedText(u.toString());
    }
  }
  if (!text) {
    if (!tracks || !tracks.length) throw Object.assign(new Error("This video has no captions. Paste the transcript by hand."), {status: 422});
    throw Object.assign(new Error("Could not read the captions of this video. Paste the transcript by hand."), {status: 502});
  }
  return {title, transcript: text, lang, auto};
}

const server = http.createServer(async (req, res) => {
  let u;
  try {
    u = new URL(req.url || "/", "http://" + (req.headers.host || `${HOST}:${PORT}`));
  } catch {
    res.writeHead(400, {"Content-Type": "text/plain; charset=utf-8"});
    res.end("Bad request");
    return;
  }
  const json = (status, body) => {
    res.writeHead(status, {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"});
    res.end(JSON.stringify(body));
  };
  if ((req.method === "GET" || req.method === "HEAD") && u.pathname === "/healthz") {
    res.writeHead(200, {"Content-Type": "text/plain; charset=utf-8"});
    res.end(req.method === "HEAD" ? undefined : "ok");
    return;
  }
  if (req.method === "GET" && u.pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (u.pathname === "/api/transcript") {
    try {
      const out = await getTranscript(u.searchParams.get("url"));
      console.log(new Date().toISOString(), "transcript", out.transcript.length, "chars:", out.title);
      json(200, out);
    } catch (e) {
      const status = e.status || 502;
      console.log(new Date().toISOString(), "transcript error", status, e.message);
      json(status, {error: status === 400 ? e.message : (e.name === "TimeoutError" ? "YouTube took too long to answer. Try again." : e.message)});
    }
    return;
  }
  if ((req.method === "GET" || req.method === "HEAD") && (u.pathname === "/" || u.pathname === "/index.html")) {
    try {
      const html = fs.readFileSync(path.join(ROOT, "index.html"));
      res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"});
      res.end(req.method === "HEAD" ? undefined : html);
    } catch {
      res.writeHead(500, {"Content-Type": "text/plain"});
      res.end("index.html is missing. Run: npm run build");
    }
    return;
  }
  res.writeHead(404, {"Content-Type": "text/plain"});
  res.end("Not found");
});

server.on("error", (err) => {
  console.error("Server failed to start:", err.message);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => console.log(`Video Notes is listening on http://${HOST}:${PORT}/`));
