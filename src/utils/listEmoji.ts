/** A friendly emoji + colour family for a list, guessed from its title (no UI). */
const RULES: [RegExp, string][] = [
  [/grocer|shop|buy|market|supermarket|cart/i, '🛒'],
  [/movie|film|watch|series|show|netflix/i, '🎬'],
  [/book|read|novel/i, '📚'],
  [/trip|travel|vacation|holiday|destination|visit|place/i, '✈️'],
  [/gift|present|birthday/i, '🎁'],
  [/recipe|cook|meal|food|dish|restaurant|eat|cafe/i, '🍽️'],
  [/music|song|playlist|album/i, '🎵'],
  [/gym|workout|exercise|fitness|run/i, '💪'],
  [/idea|thought|brainstorm|plan/i, '💡'],
  [/gadget|tech|device|phone|laptop/i, '💻'],
  [/home|house|room|furniture|decor/i, '🏠'],
  [/pack|luggage|carry/i, '🧳'],
  [/learn|study|course|skill/i, '🎓'],
  [/wish|dream|bucket/i, '🌟'],
  [/contact|people|friend|family/i, '👥'],
  [/password|code|number|id\b/i, '🔑'],
  [/health|doctor|medic/i, '🩺'],
];

export function listEmoji(title: string): string {
  for (const [re, e] of RULES) if (re.test(title)) return e;
  return '📝';
}

/** Plain-text copy of a list: title, then one "- entry" line each (no done/not-done marks). */
export function listAsText(title: string, items: { content: string; order?: number }[]): string {
  const lines = [...items]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((i) => (i.content || '').trim())
    .filter(Boolean)
    .map((c) => `- ${c}`);
  return lines.length ? `${title.trim()}\n${lines.join('\n')}` : title.trim();
}
