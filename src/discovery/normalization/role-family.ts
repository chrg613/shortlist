import type {
  RoleFamily,
  RoleFamilyClassification,
  RoleFamilyEvidence,
} from "./types.js";

interface FamilyRule {
  readonly family: Exclude<RoleFamily, "other">;
  readonly patterns: readonly { readonly label: string; readonly regex: RegExp }[];
}

export const ROLE_FAMILY_RULES: readonly FamilyRule[] = [
  {
    family: "backend",
    patterns: [
      { label: "backend", regex: /\bback[- ]?end\b/i },
      { label: "server-side", regex: /\bserver[- ]?side\b/i },
      { label: "api-engineer", regex: /\bapi\s+engineer/i },
      { label: "バックエンド", regex: /バックエンド/ },
    ],
  },
  {
    family: "frontend",
    patterns: [
      { label: "frontend", regex: /\bfront[- ]?end\b/i },
      { label: "ui-engineer", regex: /\bui\s+engineer/i },
      { label: "フロントエンド", regex: /フロントエンド/ },
    ],
  },
  {
    family: "fullstack",
    patterns: [
      { label: "fullstack", regex: /\bfull[- ]?stack\b/i },
      { label: "フルスタック", regex: /フルスタック/ },
    ],
  },
  {
    family: "machine_learning",
    patterns: [
      { label: "machine-learning", regex: /\bmachine\s+learning\b/i },
      { label: "ml-engineer", regex: /\bml\s+engineer/i },
      { label: "applied-ai", regex: /\bapplied\s+ai\b/i },
      { label: "deep-learning", regex: /\bdeep\s+learning\b/i },
      { label: "llm", regex: /\bllms?\b/i },
      { label: "機械学習", regex: /機械学習/ },
    ],
  },
  {
    family: "computer_vision",
    patterns: [
      { label: "computer-vision", regex: /\bcomputer\s+vision\b/i },
      { label: "image-processing", regex: /\bimage\s+processing\b/i },
      { label: "画像処理", regex: /画像処理/ },
    ],
  },
  {
    family: "graphics",
    patterns: [
      { label: "graphics", regex: /\b(?:computer\s+)?graphics\b/i },
      { label: "rendering", regex: /\brendering\b/i },
      { label: "shader", regex: /\bshaders?\b/i },
      { label: "raytracing", regex: /\bray\s*tracing\b/i },
      { label: "3dgs", regex: /\b3dgs\b/i },
      { label: "cg-artist", regex: /CGアーティスト/i },
      { label: "レンダリング", regex: /レンダリング/ },
      { label: "レイトレーシング", regex: /レイトレーシング/ },
    ],
  },
  {
    family: "geospatial",
    patterns: [
      { label: "geospatial", regex: /\bgeospatial\b/i },
      { label: "gis", regex: /\bgis\b/i },
      { label: "postgis", regex: /\bpostgis\b/i },
    ],
  },
  {
    family: "robotics",
    patterns: [
      { label: "robotics", regex: /\brobotics\b/i },
      { label: "autonomous", regex: /\bautonomous\s+(?:systems|driving|vehicles)\b/i },
      { label: "ロボティクス", regex: /ロボティクス/ },
    ],
  },
  {
    family: "systems",
    patterns: [
      { label: "systems-engineer", regex: /\bsystems?\s+(?:engineer|programming)\b/i },
      { label: "distributed-systems", regex: /\bdistributed\s+systems\b/i },
      { label: "platform-engineer", regex: /\bplatform\s+engineer/i },
      { label: "embedded", regex: /\bembedded\b/i },
      { label: "組込み", regex: /組込み/ },
    ],
  },
  {
    family: "data_engineering",
    patterns: [
      { label: "data-engineer", regex: /\bdata\s+engineer(?:ing)?\b/i },
      { label: "data-backend", regex: /\bdata\s+backend\b/i },
      { label: "database-engineer", regex: /\bdatabase\s+engineer/i },
      { label: "clickhouse", regex: /\bclickhouse\b/i },
      { label: "etl", regex: /\betl\b/i },
    ],
  },
  {
    family: "game_engineering",
    patterns: [
      { label: "game-engine", regex: /\bgame\s+engine\b/i },
      { label: "game-developer", regex: /\bgame\s+(?:developer|programmer|engineer)\b/i },
      { label: "ゲームエンジン", regex: /ゲームエンジン/ },
      { label: "ゲーム制作サポートエンジニア", regex: /ゲーム制作サポートエンジニア/ },
    ],
  },
  {
    family: "audio_engineering",
    patterns: [
      { label: "audio-engineer", regex: /\baudio\s+(?:engineer|programmer)\b/i },
      { label: "sound-programmer", regex: /\bsound\s+programmer\b/i },
      { label: "サウンドプログラマー", regex: /サウンドプログラマー/ },
      { label: "サウンド", regex: /サウンド/ },
    ],
  },
];

function matchText(
  text: string,
  patterns: readonly { readonly label: string; readonly regex: RegExp }[],
): string[] {
  const hits: string[] = [];
  for (const p of patterns) {
    if (p.regex.test(text)) {
      hits.push(p.label);
    }
  }
  return hits;
}

export function classifyRoleFamilies(
  title: string,
  departments: readonly string[],
  cleanDescription: string,
): RoleFamilyClassification {
  const titleFamilies: RoleFamily[] = [];
  const departmentFamilies: RoleFamily[] = [];
  const descriptionFamilies: RoleFamily[] = [];
  const assigned = new Set<RoleFamily>();
  const evidence: RoleFamilyEvidence[] = [];

  const deptText = departments.join(" | ");

  for (const rule of ROLE_FAMILY_RULES) {
    const titleSignals = matchText(title, rule.patterns);
    const departmentSignals = deptText
      ? matchText(deptText, rule.patterns)
      : [];
    const descriptionSignals = cleanDescription
      ? matchText(cleanDescription, rule.patterns)
      : [];

    if (titleSignals.length > 0) titleFamilies.push(rule.family);
    if (departmentSignals.length > 0) departmentFamilies.push(rule.family);
    if (descriptionSignals.length > 0) descriptionFamilies.push(rule.family);

    if (
      titleSignals.length > 0 ||
      departmentSignals.length > 0 ||
      descriptionSignals.length > 0
    ) {
      assigned.add(rule.family);
      evidence.push({
        family: rule.family,
        titleSignals,
        departmentSignals,
        descriptionSignals,
      });
    }
  }

  if (assigned.size === 0) {
    assigned.add("other");
  }

  return {
    families: [...assigned],
    titleFamilies,
    departmentFamilies,
    descriptionFamilies,
    evidence,
  };
}
