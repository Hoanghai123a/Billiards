import type { TableBill, TableBillItem, TableBillSessionSummary } from "@/api/pocketbase";

export interface CombinedSessionBill {
  tableName: string;
  items: TableBillItem[];
  grossAmount: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethods: TableBill["paymentMethod"][];
  paidAt: string;
}

export function combineSessionBills(summary: TableBillSessionSummary): CombinedSessionBill {
  const combinedItems = new Map<string, TableBillItem>();
  if (summary.bills.some((bill) => !Array.isArray(bill.items))) {
    throw new Error("Chưa tải đủ mặt hàng của phiên. Vui lòng tải lại hóa đơn trước khi in.");
  }
  summary.bills.forEach((bill) => bill.items.forEach((item) => {
    const key = [item.product, item.name, item.billingUnit, item.unitLabel, item.unitPrice].join("|");
    const existing = combinedItems.get(key);
    if (existing) {
      existing.quantity += item.quantity;
      existing.lineTotal += item.lineTotal;
    } else {
      combinedItems.set(key, { ...item });
    }
  }));

  return {
    tableName: summary.bills[0]?.tableName || "",
    items: [...combinedItems.values()],
    grossAmount: summary.bills.reduce((sum, bill) => sum + Number(bill.grossAmount || 0), 0),
    discountAmount: summary.bills.reduce((sum, bill) => sum + Number(bill.discountAmount || 0), 0),
    totalAmount: summary.totalAmount,
    paymentMethods: [...new Set(summary.bills.map((bill) => bill.paymentMethod).filter(Boolean))],
    paidAt: summary.bills.reduce((latest, bill) => bill.paidAt > latest ? bill.paidAt : latest, ""),
  };
}
