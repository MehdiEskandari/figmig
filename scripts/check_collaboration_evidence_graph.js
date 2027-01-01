#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_ROOT = "trash/collaboration-audit/completion-audit.json";
const DEFAULT_OUTPUT = "trash/collaboration-audit/evidence-graph-audit.json";
const REFERENCE_KEY = /(?:artifact|evidence|implementation|migration|adapter|script|runbook|template|manifest|result|screenshot|source|path|summary)/i;
const FILE_SUFFIX = /\.(?:json|png|jpe?g|webp|md|rs|js|mjs|cjs|sql|html|css|txt|log|eml|fig|wasm|svg|mp4)$/i;
const HASH = /^[a-f0-9]{64}$/i;

function unique(values) {
  return [...new Set(values)];
}

function withinDirectory(candidate, directory) {
  const relative = path.relative(directory, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== "..");
}

function portablePath(repoRoot, file) {
  const relative = path.relative(repoRoot, file);
  return relative && !relative.startsWith("..") ? relative.replaceAll(path.sep, "/") : relative;
}

function isTemplateArtifact(file) {
  return /\.example\.json$/i.test(file);
}

function isExternalConfigurationArtifact(file) {
  return /config\/collaboration-production-(?:qualification|evidence)(?:\.example)?\.json$/i
    .test(file.replaceAll(path.sep, "/"));
}

function looksLikeReference(value, key, sourceFile, repoRoot) {
  if (!REFERENCE_KEY.test(key) || typeof value !== "string") return false;
  const candidate = value.trim();
  if (!candidate || /[\r\n\0]/.test(candidate) || /^https?:\/\//i.test(candidate)) return false;
  if (/\s/.test(candidate)) return false;
  if (/^\d+(?:\/\d+)+$/.test(candidate) || /dir$/i.test(key)) return false;
  if (FILE_SUFFIX.test(candidate) || path.isAbsolute(candidate) || candidate.startsWith(".")) return true;
  if (candidate.includes("/")) return true;
  return fs.existsSync(path.resolve(path.dirname(sourceFile), candidate))
    || fs.existsSync(path.resolve(repoRoot, candidate));
}

function resolveReference(repoRoot, sourceFile, reference) {
  const candidates = path.isAbsolute(reference)
    ? [path.normalize(reference)]
    : unique([
      path.resolve(path.dirname(sourceFile), reference),
      path.resolve(repoRoot, reference),
    ]);
  return {
    candidates,
    file: candidates.find((candidate) => fs.existsSync(candidate)) || null,
  };
}

function fileSha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function imageMetadata(file) {
  if (!/\.(?:png|jpe?g)$/i.test(file)) return null;
  const bytes = fs.readFileSync(file);
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(pngSignature)) {
    return {
      valid: true,
      format: "png",
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = bytes.readUInt16BE(offset + 2);
      if (length < 2 || offset + 2 + length > bytes.length) break;
      const isStartOfFrame = [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
        0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
      ].includes(marker);
      if (isStartOfFrame && length >= 7) {
        return {
          valid: true,
          format: "jpeg",
          width: bytes.readUInt16BE(offset + 7),
          height: bytes.readUInt16BE(offset + 5),
        };
      }
      offset += 2 + length;
    }
    return { valid: true, format: "jpeg", width: null, height: null };
  }
  return { valid: false, reason: "unrecognized-image-signature" };
}

