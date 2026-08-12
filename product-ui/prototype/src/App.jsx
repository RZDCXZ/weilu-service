import { useEffect, useMemo, useState } from "react";
import {
  BottomNav,
  CommandModal,
  DemoJourney,
  EvidenceViewer,
  NotificationPanel,
  ResetSandboxModal,
  RoleSwitcher,
  SandboxPanel,
  SandboxReminder,
  SearchOverlay,
  Sidebar,
  Toast,
  Topbar,
  sandboxPreviewStates,
} from "./components.jsx";
import { fullJourney, quickJourney, roleConfig, screensById } from "./data.js";
import { DesignCatalog, ExpiredScreen, ModeSelection, PublicLanding, SandboxInit, ScreenRenderer } from "./screens.jsx";

function readRoute() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [path, search = ""] = raw.split("?");
  return { path, params: new URLSearchParams(search) };
}

function go(path) {
  window.location.hash = path.startsWith("/") ? path : `/${path}`;
}

function inferRole(screenId, currentRole = "dispatch") {
  if (screenId.startsWith("WL-SAL")) return "sales";
  if (screenId.startsWith("WL-DSP")) return "dispatch";
  if (screenId.startsWith("WL-ENG")) return "engineer";
  if (screenId.startsWith("WL-WHS")) return "warehouse";
  if (screenId.startsWith("WL-SUP")) return currentRole === "reviewer" && screenId === "WL-SUP05" ? "reviewer" : "supervisor";
  if (screenId.startsWith("WL-CUS")) return currentRole === "customerOperator" ? "customerOperator" : "customerAdmin";
  return currentRole;
}

