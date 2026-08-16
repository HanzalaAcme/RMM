import { spawnSync } from "node:child_process";

const mode = String(process.argv[2] || "").trim().toLowerCase();
const apply = process.argv.includes("--apply");

const modes = {
  empty: {
    summary: "Clear workflow data and keep only tenant, roles, providers, model registry, and AI question bank.",
    command: ["node", ["--no-warnings", "scripts/reset-testing-state.js"]]
  },
  testing: {
    summary: "Reset to a clean test workspace with Admin, 1 DM, 2 Sales users, and 3 Recruiters.",
    command: ["node", ["--no-warnings", "scripts/reset-testing-state.js"]]
  },
  demo: {
    summary: "Refresh demo data for presentation and visual smoke testing.",
    command: ["node", ["--no-warnings", "scripts/reset-demo-data.js"]]
  },
  production: {
    summary: "Do not seed records. Use migrations plus real tenant/user/client data only.",
    command: null
  }
};

function printUsage() {
  console.log("Usage: npm run seed:mode -- <empty|testing|demo|production> [--apply]");
  console.log(JSON.stringify(Object.fromEntries(Object.entries(modes).map(([key, value]) => [key, value.summary])), null, 2));
}

if (!modes[mode]) {
  printUsage();
  process.exit(mode ? 1 : 0);
}

const selected = modes[mode];
console.log(JSON.stringify({
  mode,
  apply,
  summary: selected.summary,
  command: selected.command ? [selected.command[0], ...selected.command[1]].join(" ") : "No data mutation for production mode",
  safeguards: [
    "A backup is created by reset scripts before destructive testing/demo changes.",
    "Production mode never creates sample clients, candidates, requisitions, submissions, interviews, or invoices.",
    "Testing mode is intended for end-to-end DM -> Sales -> Recruiter -> Sales -> Client -> Finance validation."
  ]
}, null, 2));

if (!apply) {
  console.log("Dry run only. Add --apply to execute this seed mode.");
  process.exit(0);
}

if (!selected.command) {
  console.log("Production mode selected. No seed command was executed.");
  process.exit(0);
}

const [cmd, args] = selected.command;
const result = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
process.exit(result.status || 0);
