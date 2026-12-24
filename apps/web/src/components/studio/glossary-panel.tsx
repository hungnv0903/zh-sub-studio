'use client';

import { useState } from 'react';
import { Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { GlossaryEntry, PronounRule } from '@/lib/types';

interface GlossaryPanelProps {
  glossary: GlossaryEntry[];
  pronounRules: PronounRule[];
  extracting: boolean;
  saving: boolean;
  onExtract: () => Promise<void>;
  onSave: (glossary: GlossaryEntry[], pronounRules: PronounRule[]) => Promise<void>;
}

const CATEGORY_LABELS: Record<NonNullable<GlossaryEntry['category']>, string> = {
  character: 'Nhân vật',
  location: 'Địa danh',
  title: 'Danh xưng',
  term: 'Thuật ngữ',
};

export function GlossaryPanel({
  glossary,
  pronounRules,
  extracting,
  saving,
  onExtract,
  onSave,
}: GlossaryPanelProps) {
  const [draftGlossary, setDraftGlossary] = useState<GlossaryEntry[]>(glossary);
  const [draftPronouns, setDraftPronouns] = useState<PronounRule[]>(pronounRules);
  const [dirty, setDirty] = useState(false);

  const addEntry = () => {
    setDraftGlossary((prev) => [
      { source: '', target: '', category: 'character' },
      ...prev,
    ]);
    setDirty(true);
  };

  const updateEntry = (index: number, patch: Partial<GlossaryEntry>) => {
    setDraftGlossary((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
    setDirty(true);
  };

  const removeEntry = (index: number) => {
    setDraftGlossary((prev) => prev.filter((_, idx) => idx !== index));
    setDirty(true);
  };

  const addRule = () => {
    setDraftPronouns((prev) => [
      ...prev,
      { speaker: '', listener: '', selfPronoun: '', addressPronoun: '' },
    ]);
    setDirty(true);
  };

  const updateRule = (index: number, patch: Partial<PronounRule>) => {
    setDraftPronouns((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
    setDirty(true);
  };

  const removeRule = (index: number) => {
    setDraftPronouns((prev) => prev.filter((_, idx) => idx !== index));
    setDirty(true);
  };

  const handleSave = async () => {
    const cleanGlossary = draftGlossary.filter(
      (g) => g.source.trim().length > 0 && g.target.trim().length > 0,
    );
    const cleanPronouns = draftPronouns.filter(
      (r) =>
        r.speaker.trim() &&
        r.listener.trim() &&
        r.selfPronoun.trim() &&
        r.addressPronoun.trim(),
    );
    await onSave(cleanGlossary, cleanPronouns);
    setDirty(false);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              Từ điển bộ phim (Series Glossary)
              <Badge variant="secondary">{draftGlossary.length} mục</Badge>
            </CardTitle>
            <CardDescription>
              Quét AI 1 lượt để trích xuất tối đa 30 tên nhân vật, địa danh, danh xưng rồi chỉnh sửa trước khi dịch.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={addEntry}>
              <Plus className="size-3.5" />
              Thêm từ
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={extracting}
              onClick={onExtract}
            >
              <Sparkles className="size-3.5" />
              {extracting ? 'Đang quét...' : 'Quét từ điển AI'}
            </Button>
            <Button size="sm" disabled={saving || !dirty} onClick={handleSave}>
              <Save className="size-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {draftGlossary.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
              Chưa có mục từ điển nào. Bấm &quot;Quét từ điển AI&quot; hoặc thêm thủ công.
            </div>
          ) : (
            <div className="space-y-2">
              {draftGlossary.map((entry, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_140px_1fr_auto]"
                >
                  <Input
                    placeholder="Chữ Hán (vd: 林凡)"
                    value={entry.source}
                    onChange={(e) => updateEntry(idx, { source: e.target.value })}
                  />
                  <Input
                    placeholder="Bản dịch (vd: Lâm Phàm)"
                    value={entry.target}
                    onChange={(e) => updateEntry(idx, { target: e.target.value })}
                  />
                  <Select
                    value={entry.category ?? 'term'}
                    onValueChange={(value) => {
                      if (value) {
                        updateEntry(idx, {
                          category: value as GlossaryEntry['category'],
                        });
                      }
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {CATEGORY_LABELS[entry.category ?? 'term']}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        Object.entries(CATEGORY_LABELS) as Array<
                          [NonNullable<GlossaryEntry['category']>, string]
                        >
                      ).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Ghi chú (tùy chọn)"
                    value={entry.note ?? ''}
                    onChange={(e) => updateEntry(idx, { note: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Xóa mục từ điển"
                    onClick={() => removeEntry(idx)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Ma trận xưng hô</CardTitle>
            <CardDescription>
              Giữ cố định cặp đại từ giữa các nhân vật xuyên suốt cả tập phim.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={addRule}>
            <Plus className="size-3.5" />
            Thêm cặp xưng hô
          </Button>
        </CardHeader>
        <CardContent>
          {draftPronouns.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
              Chưa có cặp xưng hô nào. Ví dụ: Lâm Phàm → Sư tôn: tự xưng &quot;đồ nhi&quot;, gọi &quot;sư tôn&quot;.
            </div>
          ) : (
            <div className="space-y-2">
              {draftPronouns.map((rule, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
                >
                  <Input
                    placeholder="Người nói"
                    value={rule.speaker}
                    onChange={(e) => updateRule(idx, { speaker: e.target.value })}
                  />
                  <Input
                    placeholder="Người nghe"
                    value={rule.listener}
                    onChange={(e) => updateRule(idx, { listener: e.target.value })}
                  />
                  <Input
                    placeholder="Tự xưng"
                    value={rule.selfPronoun}
                    onChange={(e) => updateRule(idx, { selfPronoun: e.target.value })}
                  />
                  <Input
                    placeholder="Gọi đối phương"
                    value={rule.addressPronoun}
                    onChange={(e) => updateRule(idx, { addressPronoun: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Xóa quy tắc xưng hô"
                    onClick={() => removeRule(idx)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
