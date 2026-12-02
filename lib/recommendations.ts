export type RecItem = { id: string; quantity: number };
export type RecThread = { id: string; vendor_id: string; delivery_fee: number };
export type RecQuote = {
  thread_id: string;
  rfq_item_id: string;
  unit_price: number;
  in_stock: boolean;
};

export type Recommendation = {
  kind: "best_single_vendor" | "best_split_order";
  payload: Record<string, unknown>;
  total_amount: number;
  delivery_fee: number;
  savings_amount: number;
  savings_pct: number;
};

export function computeRecommendations(
  items: RecItem[],
  threads: RecThread[],
  quotes: RecQuote[],
): Recommendation[] {
  const usable = quotes.filter((quote) => quote.in_stock);

  const single = threads
    .map((thread) => {
      const threadQuotes = usable.filter((quote) => quote.thread_id === thread.id);
      const hasAll = items.every((item) =>
        threadQuotes.some((quote) => quote.rfq_item_id === item.id),
      );
      if (!hasAll) return null;

      const goods = items.reduce((sum, item) => {
        const quote = threadQuotes.find((q) => q.rfq_item_id === item.id)!;
        return sum + quote.unit_price * item.quantity;
      }, 0);
      const deliveryFee = Number(thread.delivery_fee ?? 0);
      return {
        thread,
        total: goods + deliveryFee,
        goods,
        deliveryFee,
      };
    })
    .filter((value): value is NonNullable<typeof value> => value !== null)
    .sort((a, b) => a.total - b.total)[0];

  const splitSelection = items
    .map((item) => {
      const candidates = usable.filter((quote) => quote.rfq_item_id === item.id);
      const best = candidates.sort((a, b) => a.unit_price - b.unit_price)[0];
      if (!best) return null;
      return { item, quote: best };
    })
    .filter((value): value is NonNullable<typeof value> => value !== null);

  const splitComplete = splitSelection.length === items.length;
  let split: { total: number; deliveryFee: number; goods: number } | null = null;

  if (splitComplete) {
    const goods = splitSelection.reduce(
      (sum, { item, quote }) => sum + quote.unit_price * item.quantity,
      0,
    );
    const usedThreadIds = Array.from(
      new Set(splitSelection.map(({ quote }) => quote.thread_id)),
    );
    const deliveryFee = usedThreadIds.reduce((sum, threadId) => {
      const thread = threads.find((t) => t.id === threadId);
      return sum + Number(thread?.delivery_fee ?? 0);
    }, 0);
    split = { total: goods + deliveryFee, goods, deliveryFee };
  }

  const recommendations: Recommendation[] = [];

  if (single) {
    recommendations.push({
      kind: "best_single_vendor",
      payload: {
        thread_id: single.thread.id,
        vendor_id: single.thread.vendor_id,
        goods_total: single.goods,
      },
      total_amount: single.total,
      delivery_fee: single.deliveryFee,
      savings_amount: split ? Math.max(0, single.total - split.total) : 0,
      savings_pct: split && single.total ? ((single.total - split.total) / single.total) * 100 : 0,
    });
  }

  if (split) {
    recommendations.push({
      kind: "best_split_order",
      payload: {
        selections: splitSelection.map(({ item, quote }) => ({
          rfq_item_id: item.id,
          thread_id: quote.thread_id,
          unit_price: quote.unit_price,
          line_total: quote.unit_price * item.quantity,
        })),
        goods_total: split.goods,
      },
      total_amount: split.total,
      delivery_fee: split.deliveryFee,
      savings_amount: single ? Math.max(0, single.total - split.total) : 0,
      savings_pct: single && single.total ? ((single.total - split.total) / single.total) * 100 : 0,
    });
  }

  return recommendations.sort((a, b) => a.total_amount - b.total_amount);
}
