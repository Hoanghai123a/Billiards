import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Icon, Page, Sheet, Spinner, Text, useSnackbar } from "zmp-ui";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { strToU8, zipSync } from "fflate";

import { inventoryService, printBridgeService } from "@/api/services";
import type { InventoryItem, InventoryMovement } from "@/api/pocketbase";
import AdminNav from "@/components/admin-nav";
import { useAuth } from "@/contexts/AuthContext";
import { formatMoneyInput, handleMoneyInput } from "@/utils/format";
import { formatVietnamDateTime } from "@/utils/format";
import { calculateInventoryForecast } from "@/utils/inventory-forecast";

const money = (value: number) =>
  `${Math.round(Number(value || 0)).toLocaleString("vi-VN")}đ`;
const dateTime = (value: string) => formatVietnamDateTime(value);
const messageOf = (error: any) =>
  error?.response?.message ||
  error?.response?.data?.error ||
  error?.message ||
  "Không thể hoàn tất thao tác kho";
const xmlEscape = (value: string | number) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const htmlEscape = (value: string | number) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const newRequestId = () => typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `inventory-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
type MoveKind = "in" | "adjustment";
type PrintOptions = { products: boolean; ingredients: boolean; stockMode: "onHand" | "available" };
type ForecastSheet = "alerts" | "suggestions" | null;

const PRINT_OPTIONS_KEY = "billiard:inventory-print-options:v1";
const readPrintOptions = (): PrintOptions => {
  try {
    const saved = JSON.parse(localStorage.getItem(PRINT_OPTIONS_KEY) || "null");
    return {
      products: saved?.products !== false,
      ingredients: saved?.ingredients !== false,
      stockMode: saved?.stockMode === "available" ? "available" : "onHand",
    };
  } catch {
    return { products: true, ingredients: true, stockMode: "onHand" };
  }
};

function downloadExcel(
  sheets: { name: string; headers: string[]; rows: (string | number)[][]; numericColumns: number[] }[],
  fileName: string,
) {
  const sheetXml = sheets.map(({ headers, rows, numericColumns }) =>
    [headers, ...rows]
      .map(
        (row, rowIndex) =>
          `<row r="${rowIndex + 1}">${row
            .map((value, columnIndex) => {
              const cell = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
              return rowIndex > 0 && numericColumns.includes(columnIndex) && typeof value === "number"
                ? `<c r="${cell}"><v>${Number(value) || 0}</v></c>`
                : `<c r="${cell}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
            })
            .join("")}</row>`,
      )
      .join(""),
  );
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name.slice(0, 31))}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>`,
    ),
  };
  sheetXml.forEach((xml, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xml}</sheetData></worksheet>`,
    );
  });
  const url = URL.createObjectURL(
    new Blob([zipSync(files)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export default function AdminInventoryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openSnackbar } = useSnackbar();
  const openSnackbarRef = useRef(openSnackbar);
  openSnackbarRef.current = openSnackbar;
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printSheetOpen, setPrintSheetOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<InventoryItem | null>(null);
  const [forecastSheet, setForecastSheet] = useState<ForecastSheet>(null);
  const [printOptions, setPrintOptions] = useState(readPrintOptions);
  const [query, setQuery] = useState("");
  const [stockType, setStockType] = useState<"product" | "ingredient">(
    "product",
  );
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [moveKind, setMoveKind] = useState<MoveKind>("in");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(PRINT_OPTIONS_KEY, JSON.stringify(printOptions));
    } catch {
      // Việc in vẫn hoạt động khi trình duyệt chặn bộ nhớ cục bộ.
    }
  }, [printOptions]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await inventoryService.list("", stockType);
      setItems(result.items);
      setMovements(result.movements);
    } catch (error) {
      openSnackbarRef.current({
        text: messageOf(error),
        type: "error",
        position: "top",
      });
    } finally {
      setLoading(false);
    }
  }, [stockType]);

  useEffect(() => {
    if (user?.role !== "admin") {
      navigate("/", { replace: true });
      return;
    }
    void load();
  }, [user?.role, navigate, load]);

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("vi");
    return items.filter(
      (item) =>
        !search ||
        `${item.name} ${item.category}`
          .toLocaleLowerCase("vi")
          .includes(search),
    );
  }, [items, query]);

  const forecastRows = useMemo(
    () => items.map((item) => ({
      item,
      ...calculateInventoryForecast(item.available, item.output10Days, item.outputDays10),
    })),
    [items],
  );
  const alertRows = useMemo(
    () => forecastRows.filter(({ item, daysLeft }) => item.isActive && daysLeft !== null && daysLeft < (item.inventoryAlertDays || 2)),
    [forecastRows],
  );

  const exportMovements = () => {
    const headers = [
      "Thời gian",
      "Mặt hàng",
      "Loại giao dịch",
      "Số lượng",
      "Giá nhập (VNĐ)",
      "Ghi chú",
      "Người thực hiện",
    ];
    const rows = movements.map((movement) => [
      formatVietnamDateTime(movement.occurredAt),
      movement.productName,
      movement.movementType === "sale"
        ? "Xuất bán"
        : movement.movementType === "in"
          ? "Nhập kho"
          : "Điều chỉnh",
      movement.quantityDelta,
      movement.unitCost,
      movement.note,
      movement.actorName,
    ]);
    downloadExcel(
      [{ name: "Lịch sử kho", headers, rows, numericColumns: [3, 4] }],
      `lich-su-kho-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  };

  const exportForecast = () => {
    const itemLabel = stockType === "ingredient" ? "Nguyên liệu" : "Mặt hàng";
    downloadExcel([{
      name: "Đề xuất nhập",
      headers: [itemLabel, "Danh mục", "Đơn vị", "Dùng trung bình / ngày", "Tồn đủ dùng (ngày)", "Đề xuất nhập 7 ngày + 10%"],
      rows: forecastRows.map(({ item, dailyUse, daysLeft, suggested }) => [
        item.name,
        item.category,
        item.unitLabel || "lần",
        dailyUse ?? "Chưa đủ dữ liệu",
        daysLeft ?? "Chưa đủ dữ liệu",
        suggested ?? "Chưa đủ dữ liệu",
      ]),
      numericColumns: [3, 4, 5],
    }], "de-xuat-nhap-" + stockType + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
  };

  const inventoryRows = (inventoryItems: InventoryItem[]) => inventoryItems
    .slice()
    .sort((a, b) => a.category.localeCompare(b.category, "vi") || a.name.localeCompare(b.name, "vi"))
    .map((item) => {
      const forecast = calculateInventoryForecast(item.available, item.output10Days, item.outputDays10);
      return [
        item.name,
        item.category,
        item.unitLabel || "lần",
        item.onHand,
        item.reserved,
        item.available,
        item.output10Days,
        item.outputDays10,
        forecast.daysLeft ?? "Chưa đủ dữ liệu",
        forecast.suggested ?? "Chưa đủ dữ liệu",
      ];
    });

  const exportInventory = async () => {
    setExporting(true);
    try {
      const [products, ingredients] = await Promise.all([
        inventoryService.list("", "product"),
        inventoryService.list("", "ingredient"),
      ]);
      const headers = [
        "Mặt hàng",
        "Danh mục",
        "Đơn vị",
        "Tồn hiện có",
        "Đang giữ",
        "Khả dụng",
        "Xuất 10 ngày",
        "Ngày có bán",
        "Số ngày còn đủ",
        "Đề xuất nhập 7 ngày + 10%",
      ];
      const ingredientHeaders = [
        "Nguyên liệu",
        "Nhóm",
        "Đơn vị",
        "Tồn hiện có",
        "Đang giữ",
        "Khả dụng",
      ];
      downloadExcel([
        { name: "Mặt hàng", headers, rows: inventoryRows(products.items), numericColumns: [3, 4, 5, 6, 7] },
        { name: "Nguyên liệu", headers: ingredientHeaders, rows: inventoryRows(ingredients.items).map((row) => row.slice(0, 6)), numericColumns: [3, 4, 5] },
      ], `ton-kho-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (error) {
      openSnackbar({ text: messageOf(error), type: "error" });
    } finally {
      setExporting(false);
    }
  };

  const printInventory = async () => {
    if (!printOptions.products && !printOptions.ingredients) return;
    setPrintSheetOpen(false);
    setPrinting(true);
    try {
      const [products, ingredients] = await Promise.all([
        printOptions.products ? inventoryService.list("", "product") : Promise.resolve(null),
        printOptions.ingredients ? inventoryService.list("", "ingredient") : Promise.resolve(null),
      ]);
      const rows = (printItems: InventoryItem[], showCategory: boolean) => {
        let category = "";
        const content = printItems
          .filter((item) => item.isActive && item.billingUnit === "quantity")
          .sort((a, b) => a.category.localeCompare(b.category, "vi") || a.name.localeCompare(b.name, "vi"))
          .map((item) => {
            const heading = showCategory && item.category !== category ? `<tr class="category"><th colspan="2">${htmlEscape(item.category)}</th></tr>` : "";
            category = item.category;
            const stock = printOptions.stockMode === "available" ? item.available : item.onHand;
            return `${heading}<tr><td>${htmlEscape(item.name)}</td><td class="quantity">${htmlEscape(stock.toLocaleString("vi-VN"))}</td></tr>`;
          })
          .join("");
        return content || '<tr><td colspan="2">Không có dữ liệu</td></tr>';
      };
      const printedAt = formatVietnamDateTime(new Date());
      const stockLabel = printOptions.stockMode === "available" ? "Tồn kho thực dụng" : "Tổng tồn kho";
      const productSection = products
        ? `<h2>Mặt hàng</h2><table><thead><tr><th>Mặt hàng</th><th class="quantity">${stockLabel}</th></tr></thead><tbody>${rows(products.items, true)}</tbody></table>`
        : "";
      const ingredientSection = ingredients
        ? `<h2>Nguyên liệu</h2><table><thead><tr><th>Nguyên liệu</th><th class="quantity">${stockLabel}</th></tr></thead><tbody>${rows(ingredients.items, false)}</tbody></table>`
        : "";
      const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Danh sách tồn kho</title><style>@page{size:58mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111;font:10px/1.35 Arial,"DejaVu Sans",sans-serif}.receipt{width:48mm;max-width:100%;margin:0 auto;padding:3mm 0;overflow-wrap:anywhere}h1{margin:0 0 3px;text-align:center;font-size:13px}h2{margin:8px 0 2px;font-size:11px;text-transform:uppercase}.printed-at{margin-bottom:5px;color:#222;font-size:10px;font-weight:700}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{width:50%;padding:4px 0;border-bottom:1px dashed #888;text-align:left;vertical-align:top;overflow-wrap:anywhere}th:first-child,td:first-child{padding-right:4px}th.quantity,td.quantity{text-align:right}.category th{width:100%;padding-top:7px;border-bottom:1px solid #333;font-size:10px;text-transform:uppercase}@media print{html,body{width:58mm}}</style></head><body><main class="receipt"><h1>Danh sách tồn kho</h1><div class="printed-at">In lúc ${htmlEscape(printedAt)}</div>${productSection}${ingredientSection}</main></body></html>`;
      await printBridgeService.enqueueInventory(html, newRequestId());
      openSnackbar({ text: "Đã gửi danh sách tồn kho tới máy trạm để in", type: "success", position: "top" });
    } catch (error) {
      openSnackbar({ text: messageOf(error), type: "error" });
    } finally {
      setPrinting(false);
    }
  };

  const openMove = (item: InventoryItem, kind: MoveKind) => {
    setSelected(item);
    setMoveKind(kind);
    setDirection(1);
    setQuantity("");
    setUnitCost(String(item.purchasePrice || ""));
    setNote("");
  };

  const saveMovement = async (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(quantity);
    const cost = Number(unitCost || 0);
    if (
      !selected ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 1000000 ||
      Math.round(amount * 1000) / 1000 !== amount ||
      !Number.isSafeInteger(cost) ||
      cost < 0
    ) {
      openSnackbar({
        text: "Số lượng tối đa 3 chữ số thập phân; giá nhập là số nguyên không âm",
        type: "warning",
      });
      return;
    }
    setSaving(true);
    try {
      await inventoryService.move({
        stockType,
        itemId: selected.id,
        movementType: moveKind,
        quantity: moveKind === "in" ? amount : amount * direction,
        unitCost: cost,
        note: note.trim(),
      });
      setSelected(null);
      await load();
      openSnackbar({
        text:
          moveKind === "in" ? "Đã bổ sung tồn kho" : "Đã điều chỉnh tồn kho",
        type: "success",
      });
    } catch (error) {
      openSnackbar({ text: messageOf(error), type: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (user?.role !== "admin") return <Navigate to="/" replace />;

  return (
    <Page className="min-h-screen bg-slate-50 pb-[calc(env(safe-area-inset-bottom,0px)+32px)]">
      <AdminNav />
      <main className="mx-auto w-full max-w-5xl space-y-5 px-4 py-4">
        <header>
          <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem] gap-2">
            <button
              type="button"
              disabled={loading || exporting}
              onClick={() => void exportInventory()}
              className="flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-1 text-sm font-semibold whitespace-nowrap text-slate-700 disabled:opacity-50"
            >
              <Icon icon="zi-download" />
              {exporting ? "Đang xuất..." : "Xuất tồn"}
            </button>
            <button
              type="button"
              disabled={loading || printing}
              onClick={() => setPrintSheetOpen(true)}
              className="flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg bg-slate-800 px-1 text-sm font-semibold whitespace-nowrap text-white disabled:opacity-50"
            >
              <Icon icon="zi-print" />
              {printing ? "Đang in..." : "In danh sách"}
            </button>
            <button
              type="button"
              aria-label="Thiết lập kho"
              title="Thiết lập kho"
              onClick={() => navigate("/admin/inventory/settings")}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
            >
              <Icon icon="zi-setting" />
            </button>
          </div>
        </header>
        <fieldset className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-1">
          <legend className="sr-only">Loại tồn kho</legend>
          {(
            [
              ["product", "Mặt hàng"],
              ["ingredient", "Nguyên liệu"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={stockType === value}
              onClick={() => setStockType(value)}
              className={`min-h-10 rounded-md text-sm font-semibold ${stockType === value ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600"}`}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <label className="relative block">
          <span className="sr-only">Tìm trong kho</span>
          <Icon
            icon="zi-search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              stockType === "ingredient"
                ? "Tìm nguyên liệu trong kho"
                : "Tìm mặt hàng trong kho"
            }
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pl-10 pr-3 text-base"
          />
        </label>
        {loading ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            {stockType === "ingredient"
              ? "Chưa có nguyên liệu. Hãy thêm ở mục Mặt hàng > Nguyên liệu."
              : "Chưa có mặt hàng trong kho. Hãy thêm mặt hàng ở mục Mặt hàng."}
          </div>
        ) : (
          <section className="space-y-2">
            {visible.map((item) => (
              <article
                key={item.id}
                className="rounded-lg border border-slate-200 bg-white p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button type="button" onClick={() => setDetailItem(item)} className="min-w-0 flex-1 text-left" aria-label={`Xem thông tin ${item.name}`}>
                    <Text size="small" className="font-semibold text-slate-900">
                      {item.name}
                    </Text>
                    <Text size="xSmall" className="mt-1 block text-slate-500">
                      {item.category} · {item.unitLabel || "lần"} · Giá nhập{" "}
                      {money(item.purchasePrice)}
                    </Text>
                    <span className="mt-1 block text-xs text-emerald-700">Xem tình trạng bán hàng →</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Bổ sung tồn ${item.name}`}
                    title="Bổ sung tồn"
                    onClick={() => openMove(item, "in")}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-white"
                  >
                    <Icon icon="zi-plus" />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-3 divide-x divide-slate-200 rounded-md border border-slate-200 py-2 text-center">
                  <div>
                    <Text size="xSmall" className="text-slate-500">
                      Tồn hiện có
                    </Text>
                    <Text className="mt-1 block text-base font-bold text-slate-900">
                      {item.onHand.toLocaleString("vi-VN")}
                    </Text>
                  </div>
                  <div>
                    <button type="button" onClick={() => setDetailItem(item)} className="w-full rounded-md px-1 py-1 text-center active:bg-amber-50" aria-label={`Xem nơi đang giữ ${item.name}`}>
                      <Text size="xSmall" className="text-slate-500">
                        Đang giữ
                      </Text>
                      <Text className="mt-1 block text-base font-bold text-amber-700">
                        {item.reserved.toLocaleString("vi-VN")}
                      </Text>
                    </button>
                  </div>
                  <div>
                    <Text size="xSmall" className="text-slate-500">
                      Khả dụng
                    </Text>
                    <Text
                      className={`mt-1 block text-base font-bold ${item.available > 0 ? "text-emerald-700" : "text-rose-700"}`}
                    >
                      {item.available.toLocaleString("vi-VN")}
                    </Text>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openMove(item, "adjustment")}
                  className="mt-2 min-h-9 text-xs font-semibold text-slate-600"
                >
                  Điều chỉnh tồn
                </button>
              </article>
            ))}
          </section>
        )}

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Text.Title size="small" className="text-slate-900">
              Biến động gần đây
            </Text.Title>
            <button
              type="button"
              disabled={!movements.length}
              onClick={exportMovements}
              className="flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              <Icon icon="zi-download" />
              Xuất lịch sử
            </button>
          </div>
          {movements.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
              Chưa có giao dịch kho.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {movements.map((movement) => (
                <article
                  key={movement.id}
                  className="flex items-center gap-3 px-3 py-3"
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${movement.quantityDelta >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}
                  >
                    <Icon
                      icon={
                        movement.quantityDelta >= 0
                          ? "zi-plus"
                          : "zi-minus-circle"
                      }
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Text
                      size="small"
                      className="truncate font-semibold text-slate-900"
                    >
                      {movement.productName}
                    </Text>
                    <Text size="xSmall" className="mt-1 block text-slate-500">
                      {movement.movementType === "sale"
                        ? "Xuất bán"
                        : movement.movementType === "in"
                          ? "Nhập kho"
                          : "Điều chỉnh"}{" "}
                      · {dateTime(movement.occurredAt)}
                      {movement.note ? ` · ${movement.note}` : ""}
                    </Text>
                  </div>
                  <Text
                    size="small"
                    className={`shrink-0 font-bold ${movement.quantityDelta >= 0 ? "text-emerald-700" : "text-rose-700"}`}
                  >
                    {movement.quantityDelta > 0 ? "+" : ""}
                    {movement.quantityDelta.toLocaleString("vi-VN")}
                  </Text>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {!loading && items.length > 0 && (
        <aside
          aria-label="Thông tin dự báo kho"
          className="fixed right-4 z-30 flex flex-col items-end gap-2"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 88px)" }}
        >
          {alertRows.length > 0 && (
            <button
              type="button"
              onClick={() => setForecastSheet("alerts")}
              className="flex min-h-11 items-center gap-2 rounded-full bg-rose-600 px-4 text-sm font-bold text-white shadow-lg"
            >
              <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-black text-rose-600">!</span>
              Cảnh báo
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">{alertRows.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setForecastSheet("suggestions")}
            className="flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-4 text-sm font-bold text-white shadow-lg"
          >
            <Icon icon="zi-list-1" />
            Đề xuất nhập
          </button>
        </aside>
      )}

      <Sheet visible={detailItem !== null} onClose={() => setDetailItem(null)} autoHeight swipeToClose unmountOnClose>
        {detailItem && (() => {
          const item = items.find((row) => row.id === detailItem.id && row.stockType === detailItem.stockType) || detailItem;
          const forecast = calculateInventoryForecast(item.available, item.output10Days, item.outputDays10);
          const canForecast = item.stockType === "product" && item.billingUnit !== "hour";
          const recent = movements.filter((row) => row.productId === item.id && row.stockType === item.stockType).slice(0, 10);
          const number = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
          return <Box className="max-h-[80vh] overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><Text.Title size="small" className="break-words">{item.name}</Text.Title><p className="mt-1 text-sm text-slate-500">{item.category} · {item.unitLabel} · {item.isActive ? "Đang hoạt động" : "Ngừng hoạt động"}</p></div>
              <button type="button" onClick={() => setDetailItem(null)} className="min-h-11 shrink-0 px-3 font-semibold text-slate-600">Đóng</button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              {[
                ["Tồn hiện có", number(item.onHand)],
                ["Đang giữ cho hóa đơn mở", number(item.reserved)],
                ["Khả dụng", number(item.available)],
                ["Giá nhập", money(item.purchasePrice)],
                ...(canForecast ? [
                  ["Xuất bán 10 ngày gần đây", `${number(item.output10Days)} ${item.unitLabel}`],
                  ["Số ngày có bán trong kỳ", `${item.outputDays10} ngày`],
                  ["Trung bình / ngày có bán", forecast.dailyUse === null ? "Chưa đủ dữ liệu" : `${number(forecast.dailyUse)} ${item.unitLabel}`],
                  ["Khả dụng dự kiến", item.available <= 0 ? "Hết khả dụng" : forecast.daysLeft === null ? "Chưa đủ dữ liệu" : `${number(forecast.daysLeft)} ngày có bán`],
                  ["Đề xuất nhập cho 7 ngày bán", forecast.suggested === null ? "Chưa đủ dữ liệu" : `${number(forecast.suggested)} ${item.unitLabel}`],
                  ["Ngưỡng cảnh báo", item.inventoryAlertDays ? `${item.inventoryAlertDays} ngày` : "Chưa thiết lập"],
                ] : []),
              ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-bold text-slate-900">{value}</dd></div>)}
            </dl>
            <section className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <h3 className="font-semibold text-amber-900">Thông tin đang giữ</h3>
              <p className="mt-1 text-xs text-amber-800">Số lượng mặt hàng đang nằm trong các hóa đơn mở.</p>
              {item.reservedByTable?.length ? <div className="mt-3 divide-y divide-amber-200 rounded-md border border-amber-200 bg-white">{item.reservedByTable.map((row) => <div key={row.tableName} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span className="font-medium text-slate-800">{row.tableName}</span><strong className="text-amber-700">SL {number(row.quantity)}</strong></div>)}</div> : <p className="mt-3 text-sm text-slate-600">Hiện không có số lượng đang giữ theo bàn.</p>}
            </section>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">{canForecast ? "Dựa trên xuất bán đã ghi nhận trong 10 ngày vừa qua. Trung bình tính trên ngày có bán; dự báo không phải số ngày lịch và có thể thay đổi. Đề xuất nhập gồm dự phòng 10%." : "Chưa có thống kê bán hàng và dự báo khả dụng cho loại mặt hàng này."}</p>
            <h3 className="mt-5 font-semibold">Biến động gần đây</h3>
            <p className="mt-1 text-xs text-slate-500">Tối đa 10 dòng của mặt hàng trong lịch sử kho hiện được tải; không phải toàn bộ lịch sử.</p>
            {recent.length === 0 ? <p className="py-4 text-sm text-slate-500">Chưa có biến động trong dữ liệu đang hiển thị.</p> : recent.map((row) => <div key={row.id} className="border-b border-slate-100 py-3 text-sm"><div className="flex justify-between gap-3"><span>{row.movementType === "sale" ? "Xuất bán" : row.movementType === "in" ? "Nhập kho" : "Điều chỉnh"}</span><strong>{row.quantityDelta > 0 ? "+" : ""}{number(row.quantityDelta)} {item.unitLabel}</strong></div><p className="mt-1 text-xs text-slate-500">{dateTime(row.occurredAt)} · {row.actorName}</p>{row.note && <p className="mt-1 break-words text-xs">{row.note}</p>}</div>)}
          </Box>;
        })()}
      </Sheet>

      <Sheet
        visible={forecastSheet !== null}
        onClose={() => setForecastSheet(null)}
        autoHeight
        swipeToClose
        unmountOnClose
      >
        <Box className="px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Text.Title size="small">
                {forecastSheet === "alerts" ? "Cảnh báo tồn kho" : "Đề xuất nhập kho"}
              </Text.Title>
              <Text size="xSmall" className="mt-1 block text-slate-500">
                {stockType === "ingredient" ? "Nguyên liệu" : "Mặt hàng"} · Dựa trên số ngày có phát sinh bán trong 10 ngày gần nhất
              </Text>
            </div>
            <button
              type="button"
              aria-label="Đóng thông tin dự báo kho"
              onClick={() => setForecastSheet(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100"
            >
              <Icon icon="zi-close" />
            </button>
          </div>

          <div className="mt-4 max-h-[58vh] space-y-2 overflow-y-auto overscroll-contain pr-1">
            {(forecastSheet === "alerts" ? alertRows : forecastRows).map(({ item, dailyUse, daysLeft, suggested }) => (
              <article key={item.id} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Text size="small" className="font-semibold text-slate-900">{item.name}</Text>
                    <Text size="xSmall" className="mt-1 block text-slate-500">{item.category} · {item.unitLabel || "lần"}</Text>
                  </div>
                {forecastSheet === "alerts" && daysLeft !== null && (
                    <span className="shrink-0 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700">
                      Còn {daysLeft.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ngày
                    </span>
                  )}
                </div>

                {forecastSheet === "suggestions" && (
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md bg-slate-50 p-2">
                      <dt className="text-[11px] leading-4 text-slate-500">Dùng trung bình/ngày</dt>
                      <dd className="mt-1 text-sm font-bold text-slate-800">
                        {dailyUse === null ? "Chưa đủ dữ liệu" : dailyUse.toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + " " + (item.unitLabel || "lần")}
                      </dd>
                    </div>
                    <div className="rounded-md bg-slate-50 p-2">
                      <dt className="text-[11px] leading-4 text-slate-500">Tồn đủ dùng</dt>
                      <dd className="mt-1 text-sm font-bold text-slate-800">
                        {daysLeft === null ? "Chưa đủ dữ liệu" : daysLeft.toLocaleString("vi-VN", { maximumFractionDigits: 1 }) + " ngày"}
                      </dd>
                    </div>
                    <div className="rounded-md bg-emerald-50 p-2">
                      <dt className="text-[11px] leading-4 text-emerald-700">Đề xuất nhập</dt>
                      <dd className={"mt-1 text-sm font-bold " + (suggested ? "text-rose-700" : "text-emerald-700")}>
                        {suggested === null ? "Chưa đủ dữ liệu" : suggested.toLocaleString("vi-VN") + " " + (item.unitLabel || "lần")}
                      </dd>
                    </div>
                  </dl>
                )}

                {forecastSheet === "alerts" && (
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-md bg-rose-50 p-2"><dt className="text-[11px] leading-4 text-rose-700">Tồn hiện còn</dt><dd className="mt-1 text-sm font-bold text-rose-900">{item.available.toLocaleString("vi-VN")} {item.unitLabel || "lần"}</dd></div>
                    <div className="rounded-md bg-slate-50 p-2"><dt className="text-[11px] leading-4 text-slate-500">Trung bình/ngày</dt><dd className="mt-1 text-sm font-bold text-slate-800">{dailyUse === null ? "Chưa đủ dữ liệu" : `${dailyUse.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${item.unitLabel || "lần"}`}</dd></div>
                  </dl>
                )}
              </article>
            ))}
          </div>

          {forecastSheet === "suggestions" && (
            <button
              type="button"
              onClick={exportForecast}
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white"
            >
              <Icon icon="zi-download" />
              Xuất đề xuất ra Excel
            </button>
          )}
        </Box>
      </Sheet>

      <Sheet
        visible={printSheetOpen}
        onClose={() => !printing && setPrintSheetOpen(false)}
        autoHeight
        swipeToClose
        unmountOnClose
      >
        <Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
          <div className="flex items-center justify-between">
            <div>
              <Text.Title size="small">Chọn nội dung in</Text.Title>
              <Text size="xSmall" className="mt-1 block text-slate-500">
                Lựa chọn được ghi nhớ trên thiết bị này.
              </Text>
            </div>
            <button
              type="button"
              aria-label="Đóng lựa chọn in"
              onClick={() => setPrintSheetOpen(false)}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"
            >
              <Icon icon="zi-close" />
            </button>
          </div>
          <fieldset className="space-y-2">
            <legend className="sr-only">Nội dung cần in</legend>
            {([
              ["products", "Mặt hàng"],
              ["ingredients", "Nguyên liệu"],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex min-h-12 items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={printOptions[key]}
                  onChange={(event) => setPrintOptions((current) => ({ ...current, [key]: event.target.checked }))}
                  className="h-5 w-5 shrink-0 accent-emerald-700"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-800">Cách tính tồn kho khi in</legend>
            {([
              ["onHand", "Tổng tồn kho", "Tổng số lượng đang có trong kho"],
              ["available", "Tồn kho thực dụng", "Số lượng còn khả dụng sau khi trừ đang giữ"],
            ] as const).map(([value, label, description]) => (
              <label key={value} className="flex min-h-12 items-start gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name="inventory-print-stock-mode"
                  value={value}
                  checked={printOptions.stockMode === value}
                  onChange={() => setPrintOptions((current) => ({ ...current, stockMode: value }))}
                  className="mt-1 h-4 w-4 shrink-0 accent-emerald-700"
                />
                <span><strong className="block">{label}</strong><small className="text-slate-500">{description}</small></span>
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            disabled={printing || (!printOptions.products && !printOptions.ingredients)}
            onClick={() => void printInventory()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-slate-800 text-sm font-semibold text-white disabled:opacity-50"
          >
            {printing && <Spinner />}
            {printing ? "Đang in..." : "In danh sách đã chọn"}
          </button>
          {!printOptions.products && !printOptions.ingredients && (
            <Text size="xSmall" className="block text-center text-amber-700">
              Chọn ít nhất một nội dung để in.
            </Text>
          )}
        </Box>
      </Sheet>

      <Sheet
        visible={!!selected}
        onClose={() => !saving && setSelected(null)}
        autoHeight
        swipeToClose
      >
        <Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
          <div className="flex items-center justify-between">
            <div>
              <Text.Title size="small">
                {moveKind === "in" ? "Bổ sung tồn kho" : "Điều chỉnh tồn kho"}
              </Text.Title>
              <Text size="xSmall" className="mt-1 text-slate-500">
                {selected?.name}
              </Text>
            </div>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setSelected(null)}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"
            >
              <Icon icon="zi-close" />
            </button>
          </div>
          <form
            onSubmit={(event) => void saveMovement(event)}
            className="space-y-3"
          >
            {moveKind === "adjustment" && (
              <fieldset className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-1">
                <legend className="sr-only">Chiều điều chỉnh</legend>
                <button
                  type="button"
                  aria-pressed={direction === 1}
                  onClick={() => setDirection(1)}
                  className={`min-h-10 rounded-md text-sm font-semibold ${direction === 1 ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600"}`}
                >
                  Tăng tồn
                </button>
                <button
                  type="button"
                  aria-pressed={direction === -1}
                  onClick={() => setDirection(-1)}
                  className={`min-h-10 rounded-md text-sm font-semibold ${direction === -1 ? "bg-white text-rose-800 shadow-sm" : "text-slate-600"}`}
                >
                  Giảm tồn
                </button>
              </fieldset>
            )}
            <label className="block text-sm font-medium text-slate-700">
              Số lượng
              <input
                required
                type="number"
                min={0.001}
                step={0.001}
                inputMode="decimal"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
              />
            </label>
            {moveKind === "in" && (
              <label className="block text-sm font-medium text-slate-700">
                Giá nhập mỗi đơn vị (VNĐ)
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatMoneyInput(unitCost)}
                  onChange={(event) => handleMoneyInput(event, setUnitCost)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
            )}
            <label className="block text-sm font-medium text-slate-700">
              Ghi chú
              <input
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
              />
            </label>
            {moveKind === "adjustment" && direction < 0 && (
              <Text size="xSmall" className="block text-amber-800">
                Không thể giảm tồn thấp hơn số lượng đang giữ trong hóa đơn.
              </Text>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white disabled:opacity-60"
            >
              {saving && <Spinner />}
              {moveKind === "in" ? "Lưu nhập kho" : "Lưu điều chỉnh"}
            </button>
          </form>
        </Box>
      </Sheet>
    </Page>
  );
}
