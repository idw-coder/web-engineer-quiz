import { Metadata } from "next";
import RandomQuizClient from "./RandomQuizClient";
import { getQuizCategories } from "@/lib/server/quizCategories";

interface Category {
  id: number;
  slug: string;
  category_name: string;
}

async function getCategories(): Promise<Category[]> {
  try {
    const { categories } = await getQuizCategories();
    return categories;
  } catch {
    return [];
  }
}

export const metadata: Metadata = {
  title: "腕試しテスト | ウェブエンジニア問題集",
  description:
    "カテゴリと問題数を選び、ランダムに出題される問題で今の実力をチェックできます。",
  // ?category / ?completed 付きのURLで重複扱いされないよう、素のパスに集約する
  alternates: { canonical: "/quiz/random" },
};

export default async function RandomQuizPage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    categoryId?: string;
    completed?: string;
    last?: string;
  }>;
}) {
  const { category, categoryId, completed, last } = await searchParams;
  const lastCategoryId = last && /^\d+$/.test(last) ? Number(last) : undefined;
  const categories = await getCategories();

  const matchedCategory = category
    ? categories.find((c) => c.slug === category)
    : categoryId
      ? categories.find((c) => String(c.id) === categoryId)
      : undefined;

  return (
    <div className="max-w-4xl mx-auto px-4 py-2 md:py-4">
      <RandomQuizClient
        key={matchedCategory?.slug ?? "all"}
        categories={categories}
        initialCategorySlug={matchedCategory?.slug}
        isCompleted={completed === "1"}
        lastCategoryId={lastCategoryId}
      />
    </div>
  );
}
