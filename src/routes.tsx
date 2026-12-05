/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

import * as React from 'react';
import { RuntimeHeadManager } from '@worktif/runtime';
import { Outlet } from 'react-router';

import HomePage from './pages/HomePage';
import ConsolePage from './pages/ConsolePage';

/**
 * Runtime Web routes definition for React Router v7.
 *
 * The root route provides a shared layout that mounts the RuntimeHeadManager
 * above the Outlet so SEO metadata are managed centrally for all child routes.
 *
 * Routes:
 *  - `/`        — HomePage stub with a link to the Boundary Console
 *  - `/console` — Boundary Console (capsule-case-review-ui spec)
 */
export const routes = [
    {
        path: '/',
        id: 'root',
        Component: () => (
            <>
                <RuntimeHeadManager />
                <Outlet />
            </>
        ),
        children: [
            {
                path: '/',
                id: 'home',
                Component: HomePage,
            },
            {
                path: '/console',
                id: 'console',
                Component: ConsolePage,
            },
        ],
    },
];
