// Demo day in ONE command. From the project folder (the one with backend/ and frontend/):
//
//   node start-demo.js                 check, install if needed, start the app (the data is kept)
//   node start-demo.js --reset         same, but first put the demo data back to its starting state
//
// What it does, in order:
//   1. checks Node.js and backend/.env (MONGODB_URI must be set)
//   2. installs packages in backend/ and frontend/, only if they are missing or out of date
//   3. only with --reset: runs `npm run seed:all -- --reset` (fresh demo data and logins in the
//      shared database). Without it, everything made in the app stays as it is.
//   4. starts the backend and the frontend together. Press Ctrl+C once to stop both.
//
// It never commits, pushes or changes any file in the project.
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const BACKEND = path.join(ROOT, "backend");
const FRONTEND = path.join(ROOT, "frontend");
// --keep-data was the old way to skip the reset. Keeping the data is now the default, so the
// flag is still accepted but changes nothing.
const RESET = process.argv.includes("--reset");
const isWindows = process.platform === "win32";

function stop(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function step(text) {
  console.log(`\n=== ${text}`);
}

// `npm` needs a shell on Windows (it is npm.cmd there). The shell gets one command line; the
// arguments are fixed words from this file, never user input.
const npmCommand = (args) => (isWindows ? [`npm ${args.join(" ")}`, [], { shell: true }] : ["npm", args, {}]);

// Runs a command and waits for it.
function run(command, args, cwd) {
  const [cmd, cmdArgs, options] = command === "npm" ? npmCommand(args) : [command, args, {}];
  const result = spawnSync(cmd, cmdArgs, { cwd, stdio: "inherit", ...options });
  if (result.status !== 0) stop(`"${command} ${args.join(" ")}" failed in ${path.basename(cwd)}/ (see above).`);
}

// Reads one KEY=value line from a .env file (without loading any package).
function readEnv(file, key) {
  if (!fs.existsSync(file)) return undefined;
  const match = fs.readFileSync(file, "utf8").match(new RegExp(`^\\s*${key}\\s*=\\s*(.*)\\s*$`, "m"));
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : undefined;
}

// ---------------------------------------------------------------------------
// 1. Checks
// ---------------------------------------------------------------------------
step("1. Checking Node.js and backend/.env");

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 20) stop(`Node.js ${process.versions.node} is too old. Install Node.js 20 or newer from nodejs.org.`);
console.log(`Node.js ${process.versions.node} ✔`);

const envFile = path.join(BACKEND, ".env");
if (!fs.existsSync(envFile)) {
  stop("backend/.env is missing. Copy backend/.env.example to backend/.env and paste in the team's MONGODB_URI.");
}
const mongoUri = readEnv(envFile, "MONGODB_URI");
if (!mongoUri) stop("MONGODB_URI is empty in backend/.env. Paste in the team's MongoDB connection string.");
console.log(`MONGODB_URI is set (${mongoUri.split("@").pop().split("/")[0]}) ✔`);

const port = readEnv(envFile, "PORT") || "1024";
const clientUrl = readEnv(envFile, "CLIENT_URL") || "http://localhost:5173";
if (!clientUrl.split(",").map((u) => u.trim()).includes("http://localhost:5173")) {
  stop(`CLIENT_URL in backend/.env is "${clientUrl}". Set it to http://localhost:5173 (or leave it empty), or the website can't log in.`);
}
console.log(`Backend will run on port ${port} ✔`);

// ---------------------------------------------------------------------------
// 2. Packages
// ---------------------------------------------------------------------------
step("2. Packages");

// Installed and up to date = node_modules/.package-lock.json is newer than package-lock.json.
function needsInstall(folder) {
  const installed = path.join(folder, "node_modules", ".package-lock.json");
  if (!fs.existsSync(installed)) return true;
  return fs.statSync(path.join(folder, "package-lock.json")).mtimeMs > fs.statSync(installed).mtimeMs;
}

for (const folder of [BACKEND, FRONTEND]) {
  const name = path.basename(folder);
  if (needsInstall(folder)) {
    console.log(`Installing ${name} packages (exactly the versions in package-lock.json)…`);
    run("npm", ["ci", "--no-audit", "--no-fund"], folder);
  } else {
    console.log(`${name} packages are up to date ✔`);
  }
}

// ---------------------------------------------------------------------------
// 3. Demo data
// ---------------------------------------------------------------------------
if (RESET) {
  step("3. Resetting the demo data (npm run seed:all -- --reset)");
  run("npm", ["run", "seed:all", "--", "--reset"], BACKEND);
} else {
  step("3. Demo data: kept as it is (add --reset for a fresh start)");
}

// ---------------------------------------------------------------------------
// 4. Start both servers
// ---------------------------------------------------------------------------
step("4. Starting the backend and the frontend (Ctrl+C stops both)");

const children = [];
let stopping = false;

function start(name, args, cwd, env) {
  const [cmd, cmdArgs, options] = npmCommand(args);
  const child = spawn(cmd, cmdArgs, { cwd, env: { ...process.env, ...env }, ...options });
  const prefix = (line) => `[${name}] ${line}`;
  for (const stream of [child.stdout, child.stderr]) {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) console.log(prefix(line));
    });
  }
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`\n✖ The ${name} stopped (exit code ${code}). Stopping the other one too.`);
    stopAll(1);
  });
  children.push(child);
}

// Stops both servers, including their child processes (on Windows that needs taskkill).
function stopAll(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

start("backend", ["start"], BACKEND);
// The website must call the backend on the same port, whatever frontend/.env says.
start("frontend", ["run", "dev"], FRONTEND, { VITE_API_URL: `http://localhost:${port}` });

setTimeout(() => {
  if (stopping) return;
  console.log("\n✔ Open http://localhost:5173 in the browser.");
  console.log("  Logins: e.g. hope.orphanage@example.com, food.donor@example.com, admin@example.com");
  console.log("  (full list: run `npm run seed:all` in backend/). Password: password123, unless SEED_USER_PASSWORD is set.");
  console.log("  Press Ctrl+C here to stop.\n");
}, 4000);
