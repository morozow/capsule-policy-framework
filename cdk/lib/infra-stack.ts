/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * Infrastructure Stack Configuration
 *
 * This module configures the RuntimeInfraStack using the declarative infrastructure API.
 * It demonstrates the recommended patterns for:
 * - InfrastructureContext as the aggregate root for resource management
 * - ResourceFacade for simplified resource creation with stage-appropriate defaults
 * - Decorators for cross-cutting concerns (tagging, logging, encryption)
 * - Observers for automatic permission granting and environment injection
 *
 * @module lib/infra-stack
 */

import * as cdk from 'aws-cdk-lib';
import {
    RuntimeInfraStack,
    createInfrastructureContext,
    createResourceFacade,
    TaggingDecorator,
    AutoGrantObserver,
    type IInfrastructureContext,
} from '@worktif/runtime/infra';

import type { Stages } from '../../runtime.config';
import type { StackConfig, PlatformStackConfig } from './config';

/**
 * Creates and configures the RuntimeInfraStack with declarative infrastructure API.
 *
 * This function demonstrates the recommended approach for infrastructure setup:
 * 1. Create the RuntimeInfraStack (base infrastructure)
 * 2. Create InfrastructureContext (aggregate root for resource management)
 * 3. Create ResourceFacade (simplified API for standard resources)
 * 4. Register decorators (tagging, logging, encryption)
 * 5. Register observers (auto-grant, auto-inject)
 *
 * @typeParam TStage - The specific stage name type, defaults to `Stages`.
 * @param app - The CDK application instance
 * @param config - Stack configuration from lib/config.ts
 * @param platformConfig - Platform-specific configuration for multi-platform deployment
 * @returns The configured RuntimeInfraStack instance
 *
 * @example
 * ```typescript
 * const app = new cdk.App();
 * const config = getConfig('dev');
 * const platformConfig = getPlatformConfig(config, config.platforms[0]);
 * const infraStack = createInfraStack(app, config, platformConfig);
 * ```
 */
export function createInfraStack<TStage extends Stages = Stages>(
    app: cdk.App,
    config: StackConfig<TStage>,
    platformConfig: PlatformStackConfig,
): RuntimeInfraStack<TStage[]> {
    // Step 1: Create RuntimeInfraStack (base infrastructure)
    // This creates the foundational AWS resources: S3 bucket, Lambda role, etc.
    const stack = new RuntimeInfraStack<TStage[]>(app, `${platformConfig.stackPrefix}-RuntimeInfra-${config.stage}`, {
        stage: config.stage,
        stageProfile: config.stageProfile,
        serviceName: config.serviceName,
        enableSeo: platformConfig.enableSeo,
        platformName: platformConfig.name,
        env: platformConfig.env,
    });

    // Step 2: Create Infrastructure Context (Aggregate Root)
    // The context provides unified access to all framework components:
    // - context.factories: Resource factory registry
    // - context.repository: Resource tracking and lookup
    // - context.mediator: Event publishing for resource lifecycle
    // - context.observers: Auto-grant and auto-inject observers
    // - context.decorators: Cross-cutting concerns (tagging, logging)
    const context: IInfrastructureContext<TStage[]> = createInfrastructureContext<TStage[]>({
        infraStack: stack,
        serviceName: config.serviceName,
        stage: config.stage,
    });

    // Step 3: Create Resource Facade for simplified resource creation
    // The facade provides a simplified API with stage-appropriate defaults:
    // - Dev: DESTROY removal policy, no PITR
    // - Staging: SNAPSHOT removal policy, PITR enabled
    // - Prod: RETAIN removal policy, PITR enabled, encryption enforced
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const facade = createResourceFacade<TStage[]>(config.serviceName, config.stage);

    // Step 4: Create Stack Integration for cross-stack references
    // ExtendedStackIntegration provides:
    // - resourceName(): Generate consistent resource names
    // - createOutput(): Create CloudFormation outputs
    // - importResource(): Import cross-stack references
    // - getOrCreateLambdaRole(): Access the shared Lambda execution role
    // - getOrCreateStaticBucket(): Access the shared S3 bucket
    // const integration = createExtendedStackIntegration<TStage[]>(stack, stack); // TODO: enable once fully generic

    // Step 5: Register decorators for cross-cutting concerns
    // TaggingDecorator applies consistent tags to all resources
    context.decorators.register(new TaggingDecorator({
        tags: {
            Project: config.serviceName,
            Stage: config.stage,
            ManagedBy: 'DeclarativeInfrastructureAPI',
        },
        includeDefaults: true,
    }));

    // Step 6: Register observers for automatic permission granting
    // AutoGrantObserver automatically grants IAM permissions to Lambda roles
    // when resources are created through the context
    context.observers.register(new AutoGrantObserver('auto-grant', {
        roleArn: stack.lambdaRole.roleArn,
        permissionLevel: 'full',
    }));

    // =========================================================================
    // RESOURCE CREATION EXAMPLES (Uncomment to use)
    // =========================================================================

    // --- Example: Create DynamoDB table using ResourceFacade ---
    // The facade applies stage-appropriate defaults automatically:
    // - Encryption at rest
    // - Point-in-time recovery (staging/prod)
    // - Appropriate removal policy
    //
    // const usersTable = facade.createStandardTable('users', 'userId');
    // console.log('Users table ARN:', usersTable.tableArn);

    // --- Example: Create SQS queue using ResourceFacade ---
    // Includes dead-letter queue automatically
    //
    // const ordersQueue = facade.createStandardQueue('orders');
    // console.log('Orders queue URL:', ordersQueue.queueUrl);

    // --- Example: Create SNS topic using ResourceFacade ---
    //
    // const notificationsTopic = facade.createStandardTopic('notifications');
    // console.log('Notifications topic ARN:', notificationsTopic.topicArn);

    // --- Example: Create S3 bucket using ResourceFacade ---
    // Includes versioning and encryption by default
    //
    // const uploadsBucket = facade.createStandardBucket('uploads');
    // console.log('Uploads bucket name:', uploadsBucket.bucketName);

    // --- Example: Create Cognito User Pool using ResourceFacade ---
    //
    // const authPool = facade.createStandardUserPool('auth');
    // console.log('Auth pool ID:', authPool.userPoolId);

    // --- Example: Create EventBridge Event Bus using ResourceFacade ---
    //
    // const eventBus = facade.createStandardEventBus('events');
    // console.log('Event bus ARN:', eventBus.eventBusArn);

    // Log context information for debugging
    if (config.stageProfile === 'dev') {
        console.log(`InfraStack | Context ID: ${context.contextId}`);
        console.log(`InfraStack | Service: ${context.serviceName}`);
        console.log(`InfraStack | Stage: ${context.stage}`);
        console.log(`InfraStack | Facade stage defaults:`, facade.stage);
    }

    return stack;
}
