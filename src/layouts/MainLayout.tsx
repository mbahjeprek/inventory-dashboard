import { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Menu, Eye } from "lucide-react";
import { api } from "../lib/api";
import { Sidebar } from "../components/Sidebar";
import { PinjamanBanner, PinjamanNotif } from "../components/PinjamanBanner";
import { SessionExpiredModal } from "../components/SessionExpiredModal";
import { useOpenPinjaman } from "../hooks/useOpenPinjaman";
import { useTableDragScroll } from "../hooks/useDragScroll";
import { StatusUpdateBanner, useStatusUpdate } from "../components/StatusUpdate";
import { useAuth } from "../context/AuthContext";
import { ChatWidget } from "../components/ChatWidget";
import { PersetujuanReminder } from "../components/PersetujuanReminder";
import { usePersetujuan } from "../hooks/usePersetujuan";

export function MainLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const refreshPinjaman = useOpenPinjaman((s) => s.refresh);
  const refreshStatus = useStatusUpdate((s) => s.refresh);
  const refreshPersetujuan = usePersetujuan((s) => s.refresh);
  const { refresh: refreshUser, user } = useAuth();
  // Every list table can be dragged with the mouse, up / down and sideways.
  useTableDragScroll();


  // Close the phone drawer once a menu item has navigated somewhere; open loans are re-read so the
  // warnings follow a loan made or returned a moment ago.
  useEffect(() => {
    setMobileOpen(false);
    refreshPinjaman();
    refreshStatus();
    refreshUser();
    refreshPersetujuan();
  }, [location.pathname, refreshPinjaman, refreshStatus, refreshUser, refreshPersetujuan]);

  return (
    <div className="flex min-h-screen bg-[var(--bg-page)]">
      <Sidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="md:hidden sticky top-0 z-30 flex items-center gap-3 px-4 py-3 bg-[var(--bg-sidebar)] text-white shadow">
          <button onClick={() => setMobileOpen(true)} title="Buka menu" className="p-1.5 -ml-1.5 rounded-md hover:bg-white/10">
            <Menu size={20} />
          </button>
          <img src="/logo-agro.png" alt="Agro" className="w-6 h-6 object-contain" />
          <span className="font-semibold text-sm">Management Inventory Agro</span>
        </header>

        {(user?.lihatOleh || user?.wakilOleh) && (
          <div className="sticky top-0 z-40 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm bg-[var(--accent-amber-bg)] border-b border-[var(--accent-amber-border)] text-[var(--text-primary)]">
            <Eye size={16} className="text-[var(--accent-amber)]" />
            {user.wakilOleh ? (
              <span>
                <b>Bertindak mewakili {user.username}</b> - yang Anda simpan tercatat sebagai "<b>{user.nama}</b>".
              </span>
            ) : (
              <span>
                Melihat sebagai <b>{user.nama}</b> ({user.username}) - hanya melihat, tidak bisa menyimpan.
              </span>
            )}
            <button
              onClick={async () => {
                await api.viewAs(0);
                window.location.href = "/users";
              }}
              className="ml-auto px-3 py-1 rounded-md bg-[var(--primary)] text-white text-xs font-semibold hover:bg-[var(--primary-dark)]"
            >
              Kembali ke akun saya
            </button>
          </div>
        )}
        <main className="flex-1 min-w-0 p-4 pb-24 md:p-6 md:pb-24">
          <StatusUpdateBanner />
          <PinjamanBanner />
          <Suspense fallback={<div className="py-10 text-center text-sm text-[var(--text-muted)]">Memuat...</div>}>
            <Outlet />
          </Suspense>
        </main>
        <PinjamanNotif />
        {/* Chat (its unread check every 20 s also keeps the account "online" while a tab is open). */}
        <ChatWidget />
        <SessionExpiredModal />
        <PersetujuanReminder />
      </div>
    </div>
  );
}
