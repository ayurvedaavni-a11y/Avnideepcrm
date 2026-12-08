import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

/**
 * PageTransition — subtle, lightweight entrance animation for every route.
 * Keyed by routeKey (the current pathname) so navigating between pages
 * replays a short fade + rise. Purely presentational: it renders children
 * unchanged, so no route, data or business logic is affected.
 */
export function PageTransition({
  children,
  routeKey,
}: {
  children: ReactNode;
  routeKey?: string;
}) {
  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
