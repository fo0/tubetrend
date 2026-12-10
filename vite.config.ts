import path from "path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execSync } from "child_process";

// Explicitly provided build info wins over local git detection. The Dockerfile
// passes the CI-supplied GIT_COMMIT_HASH / GIT_BRANCH build args through as
// these env vars, and its `COPY . .` may drag a `.git` directory into the build
// context — so shelling out unconditionally would silently discard what CI said
// the build is. "unknown" is the Dockerfile's ARG default, i.e. "not provided".
function fromEnv(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed !== "unknown" ? trimmed : null;
}

// stderr is discarded so a non-git build context does not print
// "fatal: not a git repository" into the build log.
function gitOutput(command: string): string | null {
  try {
    return execSync(command, { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    // Not a git repo or git not available
    return null;
  }
}

// Get build information
function getBuildInfo() {
  const commitHash =
    fromEnv(process.env.VITE_GIT_COMMIT_HASH) ?? gitOutput("git rev-parse HEAD") ?? "unknown";
  const branch =
    fromEnv(process.env.VITE_GIT_BRANCH) ??
    gitOutput("git rev-parse --abbrev-ref HEAD") ??
    "unknown";

  const now = new Date();
  const version =
    now.getUTCFullYear().toString() +
    (now.getUTCMonth() + 1).toString().padStart(2, "0") +
    now.getUTCDate().toString().padStart(2, "0") +
    "-" +
    now.getUTCHours().toString().padStart(2, "0") +
    now.getUTCMinutes().toString().padStart(2, "0");

  return {
    version,
    commitHash,
    branch,
    buildDate: now.toISOString(),
  };
}

// Directives the CSP spec ignores when a policy arrives in a <meta> element
// instead of a response header. They are left out of the injected policy so the
// browser does not log an "ignored directive" error on every page load.
const HEADER_ONLY_CSP_DIRECTIVES = new Set(["frame-ancestors", "report-uri", "sandbox"]);

// nginx.conf is the single source of the web Content-Security-Policy. It sends
// the header twice (the `server` block and `location /assets/`); both must agree.
function readNginxCsp(): string {
  const nginxConf = readFileSync(path.resolve(import.meta.dirname, "nginx.conf"), "utf-8");
  const policies = [
    ...nginxConf.matchAll(/^\s*add_header\s+Content-Security-Policy\s+"([^"]+)"/gm),
  ].map((match) => match[1]);
  if (policies.length === 0) {
    throw new Error("csp-meta: nginx.conf has no Content-Security-Policy header to derive from.");
  }
  if (new Set(policies).size !== 1) {
    throw new Error(
      "csp-meta: the Content-Security-Policy headers in nginx.conf differ from each other. " +
        "Make every occurrence identical.",
    );
  }
  return policies[0];
}

// The hash a CSP `script-src` needs for one inline script. The browser hashes
// the script text after HTML parsing, which normalizes CRLF to LF — so does this.
function cspScriptHash(scriptText: string): string {
  const normalized = scriptText.replace(/\r\n?/g, "\n");
  return `'sha256-${createHash("sha256").update(normalized, "utf8").digest("base64")}'`;
}

/**
 * Injects the nginx.conf Content-Security-Policy into the built index.html as a
 * `<meta http-equiv>`, so the targets that are not served by nginx — the
 * Capacitor APK, the Chrome extension, any plain static hosting of dist/ — get
 * the same policy. Behind nginx the header and the meta are both enforced and
 * say the same thing.
 *
 * Build only (`apply: "build"`): the dev server needs inline scripts (the React
 * Fast Refresh preamble) that this policy forbids.
 *
 * The policy is not repeated here, it is read from nginx.conf, minus the
 * header-only directives. A meta element cannot deliver `frame-ancestors`, so
 * the clickjacking protection still needs the response header.
 *
 * The build fails when the inline scripts in the built index.html do not hash
 * to exactly the `'sha256-…'` entries nginx.conf pins: a stale hash would block
 * the theme pre-paint script on every target, and without this check nothing
 * notices before deployment.
 */
function cspMetaPlugin(): Plugin {
  return {
    name: "tubetrend:csp-meta",
    apply: "build",
    transformIndexHtml: {
      // "post": the HTML is final here, so the hashes cover what is shipped.
      order: "post",
      handler(html) {
        const directives = readNginxCsp()
          .split(";")
          .map((directive) => directive.trim())
          .filter(Boolean);

        const pinned =
          directives
            .find((directive) => directive.startsWith("script-src "))
            ?.split(/\s+/)
            .filter((source) => source.startsWith("'sha256-")) ?? [];
        const actual = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
          .filter(([, attributes, text]) => !/\bsrc\s*=/i.test(attributes) && text.trim() !== "")
          .map(([, , text]) => cspScriptHash(text));
        const matches =
          new Set(pinned).size === new Set(actual).size &&
          actual.every((hash) => pinned.includes(hash));
        if (!matches) {
          throw new Error(
            "csp-meta: the inline scripts in index.html hash to " +
              `[${actual.join(" ") || "none"}], but script-src in nginx.conf pins ` +
              `[${pinned.join(" ") || "none"}]. Update both script-src entries in nginx.conf.`,
          );
        }

        const policy = directives
          .filter((directive) => !HEADER_ONLY_CSP_DIRECTIVES.has(directive.split(/\s+/)[0]))
          .join("; ");
        const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;

        // Directly after the charset declaration, which has to stay within the
        // first 1024 bytes, and ahead of every script the policy governs.
        const anchor = /<meta\s+charset=[^>]*>/i.exec(html) ?? /<head[^>]*>/i.exec(html);
        if (!anchor) {
          throw new Error("csp-meta: index.html has no <head> to put the policy in.");
        }
        const insertAt = anchor.index + anchor[0].length;
        return `${html.slice(0, insertAt)}\n    ${meta}${html.slice(insertAt)}`;
      },
    },
  };
}

export default defineConfig(() => {
  const buildInfo = getBuildInfo();

  return {
    server: {
      port: 3000,
      host: "0.0.0.0",
    },
    plugins: [react(), tailwindcss(), cspMetaPlugin()],
    define: {
      __BUILD_INFO__: JSON.stringify(buildInfo),
    },
    resolve: {
      // `import.meta.dirname`, not the CommonJS `__dirname`: this is an ES module
      // ("type": "module"), and Vite's native config loader rejects `__dirname`.
      alias: {
        "@": path.resolve(import.meta.dirname, "."),
        "@features": path.resolve(import.meta.dirname, "src/features"),
        "@shared": path.resolve(import.meta.dirname, "src/shared"),
        "@providers": path.resolve(import.meta.dirname, "src/providers"),
        "@i18n": path.resolve(import.meta.dirname, "src/i18n"),
      },
    },
  };
});
