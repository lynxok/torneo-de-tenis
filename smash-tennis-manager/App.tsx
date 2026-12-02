
import React, { useEffect, useState, useRef, Suspense, lazy } from 'react';
import { supabase } from './services/supabaseClient';
import { api } from './services/api';
import { UserProfile, UserRole } from './types';
import { AuthPage } from './components/AuthPage';
import { Sidebar } from './components/Sidebar';
import { TUTORIALS, TutorialsPage } from './pages/TutorialsPage';
import { TutorialOverlay } from './components/TutorialOverlay';
import { ToastProvider } from './components/ui/Toast';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { VersionUpdatePrompt } from './components/VersionUpdatePrompt';
import { OrganizerImprovementsModal } from './components/OrganizerImprovementsModal';
import { PlayerImprovementsModal } from './components/PlayerImprovementsModal';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BottomNavBar } from './components/BottomNavBar';
import { soundEffects } from './services/soundEffects';
import { canAccessView } from './utils/permissions';
import { Menu, ShieldAlert, User, Shield, Loader2, GraduationCap } from 'lucide-react';

// Resilient Code-Splitting with auto-retry on new version deployments
function lazyRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  name: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const retryKey = `smash_retry_${name}`;
    const pageHasBeenForceRefreshed = window.sessionStorage.getItem(retryKey);
    try {
      const component = await factory();
      window.sessionStorage.removeItem(retryKey);
      return component;
    } catch (error: any) {
      console.warn(`[Vite Chunk Retry] Chunk loading failed for ${name}. Reloading for latest build...`, error);
      if (!pageHasBeenForceRefreshed) {
        window.sessionStorage.setItem(retryKey, 'true');
        window.location.reload();
        return new Promise(() => {});
      }
      throw error;
    }
  });
}

const Dashboard = lazyRetry(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })), 'Dashboard');
const Tournaments = lazyRetry(() => import('./pages/Tournaments').then(m => ({ default: m.Tournaments })), 'Tournaments');
const TournamentDetails = lazyRetry(() => import('./pages/TournamentDetails').then(m => ({ default: m.TournamentDetails })), 'TournamentDetails');
const Profile = lazyRetry(() => import('./pages/Profile').then(m => ({ default: m.Profile })), 'Profile');
const Rankings = lazyRetry(() => import('./pages/Rankings').then(m => ({ default: m.Rankings })), 'Rankings');
const Players = lazyRetry(() => import('./pages/Players').then(m => ({ default: m.Players })), 'Players');
const Bookings = lazyRetry(() => import('./pages/Bookings').then(m => ({ default: m.Bookings })), 'Bookings');
const Messages = lazyRetry(() => import('./pages/Messages').then(m => ({ default: m.Messages })), 'Messages');
const Reports = lazyRetry(() => import('./pages/Reports').then(m => ({ default: m.Reports })), 'Reports');
const AdminUsers = lazyRetry(() => import('./pages/AdminUsers').then(m => ({ default: m.AdminUsers })), 'AdminUsers');
const AdminInstitutions = lazyRetry(() => import('./pages/AdminInstitutions').then(m => ({ default: m.AdminInstitutions })), 'AdminInstitutions');
const AdminSettings = lazyRetry(() => import('./pages/AdminSettings').then(m => ({ default: m.AdminSettings })), 'AdminSettings');
const PricingAndCommissions = lazyRetry(() => import('./pages/PricingAndCommissions').then(m => ({ default: m.PricingAndCommissions })), 'PricingAndCommissions');
const LandingPage = lazyRetry(() => import('./pages/LandingPage').then(m => ({ default: m.LandingPage })), 'LandingPage');
const CoachDashboard = lazyRetry(() => import('./pages/CoachDashboard').then(m => ({ default: m.CoachDashboard })), 'CoachDashboard');
const BroadcastTV = lazyRetry(() => import('./pages/BroadcastTV').then(m => ({ default: m.BroadcastTV })), 'BroadcastTV');
const MatchmakingBoard = lazyRetry(() => import('./components/MatchmakingBoard').then(m => ({ default: m.MatchmakingBoard })), 'MatchmakingBoard');
const ShopPage = lazyRetry(() => import('./pages/ShopPage').then(m => ({ default: m.ShopPage })), 'ShopPage');

