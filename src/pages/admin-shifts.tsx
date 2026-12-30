import { useEffect, useMemo, useState } from "react";
import { Icon, Page, Spinner, Text, useSnackbar } from "zmp-ui";
import { useNavigate } from "react-router-dom";
import { shiftService, staffAdminService } from "@/api/services";
import type { ShiftSummary, StaffAccount } from "@/api/pocketbase";
import { useAuth } from "@/contexts/AuthContext";
import { formatVietnamDateTime } from "@/utils/format";
import AdminNav from "@/components/admin-nav";

const money = (value: number) => `${Math.round(Number(value || 0)).toLocaleString("vi-VN")}đ`;
const numberValue = (value: string) => Math.max(0, Number(value.replace(/[^\d-]/g, "")) || 0);
const inputClass = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900";

function Amount({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<input inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value.replace(/[^\d]/g, ""))} className={`${inputClass} mt-1`} placeholder="0" /></label>;
}

function ShiftCard({ shift }: { shift: ShiftSummary }) {
  const difference = Number(shift.difference || 0);
  return <article className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div><Text size="small" className="font-semibold">Ca {formatVietnamDateTime(shift.startedAt)}{shift.closedAt ? ` - ${formatVietnamDateTime(shift.closedAt)}` : ""}</Text><Text size="xSmall" className="mt-1 block text-slate-500">{shift.members.map((member) => member.fullname || member.username).join(", ") || "Chưa có nhân viên"}</Text></div><span className={`text-sm font-bold ${difference < 0 ? "text-rose-700" : difference > 0 ? "text-amber-700" : "text-emerald-700"}`}>{difference < 0 ? "Thiếu " : difference > 0 ? "Thừa " : "Khớp "}{money(Math.abs(difference))}</span></div><div className="mt-3 grid grid-cols-2 gap-2 text-sm"><div>Tổng lý thuyết<strong className="ml-2">{money(shift.theoreticalTotal)}</strong></div><div>Tiền giao ca<strong className="ml-2">{money(shift.handedTotal)}</strong></div></div></article>;
}

