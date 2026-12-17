import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Icon, Page, Sheet, Spinner, Text, useSnackbar } from "zmp-ui";
import type { FormEvent, ReactElement } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { adminDashboardService } from "@/api/services";
import type { AdminDashboardReport } from "@/api/pocketbase";
import AdminNav from "@/components/admin-nav";
import { useAuth } from "@/contexts/AuthContext";
import { formatMoneyInput, formatVietnamDate, formatVietnamDateTime, fromVietnamDateTimeInput, handleMoneyInput, toVietnamDateTimeInput } from "@/utils/format";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
const localNow = () => toVietnamDateTimeInput(new Date().toISOString());
const startOfToday = () => `${today()}T00:00`;
const updateDateTimePart = (value: string, part: "date" | "time", current: string) => part === "date"
  ? `${value}T${current.slice(11, 16) || "00:00"}`
  : `${current.slice(0, 10)}T${value}`;
const money = (value: number) => `${Math.round(Number(value || 0)).toLocaleString("vi-VN")}đ`;
const messageOf = (error: any) => error?.response?.message || error?.response?.data?.error || error?.message || "Không thể tải Dashboard";

function DashboardList({ title, children }: { title: string; children: ReactElement[] }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [open]);
  return <>
    {children.slice(0, 5)}
    {children.length > 5 && <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="min-h-11 w-full rounded-lg px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-700">Xem toàn bộ ({children.length})</button>}
    {createPortal(<dialog ref={dialogRef} onCancel={() => setOpen(false)} onClose={() => setOpen(false)} aria-label={title} className="m-auto w-[calc(100%-24px)] max-w-3xl overflow-hidden rounded-2xl border-0 bg-white p-0 shadow-xl backdrop:bg-black/50">
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 p-4"><Text.Title size="small">{title} ({children.length})</Text.Title><button autoFocus type="button" aria-label="Đóng danh sách" onClick={() => setOpen(false)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-700"><Icon icon="zi-close" /></button></div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-6 divide-y divide-slate-100 [&_.dashboard-field-label]:!block" onClick={(event) => { if ((event.target as HTMLElement).closest('button[aria-haspopup="dialog"]')) setOpen(false); }}>{open && children}</div>
      </div>
    </dialog>, document.body)}
  </>;
}

