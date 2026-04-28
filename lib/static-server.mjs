import { join, normalize, relative, isAbsolute } from "node:path";

function isInside(basePath, targetPath) {
  const rel = relative(basePath, targetPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function resolvePublicPath(urlPath = "/", rootDir = process.cwd()) {
  let cleanPath;

  try {
    cleanPath = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }

  if (cleanPath === "/" || cleanPath === "") {
    return join(rootDir, "src", "index.html");
  }

  if (cleanPath === "/data/mock-cases.json") {
    return join(rootDir, "data", "mock-cases.json");
  }

  if (cleanPath.startsWith("/src/")) {
    const srcRoot = join(rootDir, "src");
    const srcRelative = cleanPath.slice("/src/".length);
    const target = normalize(join(srcRoot, srcRelative));
    return isInside(srcRoot, target) ? target : null;
  }

  return null;
}
