import { formatCredits, MC_PER_CREDIT, PRICE_KEYS, PRICE_LABELS, type CreditPrices, type ModelPrice, type PriceKey } from '@thumbdesk/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useCreditPrices, useSaveCreditPrices } from './use-organizations';

type ModelRow = { id: string; name: string; input: string; output: string; cacheRead: string; perCall: string };

function rowsOf(modelPrices: Record<string, ModelPrice>): ModelRow[] {
  return Object.entries(modelPrices).map(([name, p]) => ({
    id: name,
    name,
    input: String(p.inputUsdPerMTok),
    output: String(p.outputUsdPerMTok),
    cacheRead: String(p.cacheReadUsdPerMTok),
    perCall: p.usdPerCall === undefined ? '' : String(p.usdPerCall),
  }));
}

function modelPriceOf(m: ModelRow): ModelPrice {
  const price: ModelPrice = { inputUsdPerMTok: Number(m.input), outputUsdPerMTok: Number(m.output), cacheReadUsdPerMTok: Number(m.cacheRead) };
  return m.perCall.trim() === '' ? price : { ...price, usdPerCall: Number(m.perCall) };
}

function PricesForm({ current }: { current: CreditPrices }) {
  const save = useSaveCreditPrices();
  const [prices, setPrices] = useState<Record<PriceKey, string>>(() => Object.fromEntries(PRICE_KEYS.map((k) => [k, formatCredits(current.prices[k] ?? 0)])) as Record<PriceKey, string>);
  const [models, setModels] = useState<ModelRow[]>(() => rowsOf(current.modelPrices));
  const [ownKeyPercent, setOwnKeyPercent] = useState(String(current.ownKeyPercent));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      baseVersion: current.version,
      prices: Object.fromEntries(PRICE_KEYS.map((k) => [k, Math.round(Number(prices[k]) * MC_PER_CREDIT)])),
      modelPrices: Object.fromEntries(models.filter((m) => m.name.trim()).map((m) => [m.name.trim(), modelPriceOf(m)])),
      ownKeyPercent: Math.round(Number(ownKeyPercent)),
    });
  };
  const setModel = (id: string, change: Partial<ModelRow>) => setModels((rows) => rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-3 gap-x-6 gap-y-2 max-[1000px]:grid-cols-2">
        {PRICE_KEYS.map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-text-2">{PRICE_LABELS[k]}</span>
            <span className="flex items-center gap-1">
              <Input className="w-24 text-right" type="number" min={0} step={0.001} required inputMode="decimal" value={prices[k]} onChange={(e) => setPrices((p) => ({ ...p, [k]: e.target.value }))} />
              <span className="text-xs text-text-3">credit</span>
            </span>
          </label>
        ))}
      </div>
      <label className="flex items-center gap-3 text-sm">
        <span className="text-text-2">With the organisation&rsquo;s own AI key</span>
        <span className="flex items-center gap-1">
          <Input className="w-20 text-right" type="number" min={0} max={100} step={1} required inputMode="numeric" value={ownKeyPercent} onChange={(e) => setOwnKeyPercent(e.target.value)} aria-label="Percent of the price charged with the organisation's own AI key" />
          <span className="text-xs text-text-3">% of the price</span>
        </span>
        <span className="text-xs text-text-3">Phí phần mềm khi tổ chức tự trả tiền mô hình bằng khoá riêng.</span>
      </label>
      <div>
        <p className="text-sm font-medium">Model prices</p>
        <p className="mb-2 text-xs text-text-2">USD cho mỗi triệu token, theo bảng giá của nhà cung cấp; model tính theo lượt (fal.ai, ví dụ fal-ai/flux/dev) điền cột Per call. Dùng để tính chi phí thật của mỗi lần chạy; tên model ngắn cũng khớp các bản có ngày phía sau.</p>
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-text-3">
              <th className="pb-1 pr-2 font-normal">Model</th>
              <th className="w-28 pb-1 pr-2 font-normal">Input</th>
              <th className="w-28 pb-1 pr-2 font-normal">Output</th>
              <th className="w-28 pb-1 pr-2 font-normal">Cache read</th>
              <th className="w-28 pb-1 pr-2 font-normal">Per call</th>
              <th className="w-10 pb-1 font-normal">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id}>
                <td className="py-1 pr-2">
                  <Input aria-label="Model name" required pattern="[\w.:\/\-]+" maxLength={80} value={m.name} onChange={(e) => setModel(m.id, { name: e.target.value })} />
                </td>
                {(['input', 'output', 'cacheRead'] as const).map((field) => (
                  <td key={field} className="py-1 pr-2">
                    <Input aria-label={`${field} USD per million tokens`} type="number" min={0} step={0.01} required value={m[field]} onChange={(e) => setModel(m.id, { [field]: e.target.value })} />
                  </td>
                ))}
                <td className="py-1 pr-2">
                  <Input aria-label="USD per call" type="number" min={0} step={0.0001} placeholder="—" value={m.perCall} onChange={(e) => setModel(m.id, { perCall: e.target.value })} />
                </td>
                <td className="py-1">
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${m.name || 'this model'}`} onClick={() => setModels((rows) => rows.filter((r) => r.id !== m.id))}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => setModels((rows) => [...rows, { id: crypto.randomUUID(), name: '', input: '', output: '', cacheRead: '0', perCall: '' }])}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add a model
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="outline" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : `Save as price version ${current.version + 1}`}
        </Button>
        <p className="text-[11px] text-text-3">Bảng cũ được giữ; mỗi lần trừ credit ghi phiên bản giá đã dùng.</p>
      </div>
      {save.isError && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
    </form>
  );
}

/** The price table (docs/09 section 4.1): one credit price per kind of AI work, and what each model costs. */
export function PricesCard() {
  const prices = useCreditPrices();
  return (
    <Card>
      <CardHeader
        title="Prices"
        hint={prices.data ? (prices.data.version === 0 ? 'Bảng giá đo thử mặc định, chưa lưu lần nào' : `Version ${prices.data.version}${prices.data.updatedAt ? ` · ${formatDateTime(prices.data.updatedAt)}` : ''}`) : undefined}
      />
      {prices.isPending ? (
        <SkeletonRows rows={4} />
      ) : prices.isError ? (
        <ErrorState message={errorMessage(prices.error)} onRetry={() => void prices.refetch()} />
      ) : (
        <PricesForm key={prices.data.version} current={prices.data} />
      )}
    </Card>
  );
}