export const VALID_VIEWS = [
  'dashboard',
  'tournaments',
  'tournaments-map',
  'tournament-detail',
  'profile',
  'rankings',
  'players',
  'bookings',
  'open-matches',
  'shop',
  'messages',
  'reports',
  'coach-dashboard',
  'classes',
  'pricing-commissions',
  'admin-users',
  'admin-institutions',
  'admin-settings',
  'tutorials',
  'landing',
  'inicio',
  'tv',
  'broadcast'
];

const AppContent = () => {
  const [session, setSession] = useState<any>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [activeView, setActiveView] = useState<string>(() => {
    try {
      const pathname = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
      if (pathname.includes('/inicio') || pathname.endsWith('/inicio') || params.get('view') === 'inicio' || params.get('view') === 'landing') {
        return 'landing';
      }
    } catch (e) {}
    return 'dashboard';
  });
  const [navData, setNavData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0); // New State for Messages

  // Unauthenticated Navigation State (Landing vs Auth form)
  const [unauthView, setUnauthView] = useState<'landing' | 'auth'>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authRole, setAuthRole] = useState<'player' | 'admin'>('player');

  // Super Admin Debug State - Persisted in sessionStorage across reloads
  const [simulatedRole, setSimulatedRole] = useState<UserRole | null>(() => {
    try {
      const stored = sessionStorage.getItem('smash_simulated_role');
      if (stored === 'superadmin' || stored === 'admin' || stored === 'professor' || stored === 'player' || stored === 'coordinator') {
        return stored as UserRole;
      }
    } catch (e) {}
    return null;
  });
  const [hasSelectedRole, setHasSelectedRole] = useState<boolean>(() => {
    try {
      return Boolean(sessionStorage.getItem('smash_simulated_role_selected'));
    } catch (e) {
      return false;
    }
  });

  // --- TUTORIAL STATE ---
  const [activeTutorialId, setActiveTutorialId] = useState<string | null>(null);
  const [isTutorialActive, setIsTutorialActive] = useState(false);

  // Derived: find the active tutorial definition from the TUTORIALS registry
  const activeTutorialDef = activeTutorialId
    ? TUTORIALS.find((t: any) => t.id === activeTutorialId) ?? null
    : null;

  const handleStartTutorial = (tutorialId: string) => {
    setActiveTutorialId(tutorialId);
    setIsTutorialActive(true);
  };

  const handleTutorialComplete = () => {
    setIsTutorialActive(false);
    setActiveTutorialId(null);
  };

  // DERIVED STATE: Effective User (Real + Simulation)
  const effectiveUser = userProfile ? {
    ...userProfile,
    role: simulatedRole || userProfile.role
  } : null;

  const fetchingProfileUserIdRef = useRef<string | null>(null);
  const fetchingMessagesRef = useRef<boolean>(false);

  // Parse current URL path and return target view + navData
  const parseCurrentUrl = () => {
    const pathname = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
    const params = new URLSearchParams(window.location.search);

    // Root or inicio
    if (pathname === '/' || pathname === '/inicio') {
      return { view: 'landing', navData: null };
    }
    if (pathname === '/login') {
      return { view: 'auth', authMode: 'login' as const, navData: null };
    }
    if (pathname === '/registro') {
      return { view: 'auth', authMode: 'register' as const, navData: null };
    }

    // TV / Broadcast: /tv or /tv/:sedeId
    if (pathname.startsWith('/tv') || pathname.startsWith('/broadcast')) {
      const parts = pathname.split('/').filter(Boolean);
      const sedeOrTournament = parts[1] || params.get('tournament') || params.get('t') || params.get('sede');
      return { view: 'tv', navData: sedeOrTournament || null };
    }

    // App routes: /app/*
    if (pathname.startsWith('/app/')) {
      const sub = pathname.replace('/app/', '');
      const parts = sub.split('/');
      const section = parts[0];
      const param = parts[1];

      if (section === 'inicio') return { view: 'dashboard', navData: null };
      if (section === 'torneos') {
        if (param) return { view: 'tournament-detail', navData: param };
        return { view: 'tournaments', navData: params.get('view') === 'map' ? { view: 'map' } : null };
      }
      if (section === 'ranking') {
        return { view: 'rankings', navData: param || null };
      }
      if (section === 'jugadores') {
        return { view: 'players', navData: param ? { playerId: param } : null };
      }
      if (section === 'perfil') return { view: 'profile', navData: null };
      if (section === 'reservas') return { view: 'bookings', navData: null };
      if (section === 'tienda') return { view: 'shop', navData: null };
      if (section === 'clases') return { view: 'coach-dashboard', navData: null };
      if (section === 'mensajes') return { view: 'messages', navData: null };
    }

    // Admin routes: /admin/*
    if (pathname.startsWith('/admin/')) {
      const sub = pathname.replace('/admin/', '');
      if (sub === 'usuarios') return { view: 'admin-users', navData: null };
      if (sub === 'instituciones') return { view: 'admin-institutions', navData: null };
      if (sub === 'precios') return { view: 'pricing-commissions', navData: null };
      if (sub === 'ajustes') return { view: 'admin-settings', navData: null };
    }

    // Query param fallbacks
    const viewParam = params.get('view');
    const tournamentId = params.get('tournament') || params.get('t');
    if (tournamentId) return { view: 'tournament-detail', navData: tournamentId };
    if (viewParam && VALID_VIEWS.includes(viewParam)) return { view: viewParam, navData: null };

    return { view: 'dashboard', navData: null };
  };

  const getUrlForView = (view: string, data?: any): string => {
    switch (view) {
      case 'landing':
      case 'inicio':
        return '/inicio';
      case 'auth':
        return authMode === 'register' ? '/registro' : '/login';
      case 'dashboard':
        return '/app/inicio';
      case 'tournaments':
        return data?.view === 'map' ? '/app/torneos?view=map' : '/app/torneos';
      case 'tournament-detail':
        return typeof data === 'string' ? `/app/torneos/${data}` : '/app/torneos';
      case 'rankings':
        return typeof data === 'string' ? `/app/ranking/${data}` : '/app/ranking';
      case 'players':
        return data?.playerId ? `/app/jugadores/${data.playerId}` : '/app/jugadores';
      case 'profile':
        return '/app/perfil';
      case 'bookings':
        return '/app/reservas';
      case 'shop':
        return '/app/tienda';
      case 'coach-dashboard':
      case 'classes':
        return '/app/clases';
      case 'messages':
        return '/app/mensajes';
      case 'reports':
        return '/app/reportes';
      case 'pricing-commissions':
        return '/admin/precios';
      case 'admin-users':
        return '/admin/usuarios';
      case 'admin-institutions':
        return '/admin/instituciones';
      case 'admin-settings':
        return '/admin/ajustes';
      case 'tv':
      case 'broadcast':
        return data ? `/tv/${data}` : '/tv';
      default:
        return '/app/inicio';
    }
  };

  useEffect(() => {
    let isMounted = true;
    let bootSettled = false;

    const finishUnauthBoot = () => {
      if (!isMounted || bootSettled) return;
      bootSettled = true;
      window.clearTimeout(bootTimeoutId);
      checkUnauthUrlRedirects();
      setLoading(false);
    };

    const bootTimeoutId = window.setTimeout(() => {
      if (!isMounted || bootSettled) return;
      console.warn('[Auth Boot] Session verification timed out, exiting loading state.');
      finishUnauthBoot();
    }, 8000);

    supabase.auth.getSession()
      .then(({ data: { session }, error }) => {
        if (!isMounted) return;
        if (error) {
          console.warn('[Auth Boot] getSession error:', error.message);
        }
        setSession(session ?? null);
        if (session) {
          checkUrlRedirects();
          fetchProfile(session.user.id).finally(() => {
            bootSettled = true;
            window.clearTimeout(bootTimeoutId);
          });
        } else {
          finishUnauthBoot();
        }
      })
      .catch((err) => {
        console.error('[Auth Boot] getSession failed:', err);
        finishUnauthBoot();
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'INITIAL_SESSION' && !session && bootSettled) return;
      bootSettled = true;
      window.clearTimeout(bootTimeoutId);
      setSession(session);
      if (session) {
        fetchProfile(session.user.id);
        checkUrlRedirects();
      } else {
        setUserProfile(null);
        setLoading(false);
        setSimulatedRole(null);
        setHasSelectedRole(false);
        try {
          sessionStorage.removeItem('smash_simulated_role');
          sessionStorage.removeItem('smash_simulated_role_selected');
        } catch (e) {}
        setUnreadCount(0);
        fetchingProfileUserIdRef.current = null;
        checkUnauthUrlRedirects();
      }
    });

    // Listen for browser Back/Forward (popstate)
    const handlePopState = () => {
      const parsed = parseCurrentUrl();
      setActiveView(parsed.view);
      if (parsed.navData !== undefined) setNavData(parsed.navData);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      isMounted = false;
      window.clearTimeout(bootTimeoutId);
      subscription.unsubscribe();
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const checkUnauthUrlRedirects = () => {
    const parsed = parseCurrentUrl();
    if (parsed.view === 'tv') {
      setUnauthView('tv' as any);
      setActiveView('tv');
      if (parsed.navData) setNavData(parsed.navData);
      return;
    }
    if (parsed.view === 'shop') {
      setUnauthView('shop' as any);
      setActiveView('shop');
      return;
    }
    if (parsed.view === 'auth') {
      setUnauthView('auth');
      if (parsed.authMode) setAuthMode(parsed.authMode);
      return;
    }
    setUnauthView('landing');
    setActiveView('landing');
  };

  const checkUrlRedirects = () => {
    const parsed = parseCurrentUrl();
    setActiveView(parsed.view);
    if (parsed.navData !== undefined) setNavData(parsed.navData);
  };

  // Sync Badge Count with Role Changes (Simulation)
  useEffect(() => {
    if (effectiveUser) {
      fetchUnreadMessages(effectiveUser);
    }
  }, [userProfile?.id, userProfile?.role, simulatedRole]);

  const fetchProfile = async (userId: string) => {
    if (fetchingProfileUserIdRef.current === userId) return;
    fetchingProfileUserIdRef.current = userId;

    try {
      const profile = await api.auth.getUserProfile(userId);
      setUserProfile(profile);
    } catch (e) {
      console.error(e);
    } finally {
      fetchingProfileUserIdRef.current = null;
      setLoading(false);
    }
  };

  const fetchUnreadMessages = async (profile: UserProfile) => {
    if (fetchingMessagesRef.current) return;
    fetchingMessagesRef.current = true;
    try {
      const msgs = await api.messages.getInbox(profile);
      const unread = msgs.filter(m => !m.is_read).length;
      setUnreadCount(unread);
    } catch (e) {
      console.error("Error fetching unread count", e);
    } finally {
      fetchingMessagesRef.current = false;
    }
  };

  const handleLogout = async () => {
    await api.auth.signOut();
    setSession(null);
    setUserProfile(null);
    setActiveView('landing');
    setUnauthView('landing');
    setSimulatedRole(null);
    setHasSelectedRole(false);
    setUnreadCount(0);
    window.history.pushState({}, '', '/inicio');
  };

  const handleSimulateRole = (role: UserRole | null) => {
    setSimulatedRole(role);
    setHasSelectedRole(true);
    try {
      if (role) {
        sessionStorage.setItem('smash_simulated_role', role);
      } else {
        sessionStorage.removeItem('smash_simulated_role');
      }
      sessionStorage.setItem('smash_simulated_role_selected', 'true');
    } catch (e) {}
  };

  const handleNavigate = (view: string, data?: any) => {
    soundEffects.playScoreBeep();

    // Check permissions before allowing navigation
    if (effectiveUser && !canAccessView(effectiveUser.role, view)) {
      console.warn(`[Smash RBAC] Acceso denegado a '${view}' para el rol '${effectiveUser.role}'. Redirigiendo a inicio.`);
      view = 'dashboard';
    }

    setActiveView(view);
    if (data !== undefined) setNavData(data);
    setMobileMenuOpen(false);

    // Update browser URL via History API
    const targetUrl = getUrlForView(view, data);
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({ view, data }, '', targetUrl);
    }

    // Scroll to top on route change
    window.scrollTo(0, 0);

    // Refresh unread count when navigating
    if (effectiveUser) fetchUnreadMessages(effectiveUser);
  };

  const handleDevSuperAdminBypass = () => {
    const debugProfile: UserProfile = {
      id: 'debug-superadmin-001',
      name: 'SuperAdmin',
      lastname: 'Developer',
      email: 'dev@smashtennis.local',
      role: 'superadmin',
      is_approved: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    setSession({
      access_token: 'debug-token-mock',
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: 'debug-refresh-mock',
      user: {
        id: debugProfile.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: debugProfile.email,
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      }
    });
    setUserProfile(debugProfile);
    setLoading(false);
  };

  // STANDALONE LANDING PAGE VIEW (FULL-SCREEN FOR BOTH AUTH & UNAUTH USERS AT /inicio)
  if (activeView === 'landing' || activeView === 'inicio') {
    return (
      <Suspense fallback={<div className="h-screen bg-dark flex items-center justify-center text-primary">Cargando Smash Tenis...</div>}>
        <LandingPage
          user={effectiveUser}
          onOpenAuth={(mode = 'login', role = 'player') => {
            if (effectiveUser) {
              setActiveView('dashboard');
              window.history.pushState({}, '', '/');
            } else {
              setAuthMode(mode);
              setAuthRole(role);
              setUnauthView('auth');
              setActiveView('auth');
            }
          }}
          onNavigateDashboard={() => {
            setActiveView('dashboard');
            window.history.pushState({}, '', '/');
          }}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  if (loading) return <div className="h-screen bg-dark flex items-center justify-center text-primary">Cargando aplicación...</div>;

  if (!session || !userProfile || !effectiveUser) {
    if ((unauthView as any) === 'tv' || activeView === 'tv' || activeView === 'broadcast') {
      return (
        <Suspense fallback={<div className="h-screen bg-slate-950 flex items-center justify-center text-primary font-bold">Cargando Smash Broadcast...</div>}>
          <BroadcastTV
            initialTournamentId={navData}
            onExit={() => {
              setUnauthView('landing');
              setActiveView('landing');
            }}
          />
        </Suspense>
      );
    }

    if ((unauthView as any) === 'shop' || activeView === 'shop') {
      return (
        <Suspense fallback={<div className="h-screen bg-dark flex items-center justify-center text-primary">Cargando Carta del Club...</div>}>
          <div className="min-h-screen bg-dark text-white p-4 md:p-8">
            <ShopPage
              user={null}
              onNavigateToBookings={() => {
                setUnauthView('auth');
                setActiveView('bookings');
              }}
            />
          </div>
        </Suspense>
      );
    }

    if (unauthView === 'landing') {
      return (
        <Suspense fallback={<div className="h-screen bg-dark flex items-center justify-center text-primary">Cargando Smash Tenis...</div>}>
          <LandingPage
            onOpenAuth={(mode = 'login', role = 'player') => {
              setAuthMode(mode);
              setAuthRole(role);
              setUnauthView('auth');
            }}
          />
        </Suspense>
      );
    }

    return (
      <AuthPage
        initialMode={authMode}
        initialRole={authRole}
        onLoginSuccess={() => { }}
        onBackToLanding={() => {
          setUnauthView('landing');
          setActiveView('landing');
        }}
      />
    );
  }

  // Standalone Fullscreen View: Broadcast TV
  if (activeView === 'tv' || activeView === 'broadcast') {
    return (
      <Suspense fallback={<div className="h-screen bg-slate-950 flex items-center justify-center text-primary font-bold">Cargando Smash Broadcast...</div>}>
        <BroadcastTV
          user={effectiveUser}
          initialTournamentId={navData}
          onExit={() => setActiveView('dashboard')}
        />
      </Suspense>
    );
  }

  // INTERCEPTOR: Super Admin Role Selection
  if (userProfile.role === 'superadmin' && !hasSelectedRole) {
    return (
      <div className="min-h-screen bg-dark flex items-center justify-center p-4 animate-in fade-in zoom-in-95 duration-300">
        <div className="w-full max-w-md bg-card border border-white/10 rounded-3xl p-8 shadow-2xl shadow-black/50">
          <div className="flex flex-col items-center mb-8 text-center">
            <div className="w-16 h-16 rounded-full bg-orange-500/20 text-orange-400 border border-orange-500/30 flex items-center justify-center mb-4 shadow-lg shadow-orange-500/10">
              <ShieldAlert size={32} />
            </div>
            <h1 className="text-2xl font-bold text-white mb-2">Bienvenido, Super Admin</h1>
            <p className="text-muted text-sm">Selecciona con qué rol deseas visualizar y operar la plataforma en esta sesión.</p>
          </div>

          <div className="space-y-3">
            <button
              onClick={() => handleSimulateRole(null)}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-orange-500/50 hover:shadow-lg hover:shadow-orange-500/10 transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-orange-500/20 text-orange-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <ShieldAlert size={20} />
              </div>
              <div className="text-left">
                <div className="font-bold text-white group-hover:text-orange-400 transition-colors">Super Admin (Real)</div>
                <div className="text-xs text-muted">Acceso total a todas las funciones y debug.</div>
              </div>
            </button>

            <button
              onClick={() => handleSimulateRole('admin')}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-purple-500/50 hover:shadow-lg hover:shadow-purple-500/10 transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Shield size={20} />
              </div>
              <div className="text-left">
                <div className="font-bold text-white group-hover:text-purple-400 transition-colors">Organizador / Admin</div>
                <div className="text-xs text-muted">Gestión de torneos, canchas y usuarios.</div>
              </div>
            </button>

            <button
              onClick={() => handleSimulateRole('professor')}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-emerald-500/50 hover:shadow-lg hover:shadow-emerald-500/10 transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <GraduationCap size={20} />
              </div>
              <div className="text-left">
                <div className="font-bold text-white group-hover:text-emerald-400 transition-colors">Profesor / Entrenador</div>
                <div className="text-xs text-muted">Gestión de alumnos, clases y avales técnicos.</div>
              </div>
            </button>

            <button
              onClick={() => handleSimulateRole('player')}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-primary/50 hover:shadow-lg hover:shadow-primary/10 transition-all group"
            >
              <div className="w-10 h-10 rounded-lg bg-primary/20 text-primary flex items-center justify-center group-hover:scale-110 transition-transform">
                <User size={20} />
              </div>
              <div className="text-left">
                <div className="font-bold text-white group-hover:text-primary transition-colors">Jugador</div>
                <div className="text-xs text-muted">Vista estándar de usuario final.</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-dark text-slate-100 font-sans overflow-hidden">

      {/* TUTORIAL OVERLAY */}
      <TutorialOverlay
        isActive={isTutorialActive}
        steps={activeTutorialDef?.steps || []}
        onComplete={handleTutorialComplete}
        currentView={activeView}
        onNavigateRequest={(view) => setActiveView(view)}
      />

      {mobileMenuOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 md:hidden" onClick={() => setMobileMenuOpen(false)}></div>
      )}

      <div className={`fixed inset-y-0 left-0 z-50 transform ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:translate-x-0 transition-transform duration-300`}>
        <Sidebar
          role={effectiveUser.role}
          activeView={activeView}
          onNavigate={handleNavigate}
          onLogout={handleLogout}
          unreadCount={unreadCount}
          userName={effectiveUser.name}
          userAvatar={effectiveUser.profile_picture_url}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
      </div>

      <main className="flex-1 flex flex-col h-full overflow-hidden relative">
        <header className="h-16 border-b border-white/10 bg-dark/80 backdrop-blur flex items-center justify-between px-6 sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button className="md:hidden text-muted" onClick={() => setMobileMenuOpen(true)}>
              <Menu size={24} />
            </button>
            <h2 className="font-bold text-lg text-white">
              {(() => {
                const viewLabels: Record<string, string> = {
                  'dashboard': 'Panel General',
                  'tournaments': 'Torneos',
                  'tournament-detail': 'Detalle del Torneo',
                  'tournaments-map': 'Mapa de Torneos',
                  'profile': 'Mi Perfil',
                  'rankings': 'Rankings Oficiales',
                  'players': 'Jugadores & Sparrings',
                  'bookings': 'Reservas de Canchas',
                  'open-matches': 'Partidos Abiertos',
                  'shop': 'Tienda & Buffet',
                  'messages': 'Buzón de Mensajes',
                  'reports': 'Caja & Finanzas',
                  'coach-dashboard': 'Clases & Alumnos',
                  'classes': 'Clases de Tenis',
                  'pricing-commissions': 'Precios & Tarifas',
                  'admin-users': 'Gestión de Usuarios',
                  'admin-institutions': 'Sedes & Instituciones',
                  'admin-settings': 'Ajustes del Sistema',
                  'tutorials': 'Guías & Tutoriales',
                  'tv': 'Modo TV Buffet',
                  'broadcast': 'Modo TV Buffet'
                };
                return viewLabels[activeView] || 'Panel General';
              })()}
            </h2>
          </div>
          <div className="flex items-center gap-4">
            {simulatedRole && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-orange-500/10 border border-orange-500/20 rounded-full">
                <ShieldAlert size={14} className="text-orange-400" />
                <span className="text-xs font-bold text-orange-200">Modo Simulación: {simulatedRole === 'player' ? 'Jugador' : simulatedRole === 'admin' ? 'Organizador' : simulatedRole}</span>
              </div>
            )}
            <div className="text-right hidden sm:block">
              <div className="text-sm font-bold text-white">{effectiveUser.name}</div>
              <div className="text-xs text-muted">
                {effectiveUser.role === 'admin' ? 'Organizador' : effectiveUser.role === 'player' ? 'Jugador' : effectiveUser.role === 'professor' ? 'Profesor' : effectiveUser.role === 'superadmin' ? 'Superadmin' : effectiveUser.role}
              </div>
            </div>
            <div
              className="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-blue-600 flex items-center justify-center text-white font-bold text-lg shadow-lg shadow-primary/20 cursor-pointer overflow-hidden"
              onClick={() => setActiveView('profile')}
            >
              {effectiveUser.profile_picture_url ? (
                <img src={effectiveUser.profile_picture_url} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                effectiveUser.name.charAt(0).toUpperCase()
              )}
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-8 pb-24 md:pb-8">
          <div className="max-w-7xl mx-auto pb-10">
            <ErrorBoundary>
              <Suspense fallback={
                <div className="h-72 flex flex-col items-center justify-center space-y-4">
                  <Loader2 className="animate-spin text-primary" size={40} />
                  <span className="text-xs text-muted font-bold tracking-widest uppercase">Cargando pantalla...</span>
                </div>
              }>
                {activeView === 'dashboard' && <Dashboard user={effectiveUser} onNavigate={handleNavigate} />}
                {activeView === 'tournaments' && <Tournaments user={effectiveUser} onNavigate={handleNavigate} initialState={navData} />}
                {activeView === 'tournaments-map' && <Tournaments user={effectiveUser} onNavigate={handleNavigate} initialState={{ view: 'map' }} />}
                {activeView === 'tournament-detail' && (
                  <TournamentDetails
                    tournamentId={navData}
                    user={effectiveUser}
                    onBack={() => handleNavigate('tournaments')}
                  />
                )}
                {activeView === 'profile' && (
                  <Profile
                    user={effectiveUser}
                    onProfileUpdate={() => fetchProfile(effectiveUser.id)}
                  />
                )}
                {activeView === 'rankings' && <Rankings user={effectiveUser} />}
                {activeView === 'players' && <Players user={effectiveUser} onNavigate={handleNavigate} />}
                {activeView === 'open-matches' && <MatchmakingBoard user={effectiveUser} />}
                {activeView === 'shop' && (
                  <ShopPage
                    user={effectiveUser}
                    onNavigateToBookings={() => handleNavigate('bookings')}
                  />
                )}
                {activeView === 'bookings' && <Bookings user={effectiveUser} />}
                {activeView === 'messages' && (
                  <Messages
                    user={effectiveUser}
                    onRefreshNotifications={() => fetchUnreadMessages(effectiveUser)}
                  />
                )}
                {activeView === 'reports' && <Reports user={effectiveUser} />}
                {(activeView === 'coach-dashboard' || activeView === 'classes') && (
                  <CoachDashboard user={effectiveUser} onNavigate={handleNavigate} />
                )}
                {activeView === 'pricing-commissions' && (
                  <PricingAndCommissions user={effectiveUser} onNavigate={handleNavigate} />
                )}
                {activeView === 'admin-users' && <AdminUsers user={effectiveUser} />}
                {activeView === 'admin-institutions' && <AdminInstitutions user={effectiveUser} />}
                {activeView === 'admin-settings' && <AdminSettings user={effectiveUser} />}

                {/* Tutorial View */}
                {activeView === 'tutorials' && (
                  <TutorialsPage
                    user={effectiveUser}
                    onStartTutorial={handleStartTutorial}
                  />
                )}

                {/* Default Fallback for unmatched/unknown activeView */}
                {!VALID_VIEWS.includes(activeView as any) && (
                  <Dashboard user={effectiveUser} onNavigate={handleNavigate} />
                )}
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>
      </main>

      {/* Navegación Móvil Ergonómica Inferior */}
      <BottomNavBar
        activeView={activeView}
        onNavigate={handleNavigate}
        role={effectiveUser.role}
        unreadCount={unreadCount}
      />

      {/* Pop-up inteligente de Novedades y Mejoras Semanales para Organizadores */}
      <OrganizerImprovementsModal user={effectiveUser} onNavigate={handleNavigate} />

      {/* Pop-up de Novedades y Mejoras para Jugadores */}
      <PlayerImprovementsModal user={effectiveUser} onNavigate={handleNavigate} />
    </div>
  );
};

const App = () => (
  <ToastProvider>
    <AppContent />
    <PWAInstallPrompt />
    <VersionUpdatePrompt />
    <CookieConsentBanner />
  </ToastProvider>
);

export default App;
