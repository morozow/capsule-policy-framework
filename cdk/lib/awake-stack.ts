/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * Awake Stack Configuration (Runtime Lambda Debug)
 *
 * This module configures the RuntimeAwakeStack for Runtime Lambda Debug.
 * The RuntimeAwakeStack creates infrastructure for debugging real AWS Lambda
 * invocations locally:
 * - DynamoDB session table for tracking active developer sessions
 * - S3 bucket for large payload storage (>128KB MQTT limit)
 * - IoT policies for developer isolation
 *
 * This stack is only created for the dev stage.
 *
 * @module lib/awake-stack
 */

import * as cdk from 'aws-cdk-lib';
import { RuntimeAwakeStack } from '@worktif/runtime/infra';

import type { Stages } from '../../runtime.config';
import type { StackConfig, PlatformStackConfig } from './config';

/**
 * Creates and configures the RuntimeAwakeStack for Runtime Lambda Debug.
 *
 * Returns undefined if enableAwake is false (non-dev stages).
 *
 * Usage: Run `runtime dev` to connect your local machine to AWS
 * Docs: https://runtimeweb.com/docs/getting-started
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param app - The CDK application instance
 * @param config - Stack configuration from lib/config.ts
 * @param platformConfig - Platform-specific configuration for multi-platform deployment
 * @returns The configured RuntimeAwakeStack instance, or undefined if disabled
 *
 * @example
 * ```typescript
 * const app = new cdk.App();
 * const config = getConfig('dev');
 * const platformConfig = getPlatformConfig(config, config.platforms[0]);
 * const awakeStack = createAwakeStack(app, config, platformConfig);
 * if (awakeStack) {
 *     // Use awakeStack for web stack configuration
 * }
 * ```
 */
export function createAwakeStack<TStage extends Stages = Stages>(
    app: cdk.App,
    config: StackConfig<TStage>,
    platformConfig: PlatformStackConfig,
): RuntimeAwakeStack<TStage[]> | undefined {
    // Only create awake stack when enabled for this platform
    if (!platformConfig.enableAwake) {
        return undefined;
    }

    return new RuntimeAwakeStack<TStage[]>(app, `${platformConfig.stackPrefix}-RuntimeAwake-${config.stage}`, {
        // Application name for resource naming
        appName: config.serviceName,

        // Deployment stage (dev, staging, prod)
        stage: config.stage,
        stageProfile: config.stageProfile,

        // List of developer IAM user ARNs allowed to use Live Dev
        // Each developer gets an isolated IoT policy for their devId
        // Example: ['arn:aws:iam::123456789012:user/john.doe']
        allowedDevelopers: platformConfig.awake.allowedDevelopers ?? [],

        // AWS environment configuration
        env: platformConfig.env,

        // Platform name for multi-platform resource identification
        platformName: platformConfig.name,

        // ========== Optional Properties ==========

        // Session TTL in seconds for DynamoDB auto-expiry
        // Default: 120 (2 minutes) - sessions auto-expire if CLI disconnects
        // sessionTtlSeconds: 120,

        // Payload TTL in days for S3 lifecycle rules
        // Default: 1 day - large payloads are automatically cleaned up
        // Note: S3 lifecycle expiration requires whole days (minimum 1 day)
        // payloadTtlDays: 1,
    });
}
