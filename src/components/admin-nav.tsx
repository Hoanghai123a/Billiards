import { Icon } from "zmp-ui";
import { useLocation, useNavigate } from "react-router-dom";

const links = [
  { path: "/admin/reports", label: "Báo cáo" },
  { path: "/admin/dashboard", label: "Dashboard" },
  { path: "/admin/products", label: "Mặt hàng" },
  { path: "/admin/inventory", label: "Kho" },
  { path: "/admin/staff", label: "Nhân viên" },
  { path: "/admin/attendance", label: "Chấm công" },
  { path: "/admin/bill-history", label: "Lịch sử bill" },
  { path: "/admin/shifts", label: "Giao ca" },
  { path: "/admin/news", label: "Kiểm duyệt bảng tin" },
  { path: "/admin/settings", label: "Cài đặt" },
];

export default function AdminNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return <div className="h-[108px] shrink-0">
    <header className="fixed inset-x-0 top-0 z-30 flex h-[52px] items-center gap-3 border-b border-slate-200 bg-slate-50 px-4">
      <button type="button" aria-label="Quay lại" title="Quay lại" onClick={() => navigate(-1)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 shadow-sm"><Icon icon="zi-arrow-left" /></button>
      <span className="min-w-0 flex-1 text-base font-semibold text-slate-900">Quản trị</span>
    </header>
    <nav aria-label="Quản trị" className="h2-admin-nav fixed inset-x-0 top-[52px] z-[29] flex gap-1 overflow-x-auto border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:justify-center">
      {links.map((link) => {
        const active = link.path === "/admin/reports" ? pathname === "/admin" || pathname === link.path : pathname === link.path || pathname.startsWith(`${link.path}/`);
        return <button key={link.path} type="button" aria-current={active ? "page" : undefined} onClick={() => navigate(link.path)} className={`min-h-10 shrink-0 rounded-md px-3 text-sm font-semibold ${active ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          {link.label}
        </button>;
      })}
    </nav>
  </div>;
}
