import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon, Page, Spinner, Text } from "zmp-ui";
import LuckySpinWheelModal from "@/components/lucky-spin-wheel-modal";
import { luckySpinService, type LuckySpinResult, type LuckySpinWheelPrize } from "@/api/services";

export default function LuckySpinPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [result, setResult] = useState<(LuckySpinResult & { prizes: LuckySpinWheelPrize[] }) | null>(null);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) { setError("Mã quay số không hợp lệ."); return; }
    luckySpinService.result(token).then((data) => { setResult({ ...data, prizes: data.prizes || [] }); setWheelOpen(true); }).catch(() => setError("Không tìm thấy lượt quay số."));
  }, [token]);
  const spin = async () => {
    const outcome = await luckySpinService.spin({ token });
    setResult((current) => current ? { ...outcome, prizes: current.prizes } : null);
    return outcome;
  };

  return <Page className="min-h-screen bg-slate-50 px-4 py-8"><main className="mx-auto w-full max-w-md rounded-xl border border-amber-200 bg-white p-5 text-center shadow-sm"><Icon icon="zi-star" className="mx-auto text-amber-500" /><Text.Title size="small" className="mt-2 block">Quay số may mắn</Text.Title>{error ? <Text className="mt-4 block text-rose-600">{error}</Text> : result ? result.status === "pending" ? <><Text size="small" className="mt-2 block text-slate-600">Bạn có một lượt quay từ bill đã thanh toán.</Text><button type="button" onClick={() => setWheelOpen(true)} className="mt-6 min-h-12 w-full rounded-lg bg-amber-500 px-4 text-sm font-semibold text-white">Mở vòng quay</button></> : <div className="mt-5 rounded-lg bg-amber-50 p-4"><Text.Title size="small">{result.status === "won" ? "Chúc mừng bạn!" : "Chúc bạn may mắn lần sau"}</Text.Title><Text className="mt-2 block text-amber-900">{result.prizeName}</Text>{result.prizeCode && <Text size="small" className="mt-3 block text-slate-700">Mã nhận thưởng <strong>{result.prizeCode}</strong></Text>}</div> : <Spinner />}</main>
    {result && <LuckySpinWheelModal open={wheelOpen} result={result} prizes={result.prizes} onSpin={spin} onClose={() => setWheelOpen(false)} />}
  </Page>;
}
