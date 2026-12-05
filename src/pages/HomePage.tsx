/**
 * HomePage — stub at route `/`.
 *
 * Minimal landing page that directs users to the Boundary Console at `/console`.
 * Intentionally thin; no business logic lives here.
 *
 * @module pages/HomePage
 */

import { type JSX } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

/**
 * Stub home page. Renders a single link to the Boundary Console.
 */
export default function HomePage(): JSX.Element {
    return (
        <Box
            component="main"
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '100vh',
                gap: 2,
            }}
        >
            <Typography variant="h1" component="h1" sx={{ fontSize: '2rem' }}>
                Capsule Policy Framework
            </Typography>
            <Box
                component="a"
                href="/console"
                sx={{
                    fontSize: '1.1rem',
                    color: 'primary.main',
                    textDecoration: 'none',
                    '&:hover': { textDecoration: 'underline' },
                }}
            >
                → Open Console (/console)
            </Box>
        </Box>
    );
}
