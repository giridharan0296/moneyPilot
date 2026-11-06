// Search over the More menu's features. Pure, so it can be tested on its own.
//
// Every word the user types must appear somewhere in an item's name,
// description, keywords or section. Name matches rank first.

const norm = (text) => String(text ?? '').toLowerCase();

export function filterMenuItems(sections, query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const results = [];
  for (const section of sections) {
    for (const item of section.items) {
      const name = norm(item.name);
      const haystack = `${name} ${norm(item.desc)} ${norm(item.keywords)} ${norm(section.title)}`;
      if (!words.every((w) => haystack.includes(w))) continue;
      const nameHits = words.filter((w) => name.includes(w)).length;
      results.push({ item, section: section.title, score: nameHits * 2 + (name.startsWith(words[0]) ? 1 : 0) });
    }
  }
  return results.sort((a, b) => b.score - a.score).map(({ item, section }) => ({ ...item, section }));
}
