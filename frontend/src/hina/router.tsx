// Stands in for react-router-dom in the Hina build only. Hina's shell already has a router and mounts Bunko
// under /app/bunko, so Bunko's absolute paths ("/shelves") gain that prefix on the way out and lose it on the
// way back. Everything else is the shell's own router.
import { forwardRef, useCallback, useMemo } from 'react';
import {
  Link as HostLink,
  NavLink as HostNavLink,
  Navigate as HostNavigate,
  useLocation as useHostLocation,
  useNavigate as useHostNavigate,
  type LinkProps,
  type NavigateFunction,
  type NavigateOptions,
  type NavigateProps,
  type NavLinkProps,
  type To,
} from 'hina-shared-router';

export { BrowserRouter, Outlet, Route, Routes, useOutletContext, useParams, useSearchParams } from 'hina-shared-router';

export const MOUNT = '/app/bunko';

export function mounted(to: To): To {
  if (typeof to === 'string') return to.startsWith('/') ? `${MOUNT}${to}` : to;
  return to.pathname?.startsWith('/') ? { ...to, pathname: `${MOUNT}${to.pathname}` } : to;
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ to, ...props }, ref) {
  return <HostLink ref={ref} to={mounted(to)} {...props} />;
});

export const NavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function NavLink({ to, ...props }, ref) {
  return <HostNavLink ref={ref} to={mounted(to)} {...props} />;
});

export function Navigate({ to, ...props }: NavigateProps) {
  return <HostNavigate to={mounted(to)} {...props} />;
}

export function useNavigate(): NavigateFunction {
  const navigate = useHostNavigate();
  return useCallback(
    (to: To | number, options?: NavigateOptions) => (typeof to === 'number' ? navigate(to) : navigate(mounted(to), options)),
    [navigate],
  ) as NavigateFunction;
}

export function useLocation() {
  const location = useHostLocation();
  return useMemo(() => {
    const inside = location.pathname.startsWith(MOUNT) ? location.pathname.slice(MOUNT.length) || '/' : location.pathname;
    return { ...location, pathname: inside };
  }, [location]);
}
