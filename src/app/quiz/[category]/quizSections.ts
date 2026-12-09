import type { Quiz } from './page';
import type { SectionBookLink, SectionTagConfig } from './sectionTagMap';

export interface QuizSection {
  slug: string;
  label: string;
  quizzes: Quiz[];
  tagSlugs: Set<string>;
  bookLinks?: SectionBookLink[];
}

/**
 * 問題を分野（sectionTagMap のタグ。別名も含む）ごとに振り分ける。1問が複数の分野に入ることがある。
 * どの分野のタグも持たない問題は「その他」にまとめる。問題が0件の分野は返さない。
 */
export function buildSections(quizzes: Quiz[], sectionTags: SectionTagConfig[]): QuizSection[] {
  const sections: QuizSection[] = sectionTags.map((st) => ({
    slug: st.slug,
    label: st.label,
    quizzes: [],
    tagSlugs: new Set([st.slug, ...(st.aliases ?? [])]),
    bookLinks: st.bookLinks,
  }));

  const sectionSlugGroups = sections.map((section) => section.tagSlugs);
  const sectionSlugs = new Set(sectionSlugGroups.flatMap((slugs) => [...slugs]));
  const uncategorized: Quiz[] = [];

  for (const quiz of quizzes) {
    const matchedAnySectionTag = quiz.tags.some((t) => sectionSlugs.has(t.slug));
    if (!matchedAnySectionTag) {
      uncategorized.push(quiz);
    } else {
      sections.forEach((section, index) => {
        const sectionSlugGroup = sectionSlugGroups[index];
        if (quiz.tags.some((t) => sectionSlugGroup.has(t.slug))) {
          if (!section.quizzes.some((q) => q.id === quiz.id)) {
            section.quizzes.push(quiz);
          }
        }
      });
    }
  }

  const result = sections.filter((s) => s.quizzes.length > 0);

  if (uncategorized.length > 0) {
    result.push({
      slug: '_other',
      label: 'その他',
      quizzes: uncategorized,
      tagSlugs: new Set(),
    });
  }

  return result;
}
