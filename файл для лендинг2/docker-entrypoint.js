const fs = require("fs");
const { spawn } = require("child_process");

fs.mkdirSync("/app/data", { recursive: true });
fs.mkdirSync("/app/uploads", { recursive: true });

try {
  fs.unlinkSync("/app/data/server.lock");
} catch {
  /* lock may be absent */
}

const child = spawn(process.execPath, ["server.js"], { stdio: "inherit" });

function shutdown(signal) {
  if (!child.killed) child.kill(signal);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

child.on("exit", (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code ?? 1);
});
