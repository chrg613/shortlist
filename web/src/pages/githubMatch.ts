export function suggestedLogin(link: string) {
  return link.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z0-9-]{1,39})\/?$/i)?.[1];
}
export function repoKey(link: string) {
  return link.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i)?.[1]?.toLowerCase();
}
function normalize(name: string) {
  return name.toLowerCase().replace(/[\s._-]+/g, "");
}
export function matchProject(id: string, projects: { id: string; name: string; link: string }[]) {
  const exact = projects.filter(p => repoKey(p.link) === id.toLowerCase());
  const name = normalize(id.split("/")[1] ?? "");
  const byName = projects.filter(p => name.length >= 4 && normalize(p.name) === name);
  const matches = exact.length ? exact : byName;
  const candidate = matches.length === 1 ? matches[0] : undefined;
  return { target: candidate?.id ?? "", reason: matches.length > 1 ? "Multiple possible projects. Choose manually."
    : exact.length ? "Same repository URL" : candidate ? "Similar project name. Verify the link." : "No unique match" };
}
