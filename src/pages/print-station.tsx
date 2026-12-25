import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Icon, Page, Spinner, Text } from "zmp-ui";

import { printBridgeService } from "@/api/services";
import type { PrintJob } from "@/api/pocketbase";
import { useAuth } from "@/contexts/AuthContext";
import { openBillPrint, openSessionBillPrint } from "@/components/bill-print";

function messageOf(error: unknown) {
  const value = error as { response?: { message?: string; data?: { error?: string } }; message?: string };
  return value?.response?.data?.error || value?.response?.message || value?.message || "Không thể xử lý lệnh in.";
}

function loadStationId() {
  try {
    const saved = localStorage.getItem("billiard:print-station-id:v1");
    if (saved) return saved;
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `station-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem("billiard:print-station-id:v1", id);
    return id;
  } catch {
    return `station-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export default function PrintStationPage() {
  const { user, storeName, logout } = useAuth();
  const navigate = useNavigate();
  const [stationId, setStationId] = useState("");
  const [connected, setConnected] = useState(false);
  const [working, setWorking] = useState(false);
  const [lastJob, setLastJob] = useState<PrintJob | null>(null);
  const [error, setError] = useState("");
  const runningRef = useRef(false);
  const storeNameRef = useRef(storeName);
  storeNameRef.current = storeName;

  useEffect(() => setStationId(loadStationId()), []);

  useEffect(() => {
    if (!stationId || user?.role !== "print_station") return;
    let active = true;
    let timer = 0;
    const poll = async () => {
      if (!active || runningRef.current) return;
      runningRef.current = true;
      let claimed: PrintJob | null = null;
      let nextDelay = 2000;
      try {
        const response = await printBridgeService.claim(stationId);
        if (!active) return;
        setConnected(true);
        setError("");
        claimed = response.job;
        if (claimed) {
          setWorking(true);
          setLastJob(claimed);
          nextDelay = 1000;
          await printBridgeService.update(claimed.id, "printing");
          const content = await printBridgeService.getJobContent(claimed.id);
          let printed = false;
          if (content.printType === "inventory") {
            const agent = (window as Window & { h2PrintAgent?: { printHtml: (html: string) => Promise<boolean> } }).h2PrintAgent;
            if (!agent) throw new Error("Print Agent chưa sẵn sàng.");
            printed = await agent.printHtml(content.html);
          } else if (content.printType === "bill") {
            printed = await openBillPrint(content.bill, storeNameRef.current, { waitUntilPrinted: true });
          } else {
            printed = await openSessionBillPrint(content.summary, storeNameRef.current, { waitUntilPrinted: true });
          }
          if (!printed) throw new Error("Không thể gửi bill tới máy in.");
          const result = await printBridgeService.update(claimed.id, "printed");
          if (active) {
            setLastJob(result.job);
            setWorking(false);
          }
        }
      } catch (pollError) {
        if (active) {
          setConnected(Boolean(claimed));
          setError(messageOf(pollError));
          setWorking(false);
        }
        if (claimed) {
          try {
            const failed = await printBridgeService.update(claimed.id, "failed", messageOf(pollError));
            if (active) setLastJob(failed.job);
          } catch {
            // A lost connection leaves the job recoverable for retry after the station reconnects.
          }
        }
      } finally {
        runningRef.current = false;
        if (active) timer = window.setTimeout(poll, nextDelay);
      }
    };
    void poll();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void poll();
      }
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [stationId, user?.role]);

  if (user?.role !== "print_station") {
    return <Page className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Box className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <Icon icon="zi-warning" className="text-amber-600" size={32} />
        <Text.Title size="small">Tài khoản này không phải trạm in</Text.Title>
        <Text size="small" className="block text-slate-600">Hãy đăng nhập bằng tài khoản trạm in đã tạo trong PocketBase.</Text>
        <button type="button" onClick={() => navigate("/home", { replace: true })} className="min-h-11 w-full rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">Về ứng dụng</button>
      </Box>
    </Page>;
  }

  const statusText = working ? "Đang in hóa đơn" : connected ? "Đang chờ lệnh in" : "Đang kết nối máy chủ";

  return <Page className="min-h-screen bg-slate-50 p-4 text-slate-900">
    <main className="mx-auto flex min-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col justify-center gap-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <header className="flex items-start gap-4">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${connected ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
            {connected ? <Icon icon="zi-print" size={24} /> : <Spinner />}
          </div>
          <div className="min-w-0 flex-1">
            <Text.Title size="small" className="block">Trạm in Billiards</Text.Title>
            <Text size="small" className="mt-1 block text-slate-600">{storeName || "Cửa hàng"} · {user.fullname || user.username}</Text>
          </div>
          <button type="button" aria-label="Đăng xuất trạm in" title="Đăng xuất" onClick={() => { logout(); navigate("/login", { replace: true }); }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <Icon icon="zi-close" />
          </button>
        </header>

        <div role="status" aria-live="polite" className={`mt-6 flex items-center gap-3 rounded-xl border p-4 ${connected ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-500"}`} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{statusText}</div>
            <div className="mt-1 text-xs opacity-80">Máy in mặc định của Windows · Kết nối qua USB</div>
          </div>
        </div>

        {error && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
        {lastJob && <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Lệnh gần nhất</div>
          <div className="mt-1 text-sm font-semibold">Bill {lastJob.billId}</div>
          <div className="mt-1 text-xs text-slate-600">{lastJob.status === "printed" ? "Trình duyệt đã hoàn tất thao tác in" : working ? "Đang xử lý trên trạm này" : lastJob.status}</div>
        </div>}

        <div className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
          Giữ trang này mở để nhận lệnh từ điện thoại. Không đóng Chrome hoặc tắt máy tính trong lúc in.
        </div>
      </section>
    </main>
  </Page>;
}
