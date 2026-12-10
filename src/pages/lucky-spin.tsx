import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Box, Icon, Page, Spinner, Text, useSnackbar } from "zmp-ui";
import { luckySpinService, type LuckySpinResult } from "@/api/services";

export default function LuckySpinPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [result, setResult] = useState<LuckySpinResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { openSnackbar } = useSnackbar();

  useEffect(() => { if (!token) { setError("Mã quay số không hợp lệ."); return; } luckySpinService.result(token).then(setResult).catch(() => setError("Không tìm thấy lượt quay số.")); }, [token]);
  const spin = async () => { setBusy(true); try { setResult(await luckySpinService.spin({ token })); } catch (reason: any) { openSnackbar({ text: reason?.response?.data?.error || "Không thể quay số", type: "error" }); } finally { setBusy(false); } };

  return <Page className="min-h-screen bg-slate-50 px-4 py-8"><main className="mx-auto w-full max-w-md rounded-xl border border-amber-200 bg-white p-5 text-center shadow-sm"><Icon icon="zi-star" className="mx-auto text-amber-500" /><Text.Title size="small" className="mt-2 block">Quay số may mắn</Text.Title>{error ? <Text className="mt-4 block text-rose-600">{error}</Text> : result?.status === "pending" ? <><Text size="small" className="mt-2 block text-slate-600">Bạn có một lượt quay từ bill đã thanh toán.</Text><button type="button" disabled={busy} onClick={() => void spin()} className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-white disabled:opacity-60">{busy && <Spinner />}{busy ? "Đang quay..." : "Quay ngay"}</button></> : result ? <div className="mt-5 rounded-lg bg-amber-50 p-4"><Text.Title size="small">{result.status === "won" ? "Chúc mừng bạn!" : "Chúc bạn may mắn lần sau"}</Text.Title><Text className="mt-2 block text-amber-900">{result.prizeName}</Text>{result.prizeCode && <Text size="small" className="mt-3 block text-slate-700">Mã nhận thưởng: <strong>{result.prizeCode}</strong></Text>}</div> : <Spinner />}</main></Page>;
}
