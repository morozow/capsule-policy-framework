/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * Shared Configuration Module
 *
 * Centralizes all stack configuration including:
 * - Stage resolution and validation
 * - Service name generation
 * - Feature flags (SEO, Awake)
 * - AWS environment settings
 * - Stage-specific defaults from the framework
 *
 * @module lib/config
 */

import {
    sanitizeStackName,
    getStageDefaults,
    type StageDefaults,
} from '@worktif/runtime/infra';
import {
    getStage,
    resolvePlatformsList,
    resolvePlatformConfig,
    type ResolvedPlatformConfig,
    type PlatformEntry,
} from '@worktif/runtime/bin';
import { type DefaultStage, type Stage } from '@worktif/runtime';

import runtimeConfig, { type Stages } from '../../runtime.config';

/**
 * Stack configuration interface.
 *
 * Generic over `TStage` so that the `stage` field carries the exact project
 * stage union instead of collapsing to `string`.
 *
 * @typeParam TStage - The specific stage name string type (one of `Stages`).
 */
export interface StackConfig<TStage extends string> {
    /** Deployment stage — typed against the project's declared stage catalog */
    readonly stage: TStage;
    /**
     * Policy profile for stage-based infrastructure defaults.
     * Maps custom stage names to built-in policy: 'dev' | 'staging' | 'prod'.
     * Use this for policy decisions (warmup, logging, retention) instead of `stage`.
     */
    readonly stageProfile: DefaultStage;
    /** Sanitized service name for AWS resource naming */
    readonly serviceName: string;
    /** Enable SEO features (DynamoDB table for metadata) */
    readonly enableSeo: boolean;
    /** Enable Runtime Lambda Debug (dev stage only) */
    readonly enableAwake: boolean;
    /** AWS environment configuration */
    readonly env: {
        /** AWS account ID from credentials */
        readonly account: string | undefined;
        /** AWS region for deployment */
        readonly region: string;
    };
    /** Stage-specific defaults from the framework */
    readonly stageDefaults: StageDefaults;
    /** Resolved platforms list for multi-platform deployment */
    readonly platforms: PlatformEntry[];
    /** Local platform selected as the root MFE */
    readonly mfeRootPlatform: string | undefined;
    /** Resolved stage domain returned by the root MFE Lambda */
    readonly mfeDomain: string;
}

/**
 * Per-platform resolved configuration.
 *
 * Contains the merged configuration for a single platform, including
 * platform-specific overrides for region, features, and awake settings.
 */
export interface PlatformStackConfig {
    /** Platform name (undefined for default platform) */
    readonly name: string | undefined;
    /** Stack name prefix: [serviceName, platformName].filter(Boolean).join('-') */
    readonly stackPrefix: string;
    /** Enable SEO features for this platform */
    readonly enableSeo: boolean;
    /** Enable the llms.txt standard files for this platform */
    readonly llmsAdapted: boolean;
    /** Enable Runtime Lambda Debug for this platform */
    readonly enableAwake: boolean;
    /** AWS environment configuration for this platform */
    readonly env: {
        readonly account: string | undefined;
        readonly region: string;
    };
    /** Resolved awake configuration for this platform */
    readonly awake: ResolvedPlatformConfig['awake'];
    /** Resolved acceleration configuration for this platform */
    readonly acceleration: ResolvedPlatformConfig['acceleration'];
}

/**
 * Validates the stage value against the stages declared in runtime.config.ts.
 *
 * @typeParam TStage - The expected stage name type, defaults to `Stages`.
 * @param stage - The stage string to validate
 * @returns The configured stage name typed as `TStage`
 */
function validateStage<TStage extends Stages = Stages>(stage: string): TStage {
    const configuredStages = runtimeConfig.stages.map(({ name }) => name);
    if (configuredStages.includes(stage as Stages)) {
        return stage as TStage;
    }
    throw new Error(`Invalid stage "${stage}". Must be one of: ${configuredStages.join(', ')}`);
}

/**
 * Resolves the AWS region from configuration or defaults.
 *
 * Priority:
 * 1. Stage-specific region from runtime.config.ts
 * 2. Template placeholder region
 * 3. Default 'us-east-1'
 *
 * @param stage - The deployment stage
 * @returns The resolved AWS region
 */
function resolveRegion(stage: string): string {
    try {
        const stageConfig = getStage(runtimeConfig, stage);
        if (stageConfig?.awsRegion) {
            return stageConfig.awsRegion;
        }
    } catch {
        // Stage not found in config, use defaults
    }
    // Template placeholder, replaced during CDK init
    const templateRegion = 'eu-central-1';
    return templateRegion !== 'eu-central-1' ? templateRegion : 'us-east-1';
}

/**
 * Get stack configuration for a given stage.
 *
 * This function centralizes all configuration logic and returns
 * a complete StackConfig object for use by all stack files.
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param stage - The deployment stage (dev, staging, prod)
 * @returns Complete stack configuration
 *
 * @example
 * ```typescript
 * const config = getConfig('dev');
 * console.log(config.serviceName); // 'my-app'
 * console.log(config.stageDefaults.removalPolicy); // 'DESTROY'
 * ```
 */
export function getConfig<TStage extends Stages = Stages>(stage: string): StackConfig<TStage> {
    const validStage = validateStage<TStage>(stage);
    const stageConfig = getStage<TStage>(runtimeConfig, validStage);

    return {
        stage: validStage,
        stageProfile: (stageConfig.profile ?? validStage) as DefaultStage,
        serviceName: sanitizeStackName(runtimeConfig.projectName),
        enableSeo: true,
        enableAwake: stageConfig.profile === 'dev' && (runtimeConfig.awake?.enabled ?? false),
        env: {
            account: process.env.CDK_DEFAULT_ACCOUNT,
            region: resolveRegion(validStage),
        },
        stageDefaults: getStageDefaults(validStage, stageConfig.profile),
        platforms: resolvePlatformsList(runtimeConfig),
        mfeRootPlatform: runtimeConfig.mfeRoot?.platform,
        mfeDomain: [stageConfig.subdomain, stageConfig.domain].filter(Boolean).join('.'),
    };
}

/**
 * Resolve per-platform configuration by merging platform overrides with global config.
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param config - The base stack configuration
 * @param platform - The platform entry to resolve
 * @returns Platform-specific configuration for stack creation
 *
 * @example
 * ```typescript
 * const config = getConfig('dev');
 * for (const platform of config.platforms) {
 *     const platformConfig = getPlatformConfig(config, platform);
 *     // Use platformConfig.stackPrefix, platformConfig.env, etc.
 * }
 * ```
 */
export function getPlatformConfig<TStage extends Stages = Stages>(config: StackConfig<TStage>, platform: PlatformEntry): PlatformStackConfig {
    const stageConfig = getStage(runtimeConfig, config.stage);
    const resolved = resolvePlatformConfig(runtimeConfig, platform, stageConfig);

    return {
        name: resolved.name,
        stackPrefix: [config.serviceName, resolved.name].filter(Boolean).join('-'),
        enableSeo: resolved.features.enableSeo ?? true,
        llmsAdapted: resolved.features.llmsAdapted ?? false,
        enableAwake: stageConfig.profile === 'dev' && (resolved.awake.enabled ?? false),
        env: {
            account: process.env.CDK_DEFAULT_ACCOUNT,
            region: resolved.awsRegion,
        },
        awake: resolved.awake,
        acceleration: resolved.acceleration,
    };
}
