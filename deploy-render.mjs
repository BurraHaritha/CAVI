import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const API_BASE = "https://api.render.com/v1";
const BUILD_COMMAND = "npm ci && npm run build";
const START_COMMAND = "npm start";
const HEALTH_CHECK_PATH = "/healthz";

function loadDotEnv(filePath = ".env") {
  const abs = resolve(filePath);
  if (!existsSync(abs)) return;
  for (const rawLine of readFileSync(abs, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--validate-blueprint") out.validateBlueprint = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a.startsWith("--") && i + 1 < argv.length) {
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}

function tryGit(cmd) {
  try {
    return execSync(cmd, {
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

function normalizeRepoUrl(url) {
  if (!url) return "";
  const sshMatch = url.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
  if (sshMatch) {
    return `https://${sshMatch[1]}/${sshMatch[2]}`;
  }
  return url.replace(/\.git$/, "");
}

async function apiRequest(apiKey, path, options = {}) {
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${apiKey}`,
    ...options.headers,
  };
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON response
  }
  if (!res.ok) {
    const detail = json ? JSON.stringify(json, null, 2) : text;
    throw new Error(`Render API ${res.status} on ${path}:\n${detail}`);
  }
  return json;
}

async function resolveOwnerId(apiKey, explicitOwnerId) {
  if (explicitOwnerId) return explicitOwnerId;
  const owners = await apiRequest(apiKey, "/owners?limit=20");
  if (!Array.isArray(owners) || owners.length === 0) {
    throw new Error("No Render owners/workspaces found for this API key.");
  }
  if (owners.length === 1) {
    return owners[0].owner.id;
  }
  const list = owners
    .map((o) => `  - ${o.owner.id} (${o.owner.name}, ${o.owner.type})`)
    .join("\n");
  throw new Error(
    `Multiple Render workspaces found. Set RENDER_OWNER_ID or pass --owner <id>:\n${list}`
  );
}

async function findExistingService(apiKey, name, ownerId) {
  const params = new URLSearchParams({ name, ownerId, limit: "20" });
  const items = await apiRequest(apiKey, `/services?${params.toString()}`);
  if (!Array.isArray(items)) return null;
  const match = items.find((i) => i?.service?.name === name);
  return match ? match.service : null;
}

function printHelp() {
  console.log(`Usage: node deploy-render.mjs [options]

Environment variables (can be placed in a local .env file):
  RENDER_API_KEY       Required (except with --dry-run)
  RENDER_REPO_URL      GitHub/GitLab/Bitbucket URL (auto-detected from git origin)
  RENDER_BRANCH        Git branch (auto-detected from git, default: main)
  RENDER_OWNER_ID      Render workspace ID (auto-detected if only one exists)
  RENDER_SERVICE_NAME  Service name (default: video-notes)
  RENDER_PLAN          Render plan (default: free)
  RENDER_REGION        Optional Render region (e.g. oregon, singapore)

Options:
  --repo <url>         Override RENDER_REPO_URL
  --branch <name>      Override RENDER_BRANCH
  --owner <id>         Override RENDER_OWNER_ID
  --name <name>        Override RENDER_SERVICE_NAME
  --plan <plan>        Override RENDER_PLAN
  --region <region>    Override RENDER_REGION
  --validate-blueprint Validate render.yaml with Render API and exit
  --dry-run            Print the resolved config and API payload without calling Render
  -h, --help           Show this help message`);
}

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const apiKey = process.env.RENDER_API_KEY?.trim() || "";
  const serviceName =
    args.name || process.env.RENDER_SERVICE_NAME?.trim() || "video-notes";
  const plan = args.plan || process.env.RENDER_PLAN?.trim() || "free";
  const region = args.region || process.env.RENDER_REGION?.trim() || "";
  const branch =
    args.branch ||
    process.env.RENDER_BRANCH?.trim() ||
    tryGit("git rev-parse --abbrev-ref HEAD") ||
    "main";
  const repoUrl = normalizeRepoUrl(
    args.repo ||
    process.env.RENDER_REPO_URL?.trim() ||
    tryGit("git config --get remote.origin.url")
  );
  const explicitOwnerId = args.owner || process.env.RENDER_OWNER_ID?.trim() || "";

  if (!apiKey && !args.dryRun) {
    throw new Error(
      "Missing RENDER_API_KEY. Set it in your shell or in a local .env file (see .env.example)."
    );
  }

  if (args.validateBlueprint) {
    const ownerId = await resolveOwnerId(apiKey, explicitOwnerId);
    const yamlContent = readFileSync(resolve("render.yaml"));
    const form = new FormData();
    form.append("ownerId", ownerId);
    form.append(
      "file",
      new Blob([yamlContent], { type: "application/x-yaml" }),
      "render.yaml"
    );
    const result = await apiRequest(apiKey, "/blueprints/validate", {
      method: "POST",
      body: form,
    });
    console.log("Blueprint validation response:");
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const serviceDetails = {
    runtime: "node",
    plan,
    healthCheckPath: HEALTH_CHECK_PATH,
    envSpecificDetails: {
      buildCommand: BUILD_COMMAND,
      startCommand: START_COMMAND,
    },
  };
  if (region) serviceDetails.region = region;

  const payload = {
    type: "web_service",
    name: serviceName,
    ownerId: explicitOwnerId || "<auto-detected-from-/v1/owners>",
    repo: repoUrl || "<REQUIRED: git repo URL>",
    branch,
    envVars: [{ key: "NODE_ENV", value: "production" }],
    serviceDetails,
  };

  if (args.dryRun) {
    console.log("Dry run - no API request sent.");
    console.log("POST /v1/services payload:");
    console.log(JSON.stringify(payload, null, 2));
    if (!repoUrl) {
      console.log(
        "\nNote: No Git remote detected. Render requires a GitHub/GitLab/Bitbucket repo URL."
      );
    }
    return;
  }

  const ownerId = await resolveOwnerId(apiKey, explicitOwnerId);
  const existing = await findExistingService(apiKey, serviceName, ownerId);

  if (existing) {
    console.log(`Found existing service: ${existing.name} (${existing.id})`);
    if (existing.type === "web_service") {
      console.log("Syncing buildCommand, startCommand, and healthCheckPath...");
      await apiRequest(apiKey, `/services/${existing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceDetails: {
            healthCheckPath: HEALTH_CHECK_PATH,
            envSpecificDetails: {
              buildCommand: BUILD_COMMAND,
              startCommand: START_COMMAND,
            },
          },
        }),
      });
    }
    const deploy = await apiRequest(
      apiKey,
      `/services/${existing.id}/deploys`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearCache: "clear" }),
      }
    );
    console.log(`Deploy triggered (cache cleared): ${deploy.id} (status: ${deploy.status})`);
    if (existing.dashboardUrl) console.log(`Dashboard: ${existing.dashboardUrl}`);
    if (existing.serviceDetails?.url) {
      console.log(`Live URL:  ${existing.serviceDetails.url}`);
    }
    return;
  }

  if (!repoUrl) {
    throw new Error(
      "Render requires a Git repository URL (GitHub/GitLab/Bitbucket) to create a web service.\n" +
      "Push this folder to a Git repository, then run:\n" +
      "  node deploy-render.mjs --repo https://github.com/<user>/<repo>"
    );
  }

  payload.ownerId = ownerId;
  payload.repo = repoUrl;

  console.log(
    `Creating Render Node web service "${serviceName}" from ${repoUrl} (${branch})...`
  );
  const created = await apiRequest(apiKey, "/services", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const service = created?.service ?? created;
  console.log(`Service created: ${service.name} (${service.id})`);
  if (created?.deployId) console.log(`Deploy ID: ${created.deployId}`);
  if (service?.dashboardUrl) console.log(`Dashboard: ${service.dashboardUrl}`);
  if (service?.serviceDetails?.url) {
    console.log(`Live URL:  ${service.serviceDetails.url}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
