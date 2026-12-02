import { describe, expect, it } from "vitest";
import { computeRecommendations } from "./recommendations";

const items = [
  { id: "i1", quantity: 50 },
  { id: "i2", quantity: 20 },
];

const threads = [
  { id: "t1", vendor_id: "v1", delivery_fee: 1000 },
  { id: "t2", vendor_id: "v2", delivery_fee: 1000 },
];

const quotes = [
  { thread_id: "t1", rfq_item_id: "i1", unit_price: 9000, in_stock: true },
  { thread_id: "t1", rfq_item_id: "i2", unit_price: 6000, in_stock: true },
  { thread_id: "t2", rfq_item_id: "i1", unit_price: 8500, in_stock: true },
  { thread_id: "t2", rfq_item_id: "i2", unit_price: 6500, in_stock: true },
];

describe("computeRecommendations", () => {
  it("compares best single vendor with optimal split order", () => {
    const result = computeRecommendations(items, threads, quotes);
    const single = result.find((rec) => rec.kind === "best_single_vendor");
    const split = result.find((rec) => rec.kind === "best_split_order");

    expect(single?.total_amount).toBe(556000);
    expect(split?.total_amount).toBe(547000);
    expect(single?.savings_amount).toBe(9000);
    expect(split?.savings_amount).toBe(9000);
  });

  it("ignores quotes that are out of stock", () => {
    const result = computeRecommendations(
      items,
      threads,
      quotes.map((quote) =>
        quote.thread_id === "t1" ? { ...quote, in_stock: false } : quote,
      ),
    );

    const single = result.find((rec) => rec.kind === "best_single_vendor");
    expect(single?.total_amount).toBe(556000);
    expect(single?.payload).toMatchObject({ vendor_id: "v2" });
  });
});
