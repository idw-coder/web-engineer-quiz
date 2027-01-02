"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { fetchNextApiJson } from "@/lib/nextApiClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, Search } from "lucide-react";

interface QuizCategory {
  id: number;
  slug: string;
  category_name: string;
}

interface QuizTag {
  id: number;
  slug: string;
  name: string;
}

interface Quiz {
  id: number;
  slug: string;
  question: string;
  category_id: number;
  category_name?: string;
  tags?: QuizTag[];
}

export default function QuizListPage() {
  const [categories, setCategories] = useState<QuizCategory[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [allTags, setAllTags] = useState<QuizTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(
    null
  );
  const [selectedTagSlug, setSelectedTagSlug] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [cats, tags] = await Promise.all([
          fetchNextApiJson<QuizCategory[]>("/api/quiz/categories"),
          fetchNextApiJson<QuizTag[]>("/api/quiz/tags"),
        ]);
        setCategories(cats);
        setAllTags(tags.sort((a, b) => a.slug.localeCompare(b.slug, "ja")));
        const results = await Promise.all(
          cats.map(async ({ id, category_name }) => {
            const rows = await fetchNextApiJson<Quiz[]>(`/api/quiz/category/${id}/quizzes`);
            return rows.map((quiz) => ({ ...quiz, category_id: id, category_name }));
          })
        );
        setQuizzes(results.flat());
      } catch (error) {
        console.error(error);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const onCategoryChange = (val: string) => {
    const id = val ? Number(val) : null;
    setSelectedCategoryId(id);
  };

  const onTagChange = (val: string) => {
    const slug = val || null;
    setSelectedTagSlug(slug);
  };

  const filteredQuizzes = useMemo(() => {
    let q = quizzes;
    if (selectedCategoryId) {
      q = q.filter(
        (quiz) => String(quiz.category_id) === String(selectedCategoryId)
      );
    }
    if (selectedTagSlug) {
      q = q.filter((quiz) =>
        quiz.tags?.some((tag) => tag.slug === selectedTagSlug)
      );
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      q = q.filter((quiz) =>
        [quiz.question, quiz.slug, quiz.category_name ?? ""].some((value) =>
          value.toLowerCase().includes(query)
        )
      );
    }
    return q;
  }, [quizzes, searchQuery, selectedCategoryId, selectedTagSlug]);

  const groupedQuizzes = useMemo(() => {
    const groups: Record<string, Quiz[]> = {};
    for (const q of filteredQuizzes) {
      const key = q.category_name || "未分類";
      if (!groups[key]) groups[key] = [];
      groups[key].push(q);
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredQuizzes]);

  const handleDelete = async (id: number) => {
    if (!confirm("削除しますか？")) return;
    await fetchNextApiJson<{ message: string }>(`/api/quiz/${id}`, {
      method: "DELETE",
    });
    setQuizzes((prev) => prev.filter((q) => q.id !== id));
  };

  return (
    <div className="text-sm">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-base font-bold">クイズ管理</h1>
        <div className="flex gap-2">
          <Link href="/admin/quizzes/new">
            <Button size="sm">
              <Plus className="h-3.5 w-3.5 mr-1" />
              クイズ作成
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
        <select
          className="border rounded px-3 py-1.5 text-sm"
          value={selectedCategoryId ?? ""}
          onChange={(e) => onCategoryChange(e.target.value)}
        >
          <option value="">すべてのカテゴリ</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.category_name}
            </option>
          ))}
        </select>
        <select
          className="border rounded px-3 py-1.5 text-sm disabled:opacity-50"
          value={selectedTagSlug ?? ""}
          onChange={(e) => onTagChange(e.target.value)}
        >
          <option value="">すべてのタグ</option>
          {allTags.map((t) => (
            <option key={t.slug} value={t.slug}>
              {t.name}
            </option>
          ))}
        </select>
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
          <Input
            className="pl-8 h-8 text-sm"
            placeholder="キーワード検索"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Quiz Table */}
      <Card>
        <div className="overflow-auto max-h-[calc(100vh-200px)]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-white border-b">
              <tr>
                <th className="px-3 py-2 text-left w-12">ID</th>
                <th className="px-3 py-2 text-left w-32">Slug</th>
                <th className="px-3 py-2 text-left">問題文</th>
                <th className="px-3 py-2 text-left w-40">タグ</th>
                <th className="px-3 py-2 text-center w-20">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-gray-400">
                    読み込み中...
                  </td>
                </tr>
              ) : groupedQuizzes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-gray-400">
                    {loadFailed ? "読み込みに失敗しました。ページを開き直してください" : "クイズがありません"}
                  </td>
                </tr>
              ) : (
                groupedQuizzes.map(([categoryName, items]) => (
                  <QuizGroup
                    key={categoryName}
                    categoryName={categoryName}
                    quizzes={items}
                    onDelete={handleDelete}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function QuizGroup({
  categoryName,
  quizzes,
  onDelete,
}: {
  categoryName: string;
  quizzes: Quiz[];
  onDelete: (id: number) => void;
}) {
  return (
    <>
      <tr className="bg-gray-50">
        <td colSpan={5} className="px-3 py-1.5 font-medium text-sm">
          {categoryName}
        </td>
      </tr>
      {quizzes.map((q) => (
        <tr key={q.id} className="border-b hover:bg-gray-50">
          <td className="px-3 py-1">{q.id}</td>
          <td className="px-3 py-1 text-gray-500">{q.slug}</td>
          <td className="px-3 py-1">{q.question}</td>
          <td className="px-3 py-1">
            <div className="flex flex-wrap gap-1">
              {q.tags?.map((t) => (
                <Badge key={t.id} variant="secondary" className="text-[10px]">
                  {t.name}
                </Badge>
              ))}
            </div>
          </td>
          <td className="px-3 py-1 text-center">
            <div className="flex justify-center gap-1">
              <Link href={`/admin/quizzes/${q.id}/edit`}>
                <Button variant="ghost" size="icon" className="h-6 w-6">
                  <Pencil className="h-3 w-3" />
                </Button>
              </Link>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-red-500"
                onClick={() => onDelete(q.id)}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          </td>
        </tr>
      ))}
    </>
  );
}