function auditEvidenceGraph(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  const rootInputs = options.roots?.length ? options.roots : [DEFAULT_ROOT];
  const roots = rootInputs.map((root) => path.resolve(repoRoot, root));
  const outputPath = path.resolve(repoRoot, options.outputPath || DEFAULT_OUTPUT);
  const visited = new Set();
  const visiting = new Set();
  const edges = [];
  const missingReferences = [];
  const templatePlaceholders = [];
  const configuredExternalReferences = [];
  const invalidArtifacts = [];
  const outsideRepository = [];
  const mediaFormatMismatches = [];
  const cycles = [];
  const integrityChecks = [];
  const jsonArtifacts = new Set();
  const directories = new Set();

  function addIntegrityCheck(check) {
    const signature = JSON.stringify(check);
    if (!integrityChecks.some((entry) => JSON.stringify(entry) === signature)) {
      integrityChecks.push(check);
    }
  }

  function checkObjectIntegrity(node, sourceFile) {
    const hashPairs = [
      ["evidenceRef", "evidenceSha256"],
      ["path", "sha256"],
      ["artifact", "sha256"],
    ];
    for (const [referenceKey, hashKey] of hashPairs) {
      const reference = node?.[referenceKey];
      const expected = node?.[hashKey];
      if (typeof reference !== "string" || typeof expected !== "string" || !HASH.test(expected)) continue;
      const resolved = resolveReference(repoRoot, sourceFile, reference);
      if (!resolved.file || !withinDirectory(resolved.file, repoRoot) || !fs.statSync(resolved.file).isFile()) continue;
      const actual = fileSha256(resolved.file);
      addIntegrityCheck({
        type: "sha256",
        declaration: `${referenceKey}+${hashKey}`,
        source: portablePath(repoRoot, sourceFile),
        artifact: portablePath(repoRoot, resolved.file),
        passed: actual === expected.toLowerCase(),
      });
    }

    if (
      typeof node?.path === "string"
      && Number.isInteger(node.width)
      && Number.isInteger(node.height)
    ) {
      const resolved = resolveReference(repoRoot, sourceFile, node.path);
      if (resolved.file && withinDirectory(resolved.file, repoRoot) && fs.statSync(resolved.file).isFile()) {
        const metadata = imageMetadata(resolved.file);
        if (metadata?.valid && Number.isInteger(metadata.width) && Number.isInteger(metadata.height)) {
          addIntegrityCheck({
            type: "image-dimensions",
            source: portablePath(repoRoot, sourceFile),
            artifact: portablePath(repoRoot, resolved.file),
            expected: { width: node.width, height: node.height },
            actual: { width: metadata.width, height: metadata.height },
            passed: metadata.width === node.width && metadata.height === node.height,
          });
        }
      }
    }
  }

  function visit(file) {
    const normalized = path.normalize(file);
    if (visited.has(normalized)) return;
    if (visiting.has(normalized)) {
      cycles.push(portablePath(repoRoot, normalized));
      return;
    }
    visiting.add(normalized);

    let stat;
    try {
      stat = fs.statSync(normalized);
    } catch (error) {
      invalidArtifacts.push({ artifact: portablePath(repoRoot, normalized), reason: error.code || "unreadable" });
      visiting.delete(normalized);
      visited.add(normalized);
      return;
    }

    if (!withinDirectory(normalized, repoRoot)) {
      outsideRepository.push({ artifact: portablePath(repoRoot, normalized), reason: "outside-repository" });
      visiting.delete(normalized);
      visited.add(normalized);
      return;
    }
    if (stat.isDirectory()) {
      directories.add(normalized);
      visiting.delete(normalized);
      visited.add(normalized);
      return;
    }
    if (!stat.isFile()) {
      invalidArtifacts.push({ artifact: portablePath(repoRoot, normalized), reason: "not-a-file" });
      visiting.delete(normalized);
      visited.add(normalized);
      return;
    }
    if (stat.size === 0) {
      invalidArtifacts.push({ artifact: portablePath(repoRoot, normalized), reason: "empty-file" });
    }

    const metadata = imageMetadata(normalized);
    if (metadata && !metadata.valid) {
      invalidArtifacts.push({ artifact: portablePath(repoRoot, normalized), reason: metadata.reason });
    } else if (metadata?.valid) {
      const extensionFormat = /\.png$/i.test(normalized)
        ? "png"
        : /\.jpe?g$/i.test(normalized) ? "jpeg" : null;
      if (extensionFormat && extensionFormat !== metadata.format) {
        mediaFormatMismatches.push({
          artifact: portablePath(repoRoot, normalized),
          filenameFormat: extensionFormat,
          byteFormat: metadata.format,
        });
      }
    }

    if (/\.json$/i.test(normalized)) {
      jsonArtifacts.add(normalized);
      let document;
      try {
        document = JSON.parse(fs.readFileSync(normalized, "utf8"));
      } catch {
        invalidArtifacts.push({ artifact: portablePath(repoRoot, normalized), reason: "invalid-json" });
        document = null;
      }

      // The generated graph report contains historical edge rows. Following
      // those rows would turn the report itself into a second source of truth.
      if (document && path.resolve(normalized) !== outputPath) {
        function walk(node, key = "") {
          if (Array.isArray(node)) {
            for (const item of node) walk(item, key);
            return;
          }
          if (node && typeof node === "object") {
            checkObjectIntegrity(node, normalized);
            for (const [childKey, child] of Object.entries(node)) walk(child, childKey);
            return;
          }
          if (!looksLikeReference(node, key, normalized, repoRoot)) return;
          const reference = node.trim();
          const resolved = resolveReference(repoRoot, normalized, reference);
          const edge = {
            source: portablePath(repoRoot, normalized),
            key,
            reference,
            artifact: resolved.file ? portablePath(repoRoot, resolved.file) : null,
          };
          edges.push(edge);
          if (!resolved.file) {
            const failure = { source: edge.source, key, reference };
            if (isTemplateArtifact(normalized)) templatePlaceholders.push(failure);
            else if (isExternalConfigurationArtifact(normalized)) configuredExternalReferences.push(failure);
            else missingReferences.push(failure);
            return;
          }
          if (!withinDirectory(resolved.file, repoRoot)) {
            outsideRepository.push({
              source: edge.source,
              key,
              reference,
              artifact: portablePath(repoRoot, resolved.file),
              reason: "outside-repository",
            });
            return;
          }
          visit(resolved.file);
        }
        walk(document);
      }
    }

    visiting.delete(normalized);
    visited.add(normalized);
  }

  for (const root of roots) visit(root);

  const failedIntegrityChecks = integrityChecks.filter((check) => !check.passed);
  const status = missingReferences.length === 0
    && invalidArtifacts.length === 0
    && outsideRepository.length === 0
    && failedIntegrityChecks.length === 0
    ? "passed"
    : "failed";
  const report = {
    schemaVersion: 1,
    auditedAt: options.now || new Date().toISOString(),
    scope: "Recursive reference and byte-integrity audit of multiplayer collaboration evidence",
    boundary: "A passing graph proves that referenced artifacts resolve and declared hashes/dimensions match; it does not replace behavioral or external production qualification.",
    status,
    roots: roots.map((root) => portablePath(repoRoot, root)),
    summary: {
      filesVisited: visited.size,
      directoriesVisited: directories.size,
      jsonArtifactsParsed: jsonArtifacts.size,
      referenceEdges: edges.length,
      resolvedReferences: edges.filter((edge) => edge.artifact).length,
      missingReferences: missingReferences.length,
      templatePlaceholders: templatePlaceholders.length,
      configuredExternalReferences: configuredExternalReferences.length,
      invalidArtifacts: invalidArtifacts.length,
      outsideRepository: outsideRepository.length,
      integrityChecks: integrityChecks.length,
      failedIntegrityChecks: failedIntegrityChecks.length,
      mediaFormatMismatches: mediaFormatMismatches.length,
      cyclesObserved: unique(cycles).length,
    },
    missingReferences,
    invalidArtifacts,
    outsideRepository,
    failedIntegrityChecks,
    templatePlaceholders,
    configuredExternalReferences,
    mediaFormatMismatches,
    integrityChecks,
  };

  if (options.write !== false) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  return report;
}

function parseArgs(argv) {
  const options = { roots: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--root") options.roots.push(argv[++index]);
    else if (argument === "--output") options.outputPath = argv[++index];
    else if (argument === "--no-write") options.write = false;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

if (require.main === module) {
  try {
    const report = auditEvidenceGraph(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.status === "passed" ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  auditEvidenceGraph,
  imageMetadata,
  looksLikeReference,
  resolveReference,
};