export function App() {
  const [route, setRoute] = useState(readRoute);
  const [role, setRole] = useState("dispatch");
  const [command, setCommand] = useState(null);
  const [roleSwitcherOpen, setRoleSwitcherOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyMode, setJourneyMode] = useState("quick");
  const [journeyState, setJourneyState] = useState({ activeIndex: 0, completed: [], blocked: false });
  const [sandboxPanelOpen, setSandboxPanelOpen] = useState(false);
  const [sandboxPreview, setSandboxPreview] = useState("active");
  const [sandboxReminderDismissed, setSandboxReminderDismissed] = useState(false);
  const [resetOutcome, setResetOutcome] = useState("success");
  const [resetFlow, setResetFlow] = useState(null);
  const [evidence, setEvidence] = useState(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const handleHash = () => setRoute(readRoute());
    const handleKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setJourneyOpen(false);
        setSandboxPanelOpen(false);
        setRoleSwitcherOpen(false);
        setEvidence(null);
        setCommand(null);
        setResetFlow((current) => current?.phase === "processing" ? current : null);
      }
    };
    window.addEventListener("hashchange", handleHash);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("hashchange", handleHash);
      window.removeEventListener("keydown", handleKey);
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (resetFlow?.phase !== "processing") return undefined;
    const timer = window.setTimeout(() => {
      if (resetFlow.outcome === "failure") {
        setResetFlow((current) => current ? { ...current, phase: "failure" } : null);
        return;
      }
      setResetFlow(null);
      setSandboxPreview("active");
      setSandboxReminderDismissed(false);
      setJourneyState({ activeIndex: 0, completed: [], blocked: false });
      go(`/init/${journeyMode}?reset=1`);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [journeyMode, resetFlow]);

  const pathParts = route.path.split("/").filter(Boolean);
  const routeName = pathParts[0] ?? "home";
  const screenId = routeName === "app" ? pathParts[1] ?? roleConfig[role].defaultScreen : null;

  useEffect(() => {
    if (!screenId || !screensById[screenId]) return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    const roleParam = route.params.get("role");
    if (roleParam && roleConfig[roleParam]) {
      setRole(roleParam);
      return;
    }
    setRole((current) => inferRole(screenId, current));
  }, [route.path, screenId]);

  const navigateScreen = (id, forcedRole) => {
    const nextRole = forcedRole ?? inferRole(id, role);
    setRole(nextRole);
    go(`/app/${id}?role=${nextRole}`);
  };

  const actions = useMemo(() => ({
    navigate: navigateScreen,
    openCommand: setCommand,
    showToast: setToast,
    openEvidence: setEvidence,
    openRoleSwitcher: () => setRoleSwitcherOpen(true),
  }), [role]);

  const currentJourney = journeyMode === "full" ? fullJourney : quickJourney;
  const sandboxStatus = sandboxPreviewStates[sandboxPreview] ?? sandboxPreviewStates.active;

  const beginJourney = (mode) => {
    const journey = mode === "full" ? fullJourney : quickJourney;
    const entry = journey[0];
    setJourneyMode(mode);
    setJourneyState({ activeIndex: 0, completed: [], blocked: false });
    setJourneyOpen(true);
    navigateScreen(entry.id, entry.role);
  };

  const completeJourneyStep = (index) => {
    const completed = new Set(journeyState.completed);
    completed.add(index);
    const nextIndex = currentJourney.findIndex((_, candidate) => candidate > index && !completed.has(candidate));
    const fallbackIndex = currentJourney.findIndex((_, candidate) => !completed.has(candidate));
    const activeIndex = nextIndex >= 0 ? nextIndex : fallbackIndex >= 0 ? fallbackIndex : index;
    setJourneyState({ activeIndex, completed: [...completed].sort((a, b) => a - b), blocked: false });
    const nextStep = currentJourney[activeIndex];
    if (nextStep && activeIndex !== index) {
      setRole(nextStep.role);
      navigateScreen(nextStep.id, nextStep.role);
    }
  };

  const confirmCommand = (currentCommand) => {
    setCommand(null);
    setToast(`${currentCommand.title} · 2026-08-09 10:15 · 此前重试将返回同一结果`);
    currentCommand.onConfirmed?.();
    if (currentCommand.nextRole) setRole(currentCommand.nextRole);
    if (currentCommand.next) {
      window.setTimeout(() => navigateScreen(currentCommand.next, currentCommand.nextRole), 180);
    }
  };

  if (routeName === "home") {
    return <PublicLanding onChooseMode={(mode) => go(`/mode/${mode}`)} onOpenCatalog={() => go("/catalog")} />;
  }

  if (routeName === "mode") {
    const mode = pathParts[1] ?? "quick";
    return <ModeSelection selectedMode={mode} onBack={() => go("/")} onSelect={(nextMode, proceed) => go(proceed ? `/init/${nextMode}` : `/mode/${nextMode}`)} />;
  }

  if (routeName === "init") {
    const mode = pathParts[1] ?? "quick";
    return <SandboxInit mode={mode} resetting={route.params.get("reset") === "1"} onBack={() => go(`/mode/${mode}`)} onReady={() => beginJourney(mode)} />;
  }

  if (routeName === "catalog") {
    return <DesignCatalog onBack={() => go("/")} onOpenScreen={(id) => navigateScreen(id)} />;
  }

  if (routeName === "expired") {
    return <ExpiredScreen onBack={() => go("/")} />;
  }

  const mobileRole = ["engineer", "customerAdmin", "customerOperator"].includes(role);
  const currentScreen = screensById[screenId] ?? screensById[roleConfig[role].defaultScreen];

  return (
    <div className={`app-shell ${mobileRole ? "app-shell--mobile-role" : ""}`}>
      <Sidebar
        role={role}
        currentScreen={currentScreen.id}
        onNavigate={navigateScreen}
        onOpenSwitcher={() => setRoleSwitcherOpen(true)}
        onOpenJourney={() => setJourneyOpen(true)}
        journeyProgress={`${journeyState.completed.length} / ${currentJourney.length} 步`}
      />
      <div className="app-column">
        <Topbar
          role={role}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenSwitcher={() => setRoleSwitcherOpen(true)}
          onOpenCatalog={() => go("/catalog")}
          onOpenJourney={() => setJourneyOpen(true)}
          onReset={() => setSandboxPanelOpen(true)}
          sandboxStatus={sandboxStatus}
        />
        {!sandboxReminderDismissed ? <SandboxReminder status={sandboxStatus} onClose={() => setSandboxReminderDismissed(true)} onOpen={() => setSandboxPanelOpen(true)} /> : null}
        <main className="app-main">
          <ScreenRenderer screenId={currentScreen.id} role={role} actions={actions} />
        </main>
        {mobileRole ? <BottomNav role={role} currentScreen={currentScreen.id} onNavigate={navigateScreen} /> : null}
      </div>

      <RoleSwitcher
        open={roleSwitcherOpen}
        currentRole={role}
        onClose={() => setRoleSwitcherOpen(false)}
        onSelect={(nextRole) => {
          setRole(nextRole);
          setRoleSwitcherOpen(false);
          navigateScreen(roleConfig[nextRole].defaultScreen, nextRole);
          setToast(`已切换为 ${roleConfig[nextRole].person} / ${roleConfig[nextRole].label}，旧身份缓存已清除。`);
        }}
      />
      <SearchOverlay
        open={searchOpen}
        query={searchQuery}
        setQuery={setSearchQuery}
        onClose={() => setSearchOpen(false)}
        onSelect={(id) => { setSearchOpen(false); navigateScreen(id); }}
      />
      <NotificationPanel open={notificationsOpen} onClose={() => setNotificationsOpen(false)} onSelect={(id) => { setNotificationsOpen(false); navigateScreen(id); }} />
      <SandboxPanel
        open={sandboxPanelOpen}
        status={sandboxStatus}
        onClose={() => setSandboxPanelOpen(false)}
        onPreview={(nextPreview) => { setSandboxPreview(nextPreview); setSandboxReminderDismissed(false); }}
        resetOutcome={resetOutcome}
        onResetOutcome={setResetOutcome}
        onStartReset={() => { setSandboxPanelOpen(false); setResetFlow({ phase: "impact", outcome: resetOutcome }); }}
        onExpire={() => { setSandboxPanelOpen(false); go("/expired"); }}
      />
      <DemoJourney
        open={journeyOpen}
        mode={journeyMode}
        currentScreen={currentScreen.id}
        activeIndex={journeyState.activeIndex}
        completedSteps={journeyState.completed}
        blocked={journeyState.blocked}
        onClose={() => setJourneyOpen(false)}
        onSelect={(step, index) => {
          if (!journeyState.completed.includes(index)) setJourneyState((current) => ({ ...current, activeIndex: index, blocked: false }));
          setJourneyOpen(false);
          setRole(step.role);
          navigateScreen(step.id, step.role);
        }}
        onComplete={completeJourneyStep}
        onBlock={() => setJourneyState((current) => ({ ...current, blocked: true }))}
        onRecover={() => { setJourneyState((current) => ({ ...current, blocked: false })); setToast("导览步骤已恢复，可继续当前推荐动作。"); }}
      />
      <ResetSandboxModal
        flow={resetFlow}
        onClose={() => setResetFlow(null)}
        onContinue={() => setResetFlow((current) => current ? { ...current, phase: "confirm" } : null)}
        onConfirm={() => setResetFlow((current) => current ? { ...current, phase: "processing" } : null)}
        onRetry={() => setResetFlow((current) => current ? { ...current, phase: "confirm" } : null)}
      />
      <CommandModal command={command} onClose={() => setCommand(null)} onConfirm={confirmCommand} />
      <EvidenceViewer asset={evidence} onClose={() => setEvidence(null)} />
      <Toast message={toast} onClose={() => setToast("")} />
    </div>
  );
}
