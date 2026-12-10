import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AppErrorBoundary } from "@/components/common/app-error-boundary";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LiveProvider } from "@/hooks/use-live";
import { ThemeProvider } from "@/hooks/use-theme";
import { I18nProvider } from "@/i18n";
import { BASE_PATH } from "@/lib/base-path";
import { IdentityProvider } from "@/v2/context/identity";
import { InspectorProvider } from "@/v2/context/inspector";
import { V2Shell } from "@/v2/layout/shell";

const PulsePage = lazy(() => import("@/v2/pages/pulse"));
const ExplorerPage = lazy(() => import("@/v2/pages/explorer"));
const TrendsPage = lazy(() => import("@/v2/pages/trends"));
const LoginPage = lazy(() => import("@/v2/pages/login"));
const HandbookPage = lazy(() => import("@/v2/pages/handbook"));

const PageFallback = () => <Skeleton className="h-96 rounded-2xl" />;

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <LiveProvider>
          <IdentityProvider>
            <TooltipProvider delayDuration={0}>
              <BrowserRouter basename={BASE_PATH || undefined}>
                <InspectorProvider>
                  <AppErrorBoundary>
                    <Routes>
                      <Route element={<V2Shell />}>
                        <Route path="/" element={<Suspense fallback={<PageFallback />}><PulsePage /></Suspense>} />
                        <Route path="/explore" element={<Suspense fallback={<PageFallback />}><ExplorerPage /></Suspense>} />
                        <Route path="/trends" element={<Suspense fallback={<PageFallback />}><TrendsPage /></Suspense>} />
                        <Route path="/login" element={<Suspense fallback={<PageFallback />}><LoginPage /></Suspense>} />
                        <Route path="/handbook" element={<Suspense fallback={<PageFallback />}><HandbookPage /></Suspense>} />
                        {/* Legacy routes redirect cleanly to the v2 structure */}
                        <Route path="/jobs" element={<Navigate to="/explore?tab=jobs" replace />} />
                        <Route path="/nodes" element={<Navigate to="/explore?tab=nodes" replace />} />
                        <Route path="/partitions" element={<Navigate to="/explore?tab=partitions" replace />} />
                        <Route path="/analytics" element={<Navigate to="/trends" replace />} />
                        <Route path="/login-nodes" element={<Navigate to="/login" replace />} />
                        <Route path="/start" element={<Navigate to="/handbook?tab=ssh" replace />} />
                        <Route path="/slurm" element={<Navigate to="/handbook?tab=slurm" replace />} />
                        <Route path="/containers" element={<Navigate to="/handbook?tab=containers" replace />} />
                        <Route path="/project" element={<Navigate to="/handbook?tab=about" replace />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Route>
                    </Routes>
                  </AppErrorBoundary>
                </InspectorProvider>
              </BrowserRouter>
            </TooltipProvider>
          </IdentityProvider>
        </LiveProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
