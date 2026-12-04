/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * Browser Provider Stack Configuration (SSR)
 *
 * This module configures the BrowserProviderStack for Server-Side Rendering (SSR).
 * The BrowserProviderStack creates:
 * - Lambda functions for SSR rendering
 * - Lambda Layers for shared dependencies
 * - API Gateway for HTTP routing
 * - CloudFront distribution for caching
 *
 * @module lib/runtime-stack
 */

import * as cdk from 'aws-cdk-lib';
import {
    BrowserProviderStack,
    RuntimeInfraStack,
} from '@worktif/runtime/infra';
import {
    MFE_ENV_NAME_PLATFORMS,
    MFE_PARAMETER_NAME_PLATFORMS,
} from '@worktif/runtime/bin';

import type { Stages } from '../../runtime.config';
import type { StackConfig, PlatformStackConfig } from './config';

/**
 * Creates and configures the BrowserProviderStack for SSR.
 *
 * The BrowserProviderStack handles fast-changing runtime resources:
 * - Lambda functions that render React components server-side
 * - API Gateway routes for handling HTTP requests
 * - Lambda warmup for reducing cold starts (staging/prod)
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param app - The CDK application instance
 * @param config - Stack configuration from lib/config.ts
 * @param platformConfig - Platform-specific configuration for multi-platform deployment
 * @param infraStack - Reference to the infrastructure stack for cross-stack references
 * @returns The configured BrowserProviderStack instance
 *
 * @example
 * ```typescript
 * const app = new cdk.App();
 * const config = getConfig('dev');
 * const platformConfig = getPlatformConfig(config, config.platforms[0]);
 * const infraStack = createInfraStack(app, config, platformConfig);
 * const browserProviderStack = createBrowserProviderStack(app, config, platformConfig, infraStack);
 * ```
 */
export function createBrowserProviderStack<TStage extends Stages = Stages>(
    app: cdk.App,
    config: StackConfig<TStage>,
    platformConfig: PlatformStackConfig,
    infraStack: RuntimeInfraStack<TStage[]>,
): BrowserProviderStack<TStage[]> {
    const browserStack = new BrowserProviderStack<TStage[]>(app, `${platformConfig.stackPrefix}-Browser-${config.stage}`, {
        // Stage name (dev, staging, prod)
        stage: config.stage,
        stageProfile: config.stageProfile,

        // Service name for resource identification
        serviceName: config.serviceName,

        // Resolved stage domain returned by the root MFE Lambda
        domain: config.mfeDomain,

        // Enable SEO features (must match infraStack)
        enableSeo: platformConfig.enableSeo,

        // Enable llms.txt standard files for this platform
        llmsAdapted: platformConfig.llmsAdapted,

        // App entry point - the file where you call runtime() to configure your app
        // This enables automatic Lambda bundling by the CDK stack
        appEntryPoint: './src/index.tsx',

        // API Gateway configuration
        // Enable API Gateway for proper routing, CORS, and Lambda warmup
        enableApiGateway: true,

        // Enable Lambda warmup (reduces cold starts)
        // Recommended: true for staging/prod, false for dev to reduce costs
        enableWarmup: config.stageProfile !== 'dev',

        // Reference to Infrastructure stack for cross-stack references
        infraStack,

        // AWS environment configuration
        env: platformConfig.env,

        // Platform name for multi-platform resource identification
        platformName: platformConfig.name,

        // Optional: Customize Lambda configuration
        // lambdaMemorySize: 512,  // Memory in MB (default: 512)
        // lambdaTimeout: 29,      // Timeout in seconds (default: 29)

        // Optional: Add custom environment variables for Lambda
        // customEnvironmentVariables: {
        //   MY_CUSTOM_VAR: 'value',
        // },

        // Optional: Configure CORS allowed origins for production
        // allowedOrigins: ['https://example.com', 'https://www.example.com'],
    });

    if (config.mfeRootPlatform !== undefined && config.mfeRootPlatform === platformConfig.name) {
        const mfePlatformsParameter = new cdk.CfnParameter(
            browserStack,
            MFE_PARAMETER_NAME_PLATFORMS,
            {
                type: 'String',
                description: 'Resolved local and external MFE API Gateway endpoints',
            },
        );
        browserStack.runtimeLambda.addEnvironment(
            MFE_ENV_NAME_PLATFORMS,
            mfePlatformsParameter.valueAsString,
        );
    }

    return browserStack;
}
