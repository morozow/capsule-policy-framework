/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * Web Stack Configuration (Microservices)
 *
 * This module configures the RuntimeWebStack for microservices.
 * The RuntimeWebStack creates:
 * - Lambda functions for API endpoints
 * - API Gateway routes for HTTP routing
 * - Integration with Runtime Lambda Debug (dev stage)
 *
 * @module lib/web-stack
 */

import * as cdk from 'aws-cdk-lib';
import {
    RuntimeWebStack,
    RuntimeInfraStack,
    RuntimeAwakeStack,
} from '@worktif/runtime/infra';

import type { Stages } from '../../runtime.config';
import type { StackConfig, PlatformStackConfig } from './config';

// ============================================================================
// Handler Imports (Uncomment when adding microservices)
// ============================================================================
// Import your Ties (dependency injection classes) and Lambda handlers here:
//
// import { UsersTies } from '../../src/ties/users.ties';
// import { createUserHandler, getUserHandler } from '../../src/handlers/users';

/**
 * Options for creating the web stack.
 */
export interface WebStackOptions {
    /** Reference to RuntimeAwakeStack for Runtime Lambda Debug */
    runtimeAwakeStack?: RuntimeAwakeStack;
}

/**
 * Creates and configures the RuntimeWebStack for microservices.
 *
 * The RuntimeWebStack maps high-level "register" configuration to concrete Lambda routes.
 * It reuses shared infrastructure from the Infrastructure stack via cross-stack references.
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param app - The CDK application instance
 * @param config - Stack configuration from lib/config.ts
 * @param platformConfig - Platform-specific configuration for multi-platform deployment
 * @param infraStack - Reference to the infrastructure stack for cross-stack references
 * @param options - Optional configuration including RuntimeAwakeStack reference
 * @returns The configured RuntimeWebStack instance
 *
 * @example
 * ```typescript
 * const app = new cdk.App();
 * const config = getConfig('dev');
 * const platformConfig = getPlatformConfig(config, config.platforms[0]);
 * const infraStack = createInfraStack(app, config, platformConfig);
 * const webStack = createWebStack(app, config, platformConfig, infraStack);
 * ```
 */
export function createWebStack<TStage extends Stages = Stages>(
    app: cdk.App,
    config: StackConfig<TStage>,
    platformConfig: PlatformStackConfig,
    infraStack: RuntimeInfraStack<TStage[]>,
    options?: WebStackOptions,
): RuntimeWebStack<TStage[]> {
    return new RuntimeWebStack<TStage[]>(app, `${platformConfig.stackPrefix}-RuntimeWeb-${config.stage}`, {
        // Stage name (dev, staging, prod)
        // Must be consistent with other stacks in the same environment
        stage: config.stage,
        stageProfile: config.stageProfile,

        // Service name for resource identification
        // Used as a prefix for Runtime Web resources (Lambdas, logs, etc.)
        serviceName: config.serviceName,

        // Reference to Infrastructure stack for shared resources (tables, buckets, queues, etc.)
        infraStack,

        // AWS environment configuration (account + region)
        // Should match the env used in Infrastructure and Runtime stacks
        env: platformConfig.env,

        // Platform name for multi-platform resource identification
        platformName: platformConfig.name,

        // Resolved Acceleration configuration (default-OFF; global ← platform merge)
        // Threaded through to the LambdaBuilder acceleration seam
        acceleration: platformConfig.acceleration,

        // Runtime Web "register" configuration:
        // Microservice registry with service definitions
        // Each key is a domain name, value contains ties and lambdas
        register: {
            // ================================================================
            // Example: Users microservice (uncomment to use)
            // ================================================================
            // users: {
            //     // Ties – shared domain models / dependencies used by this module
            //     // These are injected into all related Lambdas
            //     ties: [UsersTies],
            //
            //     // Lambda handlers for the "users" domain
            //     // Each handler is wired into the API according to Runtime Web conventions
            //     lambdas: [
            //         createUserHandler,
            //         getUserHandler,
            //     ],
            // },
        },

        // Runtime Lambda Debug configuration
        // Only include runtimeAwake when awake stack is provided
        ...(options?.runtimeAwakeStack && {
            runtimeAwake: {
                enabled: platformConfig.enableAwake,
                runtimeAwakeStack: options.runtimeAwakeStack,
            },
        }),

        // API mode – how Runtime Web exposes HTTP endpoints
        // 'httpApi' uses Amazon API Gateway (recommended for production)
        apiMode: 'httpApi',

        // Default memory size (in MB) for Lambda functions managed by Runtime Web
        // Tune per workload if needed for performance / cost optimization
        lambdaMemorySize: 512,

        // Default Lambda timeout (in seconds) for Runtime Web handlers
        // Should cover typical request latency including external integrations
        lambdaTimeout: 30,
    });
}
