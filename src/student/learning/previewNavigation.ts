import type { Language } from '../classroom/presentation/presentationContent';
import type { CosmicWorld, WorldView } from '../missions/world/cosmicWorldState';

export const destinations = ['home','revision','practice','classroom','cosmic','progress'] as const;
export type Page = typeof destinations[number];
export type Travel = Page | 'back';
export type Route = { page: Page; history: Page[]; restore?: Page };
export const landing: Route = { page:'home', history:[] };

export function allowed(page: Page, ready: boolean) {
  return destinations.includes(page) && (ready || page === 'home' || page === 'cosmic' || page === 'progress');
}

export function navigate(route: Route, target: Travel, ready: boolean): Route | undefined {
  const { history, page } = route;
  if (target === page) return;
  if (target === 'home') return { ...landing, restore:history[1] ?? page };
  if (target === 'back') {
    const previous = history.filter(p => allowed(p,ready));
    if (!previous.length) return;
    return { page:previous[previous.length-1], history:previous.slice(0,-1), restore:page };
  }
  if (!allowed(target,ready)) return;
  // Keep the path bounded even when a learner alternates between two screens.
  return { page:target, history:[...history.filter(p => p !== target),page] };
}

type Binding = { route: Route; ready: boolean; lang: Language };
export function bindNavigation(binding: Binding, current: { current: Binding | null },
  publish: (next: Route, lang: Language) => void) {
  return (target: Travel, world?: CosmicWorld, view?: WorldView) => {
    if (current.current !== binding) return false;
    if (binding.route.page !== 'cosmic' && (world || view)) return false;
    if (binding.route.page === 'cosmic' &&
      (!world || !view || view.active || view.mode === 'mission' || world.snapshot() !== view)) return false;
    const next = navigate(binding.route,target,binding.ready);
    if (!next) return false;
    current.current = null;
    publish(next,view?.lang ?? binding.lang);
    return true;
  };
}
