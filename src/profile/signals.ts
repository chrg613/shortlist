import { z } from "zod";

export const username = z.string().regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/);
export const repository = z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/).refine(name => name !== "." && name !== "..");
export const manifests = ["package.json", "requirements.txt", "pyproject.toml", "CMakeLists.txt",
  "build.gradle", "build.gradle.kts", "Dockerfile", "docker-compose.yml", "pubspec.yaml"] as const;
export type Manifest = typeof manifests[number];
const technology = z.string().min(1).max(100);
export const signalSchema = z.strictObject({
  technology, type: z.enum(["repository language", "declared dependency", "README mention"]),
  file: z.enum([...manifests, "README", "languages", "metadata"]),
  bytes: z.number().int().nonnegative().optional(),
});
export type Signal = z.infer<typeof signalSchema>;
export const githubEvidence = z.strictObject({
  source: z.literal("github"),
  reference: z.string().regex(/^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[\w.-]+$/),
  retrievedAt: z.iso.datetime(), login: username, fork: z.boolean(), archived: z.boolean(),
  parent: z.string().regex(/^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[\w.-]+$/).optional(),
  attribution: z.enum(["unknown", "GitHub author match"]),
  commits: z.array(z.strictObject({ sha: z.string().regex(/^[a-f0-9]{40}$/), date: z.iso.datetime({ offset: true }).optional() })).max(10),
  signals: z.array(signalSchema).max(180),
  confirmedExperience: z.array(technology).max(180),
  addedTechnologies: z.array(technology).max(180).optional(),
  supportingText: z.string().max(500).optional(),
});
export type GithubEvidence = z.infer<typeof githubEvidence>;

const known = ["React", "Node.js", "Express", "Vue", "Angular", "Next.js", "TypeScript", "JavaScript", "Python",
  "FastAPI", "Django", "Flask", "PostgreSQL", "MongoDB", "SQLite", "Redis", "TensorFlow", "PyTorch",
  "NumPy", "pandas", "Docker", "Kubernetes", "Java", "Kotlin", "Spring", "C++", "Rust", "Flutter", "Dart", "OpenCV"];
export function mentions(readme: string): Signal[] {
  const prose = readme.replace(/https?:\/\/\S+|<[^>]*>/gi, " ");
  return known.filter(name => new RegExp("(?:^|[^\\w])" + name.replace(/[.+]/g, "\\$&") + "(?!\\w)", "i").test(prose))
    .map(name => ({ technology: name, type: "README mention", file: "README" }));
}

// Parse literal declarations only. No package resolution, interpolation or execution.
export function dependencies(file: Manifest, content: string): Signal[] {
  const names = new Set<string>();
  function add(name?: string) {
    if (name && names.size < 30 && /^@?[\w./+-]{1,100}$/.test(name)) names.add(name);
  }
  if (file === "package.json") {
    const pkg = z.object({ dependencies: z.record(z.string(), z.string()).optional(),
      devDependencies: z.record(z.string(), z.string()).optional(),
      peerDependencies: z.record(z.string(), z.string()).optional() }).parse(JSON.parse(content));
    for (const group of Object.values(pkg)) Object.keys(group ?? {}).forEach(add);
  } else {
    let section = "";
    let array = false;
    for (const raw of content.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      if (file === "requirements.txt") add(line.match(/^([\w.-]+)(?=\[|[~<>=!;]|$|\s)/)?.[1]);
      if (file === "pyproject.toml") {
        if (line.startsWith("[")) section = line;
        if (/^\[tool\.poetry(?:\.group\.[\w-]+)?\.dependencies\]$/.test(section)) add(line.match(/^([\w.-]+)\s*=/)?.[1]);
        if (/^dependencies\s*=\s*\[/.test(line)) array = true;
        if (array) {
          for (const match of line.matchAll(/["']([\w.-]+)(?=[\s"'~<>=!;\[])/g)) add(match[1]);
          if (line.endsWith("]")) array = false;
        }
      }
      if (file === "CMakeLists.txt") add(line.match(/^find_package\s*\(\s*([\w.-]+)/i)?.[1]);
      if (file.startsWith("build.gradle")) add(line.match(/^(?:implementation|api|compileOnly|runtimeOnly|testImplementation)[\s(]+["'][\w.-]+:([\w.-]+):/)?.[1]);
      if (file === "Dockerfile") add(line.match(/^FROM\s+(?:--platform=\S+\s+)?([\w./-]+)(?=[:@\s]|$)/i)?.[1]);
      if (file === "docker-compose.yml") add(line.match(/^image:\s*["']?([\w./-]+)(?=[:@"'\s]|$)/)?.[1]);
      if (file === "pubspec.yaml") {
        if (!/^\s/.test(raw)) section = line;
        if (/^(?:dev_)?dependencies:$/.test(section)) add(raw.match(/^  ([\w-]+):/)?.[1]);
      }
    }
  }
  return [...names].map(name => ({ technology: name, type: "declared dependency", file }));
}
