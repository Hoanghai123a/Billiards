import { useEffect, useState } from "react";
import { Box, Icon, Sheet, Spinner, Text } from "zmp-ui";

import { printBridgeService, tableBillingService } from "@/api/services";
import type { PrintJob, TableBillSessionSummary } from "@/api/pocketbase";
import { openBillPrint, openSessionBillPrint } from "@/components/bill-print";
import { getPrintMode } from "@/utils/print-mode";

export type BillPrintTarget =
  | { type: "bill"; billId: string }
  | { type: "session"; summary: TableBillSessionSummary };

export async function submitBillPrint(target: BillPrintTarget, storeName: string | null) {
  if (getPrintMode() === "direct") {
    if (target.type === "bill") {
      const result = await tableBillingService.recordPrint(target.billId);
      if (!await openBillPrint(result.bill, storeName)) throw new Error("Không thể tạo bản in.");
    } else if (!await openSessionBillPrint(target.summary, storeName)) {
      throw new Error("Không thể tạo bản in tổng.");
    }
    return;
  }

  const billId = target.type === "bill" ? target.billId : target.summary.bills[0]?.id;
  if (!billId) throw new Error("Không tìm thấy bill trong phiên.");
  await printBridgeService.enqueue({ billId, printType: target.type, requestId: newRequestId() });
}

interface BillPrintDialogProps {
  open: boolean;
  target: BillPrintTarget | null;
  storeName: string | null;
  onClose: () => void;
}

const statusLabels: Record<PrintJob["status"], string> = {
  queued: "Đang chờ máy quầy",
  claimed: "Máy quầy đã nhận lệnh",
  printing: "Đang in hóa đơn",
  printed: "Đã in xong",
  failed: "In không thành công",
  cancelled: "Đã hủy lệnh in",
};

const isTerminal = (status: PrintJob["status"]) => ["printed", "failed", "cancelled"].includes(status);

function errorMessage(error: unknown) {
  const value = error as { response?: { message?: string; data?: { error?: string; message?: string } }; message?: string };
  return value?.response?.data?.error
    || value?.response?.data?.message
    || value?.response?.message
    || value?.message
    || "Không thể thực hiện lệnh in.";
}

function newRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `print-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

export default function BillPrintDialog({ open, target, storeName, onClose }: BillPrintDialogProps) {
  const [job, setJob] = useState<PrintJob | null>(null);
  const [stationOnline, setStationOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [printMode] = useState(() => getPrintMode());
  const label = target?.type === "session" ? "bill tổng" : "bill";
  const directPrint = printMode === "direct";

  useEffect(() => {
    if (!open) {
      setJob(null);
      setStationOnline(null);
      setBusy(false);
      setError("");
      setNotice("");
    }
  }, [open, target]);

  useEffect(() => {
    if (!open || !job || isTerminal(job.status)) return;
    let active = true;
    let timer = 0;
    const poll = async () => {
      try {
        const result = await printBridgeService.getStatus(job.id);
        if (!active) return;
        setJob(result.job);
        setStationOnline(result.stationOnline);
        setError("");
        if (!isTerminal(result.job.status)) timer = window.setTimeout(poll, 1600);
      } catch (statusError) {
        if (!active) return;
        setError(errorMessage(statusError));
        timer = window.setTimeout(poll, 3000);
      }
    };
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, job?.id]);

  const printDirectly = async () => {
    if (!target) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await submitBillPrint(target, storeName);
      setNotice("Đã gửi lệnh tới máy in mặc định trên máy quầy.");
    } catch (printError) {
      setError(errorMessage(printError));
    } finally {
      setBusy(false);
    }
  };

  const sendToCounter = async () => {
    if (!target) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const billId = target.type === "bill" ? target.billId : target.summary.bills[0]?.id;
      if (!billId) throw new Error("Không tìm thấy bill trong phiên.");
      const result = await printBridgeService.enqueue({ billId, printType: target.type, requestId: newRequestId() });
      setJob(result.job);
      setStationOnline(result.stationOnline);
    } catch (queueError) {
      setError(errorMessage(queueError));
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    if (!job) return;
    setBusy(true);
    setError("");
    try {
      const result = await printBridgeService.retry(job.id);
      setJob(result.job);
      setStationOnline(result.stationOnline);
    } catch (retryError) {
      setError(errorMessage(retryError));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job) return;
    setBusy(true);
    setError("");
    try {
      const result = await printBridgeService.cancel(job.id);
      setJob(result.job);
    } catch (cancelError) {
      setError(errorMessage(cancelError));
    } finally {
      setBusy(false);
    }
  };

  return <Sheet visible={open} onClose={() => !busy && onClose()} autoHeight swipeToClose={!busy} unmountOnClose>
    <Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Text.Title size="small">In {label}</Text.Title>
          <Text size="xSmall" className="mt-1 block text-slate-500">{directPrint ? "In trực tiếp tại máy quầy" : "Gửi lệnh tới máy trạm để in"}</Text>
        </div>
        <button type="button" aria-label="Đóng" disabled={busy} onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 disabled:opacity-50"><Icon icon="zi-close" /></button>
      </header>

      {job ? <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${job.status === "printed" ? "bg-emerald-100 text-emerald-700" : job.status === "failed" ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-sky-700"}`}>
            {job.status === "printed" ? <Icon icon="zi-check" /> : job.status === "failed" ? <Icon icon="zi-warning" /> : <Spinner />}
          </div>
          <div className="min-w-0 flex-1">
            <div role="status" aria-live="polite" className="text-sm font-semibold text-slate-900">{statusLabels[job.status]}</div>
            <div className="mt-1 break-all text-xs text-slate-500">Mã lệnh {job.id}</div>
          </div>
        </div>
        {stationOnline !== null && <div className={`rounded-lg px-3 py-2 text-xs ${stationOnline ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{stationOnline ? "Trạm in đang kết nối" : "Trạm in chưa kết nối"}</div>}
        {(job.lastError || error) && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{job.lastError || error}{job.status === "failed" && <div className="mt-1 text-xs">Kiểm tra máy in và bill trước khi thử lại để tránh in trùng.</div>}</div>}
        {job.status === "queued" && <button type="button" disabled={busy} onClick={() => void cancel()} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-50">Hủy lệnh chờ</button>}
        {job.status === "failed" && <button type="button" disabled={busy} onClick={() => void retry()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-50">{busy && <Spinner />}Thử in lại</button>}
        {error && !job.lastError && <div role="alert" className="text-xs text-rose-700">{error}</div>}
      </section> : <>
        <button type="button" disabled={busy} onClick={() => void (directPrint ? printDirectly() : sendToCounter())} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-left text-emerald-900 disabled:opacity-50">
          <Icon icon="zi-print" size={22} />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{directPrint ? "In ngay tại máy quầy" : "Gửi máy trạm để in"}</span><span className="mt-1 block text-xs text-emerald-800">{directPrint ? "Dùng máy in mặc định đã kết nối với máy quầy" : "Máy trạm sẽ nhận lệnh và in bằng máy in USB mặc định"}</span></span>
          {busy && <Spinner />}
        </button>
        {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      </>}

      <button type="button" disabled={busy} onClick={onClose} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-50">Đóng</button>
    </Box>
  </Sheet>;
}
