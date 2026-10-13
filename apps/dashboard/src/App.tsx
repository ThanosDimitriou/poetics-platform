import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { lazy, Suspense } from "react";
import { OrbBackground } from "./components/OrbBackground";

// Lazy-load all routes — splits landing vs app bundles so visitors only download what they need
const Index = lazy(() => import("./pages/Index"));
const LandingPage = lazy(() => import("./pages/LandingPage"));
const BookingPage = lazy(() => import("./pages/BookingPage"));
const UnsubscribePage = lazy(() => import("./pages/UnsubscribePage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const RequestAccessPage = lazy(() => import("./pages/RequestAccessPage"));
const InviteAcceptPage = lazy(() => import("./pages/InviteAcceptPage"));
const PlatformDashboard = lazy(() => import("./pages/PlatformDashboard"));
const PlatformOrgPage = lazy(() => import("./pages/PlatformOrgPage"));


const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Realtime subscriptions keep data fresh — no polling, no refetch on focus.
      // Long staleTime + gcTime so switching tabs shows cached data instantly
      // (silent background refresh) instead of skeleton loaders.
      staleTime: 5 * 60_000,
      gcTime: Infinity,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

const App = () => (
  <ThemeProvider attribute="class" forcedTheme="dark" defaultTheme="dark" enableSystem={false} storageKey="poetics-theme">
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <OrbBackground />
        <Toaster />
        <Sonner />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Suspense fallback={<div className="min-h-screen bg-background" />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/app" element={<Index />} />
              <Route path="/app/timeslots" element={<Index />} />
              <Route path="/app/control" element={<Index />} />
              <Route path="/app/events" element={<Index />} />
              <Route path="/app/experiences" element={<Index />} />
              <Route path="/app/floor-map" element={<Index />} />
              <Route path="/app/devices" element={<Index />} />
              <Route path="/app/guests" element={<Index />} />
              <Route path="/app/reports" element={<Index />} />
              <Route path="/app/settings" element={<Index />} />
              <Route path="/book/:token" element={<BookingPage />} />
              <Route path="/book/:token/:status" element={<BookingPage />} />
              <Route path="/unsubscribe" element={<UnsubscribePage />} />
              <Route path="/request-access" element={<RequestAccessPage />} />
              <Route path="/invite/:token" element={<InviteAcceptPage />} />
              <Route path="/platform" element={<PlatformDashboard />} />
              <Route path="/platform/org/:orgId" element={<PlatformOrgPage />} />

              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