export default function AdminDashboardPage() {
  const { user, storeId } = useAuth();
  const navigate = useNavigate();
  const { openSnackbar } = useSnackbar();
  const openSnackbarRef = useRef(openSnackbar);
  openSnackbarRef.current = openSnackbar;
  const [from, setFrom] = useState(() => {
    try { return JSON.parse(localStorage.getItem(`billiard:admin-dashboard-range:${storeId}`) || "null")?.from || startOfToday(); }
    catch { return startOfToday(); }
  });
  const [to, setTo] = useState(() => {
    try { return JSON.parse(localStorage.getItem(`billiard:admin-dashboard-range:${storeId}`) || "null")?.to || localNow(); }
    catch { return localNow(); }
  });
  const [report, setReport] = useState<AdminDashboardReport | null>(null);
  const hourlyTotals = Array.from({ length: 24 }, (_, hour) => ({ hour, revenue: 0, productCost: 0, expenses: 0, profit: 0 }));
  for (const row of report?.hourly || []) {
    const hour = new Date(new Date(row.hour).getTime() + 7 * 3600000).getUTCHours();
    for (const key of ["revenue", "productCost", "expenses", "profit"] as const) hourlyTotals[hour][key] += row[key];
  }
  const [loading, setLoading] = useState(true);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [spentAt, setSpentAt] = useState(localNow());
  const [selectedDay, setSelectedDay] = useState("");
  const [dayReport, setDayReport] = useState<AdminDashboardReport | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [dayError, setDayError] = useState("");
  const dayRequestRef = useRef(0);

  const openDay = async (date: string) => {
    if (!report) return;
    const request = ++dayRequestRef.current;
    setSelectedDay(date);
    setDayReport(null);
    setDayError("");
    setDayLoading(true);
    try {
      const result = await adminDashboardService.get(report.from, report.to, date);
      if (request === dayRequestRef.current) setDayReport(result);
    } catch (error) {
      if (request === dayRequestRef.current) setDayError(messageOf(error));
    } finally {
      if (request === dayRequestRef.current) setDayLoading(false);
    }
  };
  const closeDay = () => { dayRequestRef.current++; setSelectedDay(""); };

  useEffect(() => {
    try { localStorage.setItem(`billiard:admin-dashboard-range:${storeId}`, JSON.stringify({ from, to })); }
    catch { /* Keep the filter usable when browser storage is unavailable. */ }
  }, [from, to, storeId]);

  const load = useCallback(async () => {
    setLoading(true);
    if (from > to) { openSnackbarRef.current({ text: "Thời điểm bắt đầu không được sau thời điểm kết thúc", type: "warning", position: "top" }); setLoading(false); return; }
    try { setReport(await adminDashboardService.get(fromVietnamDateTimeInput(from), fromVietnamDateTimeInput(to))); }
    catch (error) { openSnackbarRef.current({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => {
    if (user?.role !== "admin") { navigate("/", { replace: true }); return; }
    void load();
    // Load on entry; date edits are applied only when the form is submitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role, navigate]);

  const saveExpense = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value <= 0 || !category.trim()) {
      openSnackbar({ text: "Vui lòng nhập số tiền nguyên dương và nhóm chi phí", type: "warning" });
      return;
    }
    setSaving(true);
    try {
      await adminDashboardService.addExpense({ amount: value, category: category.trim(), note: note.trim(), spentAt: fromVietnamDateTimeInput(spentAt) });
      setExpenseOpen(false);
      setAmount(""); setCategory(""); setNote("");
      await load();
      openSnackbar({ text: "Đã ghi nhận khoản chi", type: "success" });
    } catch (error) { openSnackbar({ text: messageOf(error), type: "error" }); }
    finally { setSaving(false); }
  };

  if (user?.role !== "admin") return <Navigate to="/" replace />;
  const summary = report?.summary;

  return <Page className="min-h-screen bg-slate-50 pb-[calc(env(safe-area-inset-bottom,0px)+96px)]">
    <AdminNav />
    <main className="mx-auto w-full max-w-5xl space-y-5 px-4 py-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><Text.Title size="small" className="text-slate-900">Dashboard</Text.Title><Text size="xSmall" className="mt-1 block text-slate-500">Doanh thu, chi phí và lợi nhuận mặt hàng</Text></div>
        <button type="button" onClick={() => setExpenseOpen(true)} className="flex min-h-10 items-center gap-2 rounded-lg bg-rose-700 px-3 text-sm font-semibold text-white"><Icon icon="zi-plus" />Nhập chi phí</button>
      </header>

      <form onSubmit={(event) => { event.preventDefault(); void load(); }} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <fieldset className="min-w-0"><legend className="text-sm font-medium text-slate-700">Từ thời điểm</legend><div className="mt-1 grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] gap-2"><input required aria-label="Ngày bắt đầu" type="date" value={from.slice(0, 10)} onChange={(event) => setFrom(updateDateTimePart(event.target.value, "date", from))} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 px-2 text-base" /><input required aria-label="Giờ bắt đầu" type="time" value={from.slice(11, 16)} onChange={(event) => setFrom(updateDateTimePart(event.target.value, "time", from))} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 px-2 text-base" /></div></fieldset>
        <fieldset className="min-w-0"><legend className="text-sm font-medium text-slate-700">Đến thời điểm</legend><div className="mt-1 grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] gap-2"><input required aria-label="Ngày kết thúc" type="date" value={to.slice(0, 10)} onChange={(event) => setTo(updateDateTimePart(event.target.value, "date", to))} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 px-2 text-base" /><input required aria-label="Giờ kết thúc" type="time" value={to.slice(11, 16)} onChange={(event) => setTo(updateDateTimePart(event.target.value, "time", to))} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 px-2 text-base" /></div></fieldset>
        <button type="submit" disabled={loading} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-60">{loading && <Spinner />}Xem thống kê</button>
      </form>

      {loading ? <div className="flex justify-center py-12"><Spinner /></div> : report && <>
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Tổng thu", summary?.totalRevenue || 0, "text-emerald-800", "bg-emerald-50"],
            ["Giá vốn hàng", summary?.goodsCost || 0, "text-slate-800", "bg-white"],
            ["Chi phí khác", summary?.otherExpenses || 0, "text-rose-800", "bg-rose-50"],
            ["Tổng chi", summary?.totalExpenses || 0, "text-slate-800", "bg-white"],
            ["Lợi nhuận", summary?.profit || 0, (summary?.profit || 0) >= 0 ? "text-emerald-800" : "text-rose-800", (summary?.profit || 0) >= 0 ? "bg-emerald-50" : "bg-rose-50"],
            ["Hóa đơn", summary?.paidBills || 0, "text-slate-800", "bg-white"],
          ].map(([label, value, color, bg]) => <article key={String(label)} className={`rounded-lg border border-slate-200 p-3 ${bg}`}><Text size="xSmall" className="font-medium text-slate-500">{label}</Text><Text className={`mt-1 block break-words text-lg font-bold ${color}`}>{label === "Hóa đơn" ? value : money(Number(value))}</Text></article>)}
        </section>

        <section className="space-y-2">
          <Text.Title size="small" className="text-slate-900">Đầu ra và lợi nhuận mặt hàng</Text.Title>
          {report.products.length === 0 ? <div className="rounded-lg border border-dashed border-slate-300 bg-white p-7 text-center text-sm text-slate-500">Chưa có mặt hàng được bán trong kỳ.</div> : <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="hidden grid-cols-[minmax(0,1.4fr)_0.8fr_1fr_1fr_1fr] gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500 sm:grid"><span>Mặt hàng</span><span>Đầu ra</span><span>Doanh thu</span><span>Giá vốn</span><span>Lợi nhuận</span></div>
            <DashboardList title="Đầu ra và lợi nhuận mặt hàng">{report.products.map((product) => <article key={product.productId} className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-slate-100 px-3 py-3 last:border-0 sm:grid-cols-[minmax(0,1.4fr)_0.8fr_1fr_1fr_1fr] sm:items-center">
              <div className="col-span-2 min-w-0 sm:col-span-1"><Text size="small" className="truncate font-semibold text-slate-900">{product.name}</Text><Text size="xSmall" className="text-slate-500">{product.unitLabel || ""}</Text></div>
              <div><Text size="xSmall" className="dashboard-field-label text-slate-500 sm:hidden">Đầu ra</Text><Text size="small" className="font-medium">{product.outputQuantity.toLocaleString("vi-VN")}</Text></div>
              <div><Text size="xSmall" className="dashboard-field-label text-slate-500 sm:hidden">Doanh thu</Text><Text size="small" className="font-medium">{money(product.revenue)}</Text></div>
              <div><Text size="xSmall" className="dashboard-field-label text-slate-500 sm:hidden">Giá vốn</Text><Text size="small" className="font-medium">{money(product.cost)}</Text></div>
              <div><Text size="xSmall" className="dashboard-field-label text-slate-500 sm:hidden">Lợi nhuận</Text><Text size="small" className={`font-semibold ${product.profit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{money(product.profit)}</Text></div>
            </article>)}</DashboardList>
          </div>}
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-2"><Text.Title size="small" className="text-slate-900">Kết quả theo ngày</Text.Title><Text size="xSmall" className="text-slate-500">Bấm vào ngày để xem chi tiết thu, chi.</Text>{report.daily.length ? <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white"><DashboardList title="Kết quả theo ngày">{report.daily.map((day) => <button type="button" key={day.date} onClick={() => void openDay(day.date)} aria-haspopup="dialog" className="grid min-h-11 w-full grid-cols-2 gap-2 p-3 text-left hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700"><Text size="small" className="font-semibold">{formatVietnamDate(`${day.date}T12:00:00+07:00`)}</Text><Text size="small" className={`text-right font-bold ${day.profit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{money(day.profit)}</Text><Text size="xSmall" className="text-slate-500">Thu {money(day.revenue)} · Chi {money(day.productCost + day.expenses)}</Text><Text size="xSmall" className="text-right text-slate-500">Lợi nhuận · Xem chi tiết</Text></button>)}</DashboardList></div> : <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">Chưa có dữ liệu trong kỳ.</div>}</div>
          <div className="space-y-2"><Text.Title size="small" className="text-slate-900">Kết quả theo giờ</Text.Title><Text size="xSmall" className="text-slate-500">Tổng thu theo từng khung giờ, cộng tất cả ngày trong khoảng thời gian đã chọn.</Text>{report.hourly.length ? <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white"><DashboardList title="Kết quả theo giờ">{hourlyTotals.map((hour) => <article key={hour.hour} className="grid grid-cols-2 gap-2 p-3"><Text size="small" className="font-semibold">{`${String(hour.hour).padStart(2, "0")}:00 – ${String(hour.hour + 1).padStart(2, "0")}:00`}</Text><Text size="small" className="text-right font-bold text-emerald-700">{money(hour.revenue)}</Text><Text size="xSmall" className="text-slate-500">Thu {money(hour.revenue)} · Chi {money(hour.productCost + hour.expenses)}</Text><Text size="xSmall" className="text-right text-slate-500">Tổng thu</Text></article>)}</DashboardList></div> : <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">Chưa có dữ liệu trong kỳ.</div>}</div>
          <div className="space-y-2"><div className="flex items-center justify-between gap-2"><Text.Title size="small" className="text-slate-900">Chi phí khác</Text.Title><Text size="xSmall" className="font-semibold text-rose-700">{money(summary?.otherExpenses || 0)}</Text></div>{report.expenses.length ? <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white"><DashboardList title="Chi phí khác">{report.expenses.map((expense) => <article key={expense.id} className="flex items-start justify-between gap-3 p-3"><div className="min-w-0"><Text size="small" className="font-semibold text-slate-900">{expense.category}</Text><Text size="xSmall" className="mt-1 block break-words text-slate-500">{expense.note || formatVietnamDate(expense.spentAt)}</Text></div><Text size="small" className="shrink-0 font-semibold text-rose-700">{money(expense.amount)}</Text></article>)}</DashboardList></div> : <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">Chưa có khoản chi khác.</div>}</div>
        </section>
      </>}
    </main>

    <Sheet visible={!!selectedDay} onClose={closeDay} autoHeight swipeToClose>
      <Box className="max-h-[85dvh] overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
        <div className="flex items-center justify-between gap-3">
          <Text.Title size="small">Thu, chi ngày {selectedDay && formatVietnamDate(`${selectedDay}T12:00:00+07:00`)}</Text.Title>
          <button type="button" aria-label="Đóng chi tiết ngày" onClick={closeDay} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-700"><Icon icon="zi-close" /></button>
        </div>
        <Text size="xSmall" className="mt-1 block text-slate-500">Theo phạm vi giờ đã áp dụng trên Dashboard. Tổng chi gồm giá vốn hàng đã bán và chi phí khác, không phải tổng tiền xuất quỹ.</Text>
        {dayLoading ? <div role="status" className="flex items-center justify-center gap-2 py-10"><Spinner /><span>Đang tải chi tiết...</span></div> : dayError ? <div role="alert" className="space-y-3 py-6"><p className="text-sm text-rose-700">{dayError}</p><button type="button" onClick={() => void openDay(selectedDay)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">Thử lại</button></div> : dayReport && <div className="mt-4 space-y-5">
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["Tổng thu", money(dayReport.summary.totalRevenue)],
              ["Hóa đơn đã thanh toán", dayReport.summary.paidBills],
              ["Giá vốn hàng đã bán", money(dayReport.summary.goodsCost)],
              ["Chi phí khác", money(dayReport.summary.otherExpenses)],
              ["Tổng chi", money(dayReport.summary.totalExpenses)],
              ["Lợi nhuận", money(dayReport.summary.profit)],
            ].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 break-words text-base font-bold text-slate-900">{value}</dd></div>)}
          </dl>
          <section className="space-y-2">
            <Text.Title size="small">Kết quả theo mặt hàng</Text.Title>
            <Text size="xSmall" className="text-slate-500">Doanh thu được phân bổ theo số tiền hóa đơn đã thanh toán.</Text>
            {dayReport.products.length ? <DashboardList title="Kết quả theo mặt hàng trong ngày">{dayReport.products.map((product) => <article key={product.productId} className="space-y-2 rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-semibold text-slate-900">{product.name}</h3><span className="text-xs text-slate-600">{product.outputQuantity.toLocaleString("vi-VN")} {product.unitLabel}</span></div>
              <dl className="grid grid-cols-3 gap-2 text-sm"><div><dt className="text-xs text-slate-500">Doanh thu</dt><dd className="break-words font-semibold text-emerald-800">{money(product.revenue)}</dd></div><div><dt className="text-xs text-slate-500">Giá vốn</dt><dd className="break-words font-semibold text-rose-800">{money(product.cost)}</dd></div><div><dt className="text-xs text-slate-500">Lợi nhuận</dt><dd className={`break-words font-semibold ${product.profit >= 0 ? "text-emerald-800" : "text-rose-800"}`}>{money(product.profit)}</dd></div></dl>
            </article>)}</DashboardList> : <p className="py-3 text-sm text-slate-500">Không có mặt hàng được bán trong khoảng thời gian này.</p>}
          </section>
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><Text.Title size="small">Chi phí khác trong ngày ({dayReport.expenses.length})</Text.Title>{dayReport.expenses.length > 0 && <Text size="small" className="font-semibold text-rose-800">{money(dayReport.summary.otherExpenses)}</Text>}</div>
            {dayReport.expenses.length ? <DashboardList title="Chi phí khác trong ngày">{dayReport.expenses.map((expense) => <article key={expense.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3"><div className="min-w-0"><h3 className="break-words text-sm font-semibold text-slate-900">{expense.category}</h3><p className="mt-1 text-xs text-slate-500">{formatVietnamDateTime(expense.spentAt)}</p>{expense.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{expense.note}</p>}</div><span className="shrink-0 text-sm font-semibold text-rose-800">{money(expense.amount)}</span></article>)}</DashboardList> : <p className="py-3 text-sm text-slate-500">Không có khoản chi khác trong khoảng thời gian này.</p>}
          </section>
        </div>}
      </Box>
    </Sheet>

    <Sheet visible={expenseOpen} onClose={() => !saving && setExpenseOpen(false)} autoHeight swipeToClose>
      <Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
        <div className="flex items-center justify-between"><Text.Title size="small">Ghi nhận chi phí khác</Text.Title><button type="button" aria-label="Đóng" onClick={() => setExpenseOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"><Icon icon="zi-close" /></button></div>
        <form onSubmit={(event) => void saveExpense(event)} className="space-y-3">
          <label className="block text-sm font-medium text-slate-700">Số tiền (VNĐ)<input required type="text" inputMode="numeric" value={formatMoneyInput(amount)} onChange={(event) => handleMoneyInput(event, setAmount)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" /></label>
          <label className="block text-sm font-medium text-slate-700">Nhóm chi phí<input required maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Điện nước, nhân sự..." className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" /></label>
          <label className="block text-sm font-medium text-slate-700">Thời điểm chi<input required type="datetime-local" value={spentAt} onChange={(event) => setSpentAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" /></label>
          <label className="block text-sm font-medium text-slate-700">Ghi chú<textarea maxLength={500} rows={2} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base" /></label>
          <button type="submit" disabled={saving} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-rose-700 text-sm font-semibold text-white disabled:opacity-60">{saving && <Spinner />}Lưu khoản chi</button>
        </form>
      </Box>
    </Sheet>
  </Page>;
}
