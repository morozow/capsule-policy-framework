/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

import * as React from 'react';
import { RuntimeAppServer, RuntimeRouterProvider } from '@worktif/runtime';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';

import { capsuleTheme } from './theme/capsule.theme';
import { CapsuleGlobalEffects } from './theme/capsule.effects';

interface AppProps {
  router: any;
}

/**
 * Root application component.
 *
 * Layer order (outer → inner):
 *   RuntimeAppServer   — runtime lifecycle + SSR plumbing
 *   ThemeProvider      — Capsule MUI dark theme for all routes
 *   CssBaseline        — CSS normalisation + body background gradient
 *   CapsuleGlobalEffects — keyframes, grid, tilt, approve (GlobalStyles, SSR-safe)
 *   RuntimeRouterProvider — React Router v7 outlet
 *
 * SSR invariant: nothing in this tree accesses window/document on first render.
 * CapsuleGlobalEffects uses createElement (no JSX, no window at module scope).
 * useCapsuleReducedMotion reads matchMedia only inside useEffect.
 */
const App: React.FC<AppProps> = ({ router }) => {
  return (
    <RuntimeAppServer nonce="">
      <ThemeProvider theme={capsuleTheme}>
        <CssBaseline />
        <CapsuleGlobalEffects />
        <RuntimeRouterProvider router={router} />
      </ThemeProvider>
    </RuntimeAppServer>
  );
};

export default App;
