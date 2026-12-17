import { useEffect, useRef, useState } from "react";
import { Icon, Spinner, Text } from "zmp-ui";
import type { LuckySpinResult, LuckySpinWheelPrize } from "@/api/services";

const colors = ["#fbbf24", "#fb7185", "#38bdf8", "#a78bfa", "#34d399", "#f97316", "#60a5fa", "#e879f9"];
const emptyWheelColor = "#cbd5e1";
type Segment = { name: string; index: number; color: string; available: boolean };

const isNoPrize = (prize: LuckySpinWheelPrize) => prize.name.trim().toLowerCase() === "chúc bạn may mắn lần sau";
type Props = {
  open: boolean;
  result: LuckySpinResult;
  prizes: LuckySpinWheelPrize[];
  qrUrl?: string;
  onSpin: () => Promise<LuckySpinResult>;
  onClose: () => void;
};

export default function LuckySpinWheelModal({ open, result, prizes, qrUrl, onSpin, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [displayedResult, setDisplayedResult] = useState<LuckySpinResult | null>(result.status === "pending" ? null : result);
  const [error, setError] = useState("");
  const rotationRef = useRef(0);
  const animationFrameRef = useRef<number | null>(null);
  const segments: Segment[] = prizes.map((prize) => ({
    name: prize.name,
    index: prize.index,
    color: colors[prize.index % colors.length],
    available: isNoPrize(prize) || ((prize.used || 0) < prize.stock && prize.probability > 0),
  }));
  const sectorSize = segments.length ? 360 / segments.length : 360;
  const displayedPrizeName = displayedResult && displayedResult.status === "lost"
    && displayedResult.prizeName === "Chúc bạn may mắn lần sau"
    && !segments.some((segment) => segment.name === displayedResult.prizeName)
    ? "Không trúng thưởng"
    : displayedResult?.prizeName;
  const gradient = segments.map((segment, index) => {
    const start = index * sectorSize;
    return segment.color + " " + start + "deg " + (start + sectorSize) + "deg";
  }).join(", ");

  useEffect(() => () => {
    if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
  }, []);

  const stopAnimation = () => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
  };

  const setFrame = (value: number) => {
    rotationRef.current = value;
    setRotation(value);
  };

  const wait = (duration: number) => new Promise<void>((resolve) => window.setTimeout(resolve, duration));

  const animateTo = (target: number, duration: number) => new Promise<void>((resolve) => {
    const start = rotationRef.current;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setFrame(start + (target - start) * eased);
      if (progress < 1) {
        animationFrameRef.current = window.requestAnimationFrame(tick);
      } else {
        animationFrameRef.current = null;
        resolve();
      }
    };
    animationFrameRef.current = window.requestAnimationFrame(tick);
  });

  const spin = async () => {
    if (busy || result.status !== "pending") return;
    setBusy(true);
    setError("");
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    const startingRotation = rotationRef.current;
    const minimumSpinTime = reducedMotion ? 1400 : 1800;
    const stoppingTurns = reducedMotion ? 2 : 6;
    setSpinning(true);
    {
      const animate = (now: number) => {
        setFrame(startingRotation + (now - startedAt) * 0.72);
        animationFrameRef.current = window.requestAnimationFrame(animate);
      };
      animationFrameRef.current = window.requestAnimationFrame(animate);
    }
    try {
      const outcome = await onSpin();
      await wait(Math.max(0, minimumSpinTime - (performance.now() - startedAt)));
      const selected = segments.find((segment) => segment.index === outcome.prizeIndex)
        || segments.find((segment) => segment.available && segment.name === outcome.prizeName);
      if (selected) {
        const selectedIndex = segments.indexOf(selected);
        const start = selectedIndex * sectorSize;
        const target = (360 - start - sectorSize / 2 + 360) % 360;
        const currentRotation = rotationRef.current;
        const deltaToTarget = (target - (currentRotation % 360) + 360) % 360;
        const finalRotation = currentRotation + 360 * stoppingTurns + deltaToTarget;
        stopAnimation();
        await animateTo(finalRotation, reducedMotion ? 1800 : 3600);
      } else {
        stopAnimation();
        await animateTo(rotationRef.current + 360 * (reducedMotion ? 1 : 4), reducedMotion ? 1200 : 2600);
      }
      setDisplayedResult(outcome);
    } catch (reason: any) {
      stopAnimation();
      setError(reason?.response?.data?.error || reason?.message || "Không thể quay số. Vui lòng thử lại.");
    } finally {
      setSpinning(false);
      setBusy(false);
    }
  };

  if (!open) return null;

  return <div className="fixed inset-0 z-[10000] grid place-items-center bg-slate-950/65 p-4 backdrop-blur-sm">
    <section role="dialog" aria-modal="true" aria-labelledby="lucky-spin-title" className="relative max-h-[calc(100dvh-32px)] w-full max-w-sm overflow-y-auto rounded-3xl border border-amber-200 bg-gradient-to-b from-amber-50 via-white to-white p-5 text-center shadow-2xl">
      <button type="button" aria-label="Đóng popup quay số" onClick={onClose} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-slate-500 shadow-sm"><Icon icon="zi-close" /></button>
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-600"><Icon icon="zi-star" /></div>
      <Text.Title id="lucky-spin-title" size="small" className="mt-2 block pr-8 text-slate-900">Vòng quay may mắn</Text.Title>
      <Text size="xSmall" className="mt-1 block text-slate-500">Chúc bạn nhận được phần thưởng yêu thích</Text>

      <div className="relative mx-auto mt-5 h-[min(72vw,272px)] w-[min(72vw,272px)] max-h-[272px] max-w-[272px]">
        <div className="absolute -top-2 left-1/2 z-20 h-0 w-0 -translate-x-1/2 border-x-[15px] border-t-[28px] border-x-transparent border-t-rose-600 drop-shadow-md" />
        <div className="absolute inset-0 rounded-full border-[9px] border-amber-300 bg-amber-300 p-1.5 shadow-[0_10px_24px_rgba(180,83,9,0.25)]">
          <div className="relative h-full w-full rounded-full border-4 border-white shadow-inner" style={{ background: "conic-gradient(" + (gradient || emptyWheelColor + " 0deg 360deg") + ")", transform: "rotate(" + rotation + "deg)" }}>
            {segments.map((segment, index) => {
              const center = (index + 0.5) * sectorSize * Math.PI / 180;
              const left = 50 + Math.sin(center) * 33;
              const top = 50 - Math.cos(center) * 33;
              return <span key={segment.index + "-label"} className="absolute w-[72px] -translate-x-1/2 -translate-y-1/2 truncate text-[9px] font-bold text-slate-900 drop-shadow-sm" style={{ left: left + "%", top: top + "%", transform: "translate(-50%,-50%)" }}>{segment.name}</span>;
            })}
            <div className={"absolute inset-[34%] flex items-center justify-center rounded-full border-4 border-amber-200 bg-white text-amber-600 shadow-lg" + (spinning ? " animate-pulse" : "")}><Icon icon="zi-star" className="text-3xl" /></div>
          </div>
        </div>
      </div>

      {!segments.length && result.status === "pending" && <Text size="xSmall" className="mt-4 block text-rose-700">Chưa nhận được danh sách giải. Hãy khởi động lại PocketBase rồi tải lại QR quay số.</Text>}
      {displayedResult ? <div aria-live="polite" className={"mt-4 rounded-2xl p-4 " + (displayedResult.status === "won" ? "border border-amber-200 bg-amber-50" : "bg-slate-100")}>
        <Text.Title size="small">{displayedResult.status === "won" ? "Chúc mừng bạn!" : displayedPrizeName === "Chúc bạn may mắn lần sau" ? "Chúc bạn may mắn lần sau" : "Kết quả quay số"}</Text.Title>
        <Text className="mt-1 block font-semibold text-amber-900">{displayedPrizeName}</Text>
        {displayedResult.prizeCode && <Text size="small" className="mt-2 block text-slate-700">Mã nhận thưởng <strong>{displayedResult.prizeCode}</strong></Text>}
      </div> : <div className="mt-4 space-y-2">
        {qrUrl && <img alt="Mã QR để khách tự quay số" className="mx-auto h-28 w-28 rounded-lg border border-slate-200 bg-white p-1" src={"https://quickchart.io/qr?text=" + encodeURIComponent(window.location.origin + qrUrl)} />}
        {error && <Text size="xSmall" className="block text-rose-700">{error}</Text>}
        <button type="button" disabled={busy || !segments.length} onClick={() => void spin()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 text-sm font-bold text-white shadow-md shadow-amber-200 disabled:opacity-60">{busy ? <><Spinner />{spinning ? "Đang quay..." : "Đang mở lượt..."}</> : "Quay ngay"}</button>
      </div>}
    </section>
  </div>;
}
