import { useCallback, useEffect, useState } from "react";
import { Box, Icon, Page, Sheet, Spinner, Text, useSnackbar } from "zmp-ui";
import { useNavigate } from "react-router-dom";
import { auditLogService, staffAdminService } from "@/api/services";
import type { AuditLog, StaffAccount } from "@/api/pocketbase";
import AdminNav from "@/components/admin-nav";
import { useAuth } from "@/contexts/AuthContext";
import { formatVietnamDateTime, fromVietnamDateTimeInput, toVietnamDateTimeInput } from "@/utils/format";

const localNow = () => toVietnamDateTimeInput(new Date().toISOString());
const startOfToday = () => `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())}T00:00`;
const messageOf = (error: any) => error?.response?.message || error?.message || "Không thể tải lịch sử thao tác";
const actionLabel: Record<string, string> = { create: "Tạo mới", update: "Chỉnh sửa", delete: "Xóa", start: "Mở bàn", update_item: "Sửa bill", update_item_time: "Sửa thời gian bill", delete_item: "Xóa mặt hàng", add_item: "Thêm hàng", split_bill: "Tách bill", split_session: "Tách phiên", merge_bills: "Gộp bill", transfer_table: "Chuyển bàn", pay_manual: "Thanh toán", approve_wallet: "Duyệt thanh toán ví", request_wallet: "Yêu cầu thanh toán ví", request_transfer: "Yêu cầu chuyển khoản", queue_done: "Hoàn thành món", queue_cancel: "Hủy món", apply_promotion: "Áp dụng khuyến mại", toggle_pause: "Tạm dừng bill", rename_table: "Đổi tên bàn", configure_layout: "Sắp xếp bàn" };
const money = (value: number) => `${Math.round(Number(value || 0)).toLocaleString("vi-VN")}đ`;
const discountSummary = (details = "") => {
  try {
    const value = JSON.parse(details) as { paymentDiscountType?: string; paymentDiscountValue?: number; paymentDiscountNote?: string };
    if (!value.paymentDiscountType || Number(value.paymentDiscountValue) <= 0) return "";
    const label = value.paymentDiscountType === "amount" ? money(Number(value.paymentDiscountValue)) : `${Number(value.paymentDiscountValue)}%`;
    return `Chiết khấu thanh toán: ${label}${value.paymentDiscountNote ? ` · Ghi chú: ${value.paymentDiscountNote}` : ""}`;
  } catch { return ""; }
};

export default function AdminAuditLogsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openSnackbar } = useSnackbar();
  const [from, setFrom] = useState(startOfToday());
  const [to, setTo] = useState(localNow());
  const [actor, setActor] = useState("");
  const [actions, setActions] = useState<string[]>([]);
  const [actionSheet, setActionSheet] = useState(false);
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingStaff, setLoadingStaff] = useState(true);

  const load = useCallback(async () => {
    if (from > to) { openSnackbar({ text: "Thời điểm bắt đầu không được sau thời điểm kết thúc", type: "warning" }); return; }
    setLoading(true);
    try { const result = await auditLogService.list({ from: fromVietnamDateTimeInput(from), to: fromVietnamDateTimeInput(to), actor, actions }); setLogs(result); }
    catch (error) { openSnackbar({ text: messageOf(error), type: "error" }); }
    finally { setLoading(false); }
  }, [from, to, actor, actions, openSnackbar]);

  useEffect(() => {
    if (user?.role !== "admin") { navigate("/", { replace: true }); return; }
    void load();
    void staffAdminService.list().then((result) => setStaff(result.items.filter((item) => item.role === "staff"))).catch(() => {}).finally(() => setLoadingStaff(false));
    // Chỉ tải lần đầu; thay đổi bộ lọc chỉ áp dụng khi bấm nút tìm kiếm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role, navigate]);

  if (user?.role !== "admin") return null;
  return <Page className="min-h-screen bg-slate-50 pb-8"><AdminNav /><main className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4">
    <header><Text.Title size="small" className="text-slate-900">Lịch sử thao tác</Text.Title><Text size="xSmall" className="mt-1 block text-slate-500">Theo dõi các thao tác tạo, chỉnh sửa và xóa của nhân viên</Text></header>
    <form onSubmit={(event) => { event.preventDefault(); void load(); }} className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Từ thời điểm<input required type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" /></label><label className="text-sm font-medium text-slate-700">Đến thời điểm<input required type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" /></label></div>
      <label className="block text-sm font-medium text-slate-700">Nhân viên<select value={actor} onChange={(event) => setActor(event.target.value)} disabled={loadingStaff} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base"><option value="">Tất cả nhân viên</option>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullname || item.username}</option>)}</select></label>
      <div><span className="text-sm font-medium text-slate-700">Tên thao tác</span><button type="button" onClick={() => setActionSheet(true)} className="mt-1 flex min-h-11 w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 text-left text-base text-slate-700"><span>{actions.length ? `Đã chọn ${actions.length} thao tác` : "Tất cả thao tác"}</span><Icon icon="zi-chevron-down" /></button></div>
      <button type="submit" disabled={loading} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-60">{loading && <Spinner />}Xem lịch sử</button>
    </form>
    {loading ? <div className="flex justify-center py-12"><Spinner /></div> : logs.length === 0 ? <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Không có thao tác trong khoảng thời gian đã chọn.</div> : <section className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">{logs.map((log) => <article key={log.id} className="flex items-start gap-3 px-3 py-3"><div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Icon icon="zi-list-1" /></div><div className="min-w-0 flex-1"><Text size="small" className="font-semibold text-slate-900">{actionLabel[log.action] || log.action} · {log.collection}</Text><Text size="xSmall" className="mt-1 block text-slate-500">{formatVietnamDateTime(log.created)} · {log.expand?.actor?.fullname || log.expand?.actor?.username || "Nhân viên"}</Text>{discountSummary(log.details) && <Text size="xSmall" className="mt-1 block break-words text-emerald-700">{discountSummary(log.details)}</Text>}{log.record_id && <Text size="xSmall" className="mt-1 block break-all text-slate-600">Mã bản ghi: {log.record_id}</Text>}</div></article>)}</section>}
  </main><Sheet visible={actionSheet} onClose={() => setActionSheet(false)} autoHeight swipeToClose unmountOnClose><Box className="max-h-[85vh] space-y-3 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4"><div className="flex items-center justify-between"><Text.Title size="small">Chọn thao tác</Text.Title><button type="button" aria-label="Đóng" onClick={() => setActionSheet(false)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"><Icon icon="zi-close" /></button></div><button type="button" onClick={() => setActions(actions.length === Object.keys(actionLabel).length ? [] : Object.keys(actionLabel))} className="min-h-10 text-sm font-semibold text-emerald-800">{actions.length === Object.keys(actionLabel).length ? "Bỏ chọn tất cả" : "Chọn tất cả"}</button><div className="divide-y divide-slate-100">{Object.entries(actionLabel).map(([value, label]) => <label key={value} className="flex min-h-11 items-center gap-3 text-sm text-slate-700"><input type="checkbox" checked={actions.includes(value)} onChange={() => setActions(actions.includes(value) ? actions.filter((item) => item !== value) : [...actions, value])} className="h-4 w-4 accent-emerald-700" />{label}</label>)}</div><button type="button" onClick={() => setActionSheet(false)} className="min-h-11 w-full rounded-lg bg-emerald-700 text-sm font-semibold text-white">Xong</button></Box></Sheet></Page>;
}