export default function AdminShiftsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openSnackbar } = useSnackbar();
  const isAllowed = user?.role === "admin" || user?.role === "staff";
  const [current, setCurrent] = useState<ShiftSummary | null>(null);
  const [options, setOptions] = useState<StaffAccount[]>([]);
  const [history, setHistory] = useState<ShiftSummary[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [values, setValues] = useState({ openingCash: "", handoverOther: "", actualAccount: "", actualCash: "", actualOther: "", revenueOther: "" });
  const [revenueOverrideEnabled, setRevenueOverrideEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const update = (key: keyof typeof values, value: string) => setValues((old) => ({ ...old, [key]: value }));
  const effectiveRevenue = revenueOverrideEnabled ? numberValue(values.revenueOther) : Number(current?.revenue || 0);
  const theoretical = useMemo(() => numberValue(values.openingCash) + effectiveRevenue + numberValue(values.handoverOther), [values, effectiveRevenue]);
  const handed = useMemo(() => numberValue(values.actualAccount) + numberValue(values.actualCash) + numberValue(values.actualOther), [values]);
  const difference = handed - theoretical;

  const load = async () => {
    setLoading(true);
    try { const [now, past] = await Promise.all([shiftService.current(), shiftService.history()]); setCurrent(now.shift); setOptions(now.options || []); setHistory(past.items || []); if (now.shift) { setSelectedMembers(now.shift.members.map((member) => member.userId)); setValues((old) => ({ ...old, openingCash: String(now.shift?.openingCash || "") })); } else setSelectedMembers((now.options || []).filter((item) => item.active).map((item) => item.id)); }
    catch (error: any) { openSnackbar({ text: error?.response?.data?.error || error?.message || "Không thể tải dữ liệu ca", type: "error", position: "top" }); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (!isAllowed) { navigate("/", { replace: true }); return; } void load(); }, [isAllowed]);
  const closeShift = async () => {
    if (!current && user?.role !== "admin") return openSnackbar({ text: "Admin cần mở ca đầu tiên", type: "error", position: "top" });
    if (!selectedMembers.length) return openSnackbar({ text: "Hãy chọn ít nhất một nhân viên cho ca mới", type: "error", position: "top" });
    setBusy(true);
    try { if (user?.role === "admin") await shiftService.saveOptions(selectedMembers); await shiftService.close({ openingCash: numberValue(values.openingCash), handoverOther: numberValue(values.handoverOther), actualAccount: numberValue(values.actualAccount), actualCash: numberValue(values.actualCash), actualOther: numberValue(values.actualOther), revenueOverrideEnabled, revenueOverride: numberValue(values.revenueOther), memberIds: selectedMembers }); openSnackbar({ text: "Đã giao ca và mở ca mới", type: "success", position: "top" }); await load(); setValues((old) => ({ ...old, handoverOther: "", actualAccount: "", actualCash: "", actualOther: "", revenueOther: "" })); setRevenueOverrideEnabled(false); }
    catch (error: any) { openSnackbar({ text: error?.response?.data?.error || error?.message || "Không thể giao ca", type: "error", position: "top" }); }
    finally { setBusy(false); }
  };
  if (!isAllowed) return null;
  return <Page className="min-h-screen bg-slate-50 pb-20"><AdminNav /><main className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4"><header className="flex items-center gap-3"><button type="button" onClick={() => navigate(-1)} aria-label="Quay lại" className="flex h-10 w-10 items-center justify-center rounded-lg bg-white shadow-sm"><Icon icon="zi-arrow-left" /></button><div><Text.Title size="small">Giao ca</Text.Title><Text size="xSmall" className="text-slate-500">Đối soát và chuyển sang ca mới</Text></div></header>{loading ? <div className="flex justify-center py-12"><Spinner /></div> : <><section className="grid gap-4 lg:grid-cols-2"><div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"><Text.Title size="small">Bàn giao</Text.Title><Amount label="Tiền mặt đầu ca" value={values.openingCash} onChange={(v) => update("openingCash", v)} /><div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="flex justify-between"><span>Doanh thu trong ca</span><strong>{money(effectiveRevenue)}</strong></div><label className="mt-3 flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={revenueOverrideEnabled} onChange={(event) => setRevenueOverrideEnabled(event.target.checked)} />Số khác</label>{revenueOverrideEnabled && <Amount label="Doanh thu thay thế" value={values.revenueOther} onChange={(v) => update("revenueOther", v)} />}</div><Amount label="Tiền khác" value={values.handoverOther} onChange={(v) => update("handoverOther", v)} /><div className="flex justify-between border-t pt-3 text-base font-bold"><span>Tổng tiền lý thuyết</span><span>{money(theoretical)}</span></div></div><div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"><Text.Title size="small">Chốt ca</Text.Title><Amount label="Tiền tài khoản thực tế" value={values.actualAccount} onChange={(v) => update("actualAccount", v)} /><Amount label="Tiền mặt" value={values.actualCash} onChange={(v) => update("actualCash", v)} /><Amount label="Tiền khác" value={values.actualOther} onChange={(v) => update("actualOther", v)} /><div className="flex justify-between border-t pt-3 text-base font-bold"><span>Tiền giao ca</span><span>{money(handed)}</span></div><div className={`rounded-lg p-3 text-center text-sm font-bold ${difference < 0 ? "bg-rose-50 text-rose-700" : difference > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>{difference < 0 ? "Thiếu " : difference > 0 ? "Thừa " : "Khớp "}{money(Math.abs(difference))}</div></div></section><section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"><Text.Title size="small">Nhân viên ca mới</Text.Title><div className="grid gap-2 sm:grid-cols-2">{options.map((staff) => <label key={staff.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm"><input type="checkbox" checked={selectedMembers.includes(staff.id)} onChange={(event) => setSelectedMembers((old) => event.target.checked ? [...old, staff.id] : old.filter((id) => id !== staff.id))} />{staff.fullname || staff.username}</label>)}</div><button type="button" disabled={busy} onClick={() => void closeShift()} className="min-h-12 w-full rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Đang giao ca..." : "Xác nhận giao ca"}</button></section><section className="space-y-3"><Text.Title size="small">Lịch sử giao ca</Text.Title>{history.length ? history.map((shift) => <ShiftCard key={shift.id} shift={shift} />) : <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Chưa có lịch sử giao ca.</div>}</section></>}</main></Page>;
}
