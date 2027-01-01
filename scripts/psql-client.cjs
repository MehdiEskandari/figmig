"use strict";

const { spawnSync } = require("node:child_process");

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function psqlCandidates(env = process.env) {
  return unique([
    env.FIGMA_QUAL_PSQL_BIN,
    env.FIGMA_SOAK_PSQL_BIN,
    env.PSQL_BIN,
    "psql",
    "/opt/homebrew/opt/libpq/bin/psql",
    "/usr/local/opt/libpq/bin/psql",
    "/usr/bin/psql",
  ].map((value) => String(value || "").trim()));
}

function resolvePsqlBinary(env = process.env, probe = null) {
  const canRun = typeof probe === "function"
    ? probe
    : (candidate) => {
      const result = spawnSync(candidate, ["--version"], {
        env,
        stdio: "ignore",
        timeout: 5_000,
      });
      return !result.error && result.status === 0;
    };
  return psqlCandidates(env).find((candidate) => canRun(candidate)) || null;
}

module.exports = {
  psqlCandidates,
  resolvePsqlBinary,
};
