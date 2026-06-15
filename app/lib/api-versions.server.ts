import { type ApiVersion } from "./api-versions";

// Compare semver: "5.2.0" > "5.1.0"
function compareSemver(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (nb > na) return -1;
  }
  return 0;
}

const STATIC_FALLBACK: ApiVersion[] = [
  { version: "5.1.0", branch: "release/5.1.0", latest: false },
  { version: "5.2.0", branch: "release/5.2.0", latest: true  },
];

const globalCache = globalThis as unknown as {
  __apiVersions?: { versions: ApiVersion[], expiresAt: number };
};

export async function getApiVersions(): Promise<ApiVersion[]> {
  const ttl = parseInt(process.env.API_BRANCH_TTL_MS || "300000", 10);
  const now = Date.now();
  
  if (globalCache.__apiVersions && globalCache.__apiVersions.expiresAt > now) {
    return globalCache.__apiVersions.versions;
  }

  const offline = process.env.CONTENT_GIT_OFFLINE === "1";
  if (offline) {
    return STATIC_FALLBACK;
  }

  const repoUrl = "https://api.github.com/repos/tatran0195/psjnext/branches?per_page=100";
  const prefix = process.env.API_BRANCH_PREFIX || "release/";
  
  const token = process.env.GITHUB_TOKEN;
  const headers: Record<string, string> = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "psj-cms",
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  try {
    const branches: string[] = [];
    let url = repoUrl;
    
    while (url) {
      const res = await fetch(url, { headers });
      if (!res.ok) {
        throw new Error(`GitHub API error: ${res.status} ${res.statusText}`);
      }
      const data = await res.json() as { name: string }[];
      branches.push(...data.map(b => b.name));
      
      const linkHeader = res.headers.get("link");
      if (linkHeader) {
        const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
        url = match ? match[1] : "";
      } else {
        url = "";
      }
    }

    const versions: ApiVersion[] = branches
      .filter(b => b.startsWith(prefix))
      .map(b => ({
        version: b.slice(prefix.length),
        branch: b,
        latest: false,
      }))
      .filter(v => /^\d+\.\d+(\.\d+)?$/.test(v.version));

    if (versions.length === 0) {
      throw new Error("No matching branches found");
    }

    versions.sort((a, b) => compareSemver(a.version, b.version));
    
    versions[versions.length - 1].latest = true;

    globalCache.__apiVersions = { versions, expiresAt: now + ttl };
    return versions;
  } catch (err) {
    console.warn("Failed to fetch API versions from GitHub, using static fallback:", err);
    return STATIC_FALLBACK;
  }
}
