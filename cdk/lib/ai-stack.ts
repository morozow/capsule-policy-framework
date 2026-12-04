/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * AI Stack Configuration
 *
 * This module creates AI-specific AWS resources:
 * - OpenSearch domain with KNN plugin for vector similarity search (RAG)
 * - IAM permissions for Lambda to access Bedrock AI models
 *
 * Note: DynamoDB session table is created in infra-stack.ts as it's
 * base infrastructure. This stack focuses on AI/ML specific resources.
 *
 * Stack Dependencies:
 * - Depends on InfraStack (needs Lambda role for IAM permissions)
 *
 * @module lib/ai-stack
 */

import * as cdk from 'aws-cdk-lib';
import * as opensearch from 'aws-cdk-lib/aws-opensearchservice';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

import type { StackConfig, PlatformStackConfig } from './config';

/**
 * Props for the AI Stack.
 */
export interface AiStackProps extends cdk.StackProps {
    /** Stack configuration from lib/config.ts */
    readonly config: StackConfig;
    /** AI basic infra execution */
    readonly infraStack: cdk.Stack;
}

/**
 * AI Stack for vector search and AI model access.
 *
 * Creates and configures:
 * - OpenSearch domain with KNN plugin enabled for vector search
 * - IAM permissions for Bedrock model invocation
 *
 * @example
 * ```typescript
 * const aiStack = new AiStack(app, 'AiStack', {
 *     config,
 *     infraStack,
 * });
 * aiStack.addStackDependency(infraStack);
 * ```
 */
export class AiStack extends cdk.Stack {
    /** OpenSearch domain for vector similarity search */
    public readonly searchDomain: opensearch.Domain;

    constructor(scope: Construct, id: string, props: AiStackProps) {
        super(scope, id, props);

        const { config, infraStack } = props;

        // =====================================================================
        // OpenSearch Domain for Vector Search (KNN)
        // =====================================================================
        // Provides K-nearest neighbor search for RAG (Retrieval Augmented Generation).
        // The KNN plugin is enabled by default in OpenSearch 2.x.
        // Index mapping should include:
        //   - content: text field for document content
        //   - embedding: knn_vector field for similarity search
        //   - metadata: object field for additional document metadata

        this.searchDomain = new opensearch.Domain(infraStack, 'SearchDomain', {
            domainName: `${config.serviceName}-search-${config.stage}`.toLowerCase(),
            version: opensearch.EngineVersion.OPENSEARCH_2_11,
            // Capacity configuration - adjust based on workload
            capacity: {
                dataNodeInstanceType: config.stageProfile === 'prod'
                    ? 'r6g.large.search'
                    : 't3.small.search',
                dataNodes: config.stageProfile === 'prod' ? 2 : 1,
                // Multi-AZ for production
                multiAzWithStandbyEnabled: config.stageProfile === 'prod',
            },
            // EBS storage configuration
            ebs: {
                volumeSize: config.stageProfile === 'prod' ? 100 : 10,
                volumeType: ec2.EbsDeviceVolumeType.GP3,
            },
            // Node-to-node encryption for security
            nodeToNodeEncryption: true,
            // Encryption at rest
            encryptionAtRest: {
                enabled: true,
            },
            // Enforce HTTPS
            enforceHttps: true,
            // Fine-grained access control
            fineGrainedAccessControl: {
                masterUserArn: infraStack.lambdaRole.roleArn,
            },
            // Removal policy based on stage
            removalPolicy: config.stageProfile === 'prod'
                ? cdk.RemovalPolicy.RETAIN
                : cdk.RemovalPolicy.DESTROY,
            // Logging configuration
            logging: {
                slowSearchLogEnabled: config.stageProfile !== 'dev',
                slowIndexLogEnabled: config.stageProfile !== 'dev',
                appLogEnabled: true,
            },
        });

        // =====================================================================
        // IAM Permissions
        // =====================================================================

        // Grant Lambda read/write access to OpenSearch domain
        this.searchDomain.grantReadWrite(infraStack.lambdaRole);

        // Grant Lambda permission to invoke Bedrock models
        // Using wildcard resource as model ARNs vary by region and model ID
        infraStack.lambdaRole.addToPrincipalPolicy(new iam.PolicyStatement({
            sid: 'BedrockInvokeModel',
            effect: iam.Effect.ALLOW,
            actions: [
                'bedrock:InvokeModel',
                'bedrock:InvokeModelWithResponseStream',
            ],
            resources: [
                // Allow all Bedrock models - can be restricted to specific models if needed
                `arn:aws:bedrock:${this.region}::foundation-model/*`,
                `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/*`,
                `arn:aws:bedrock:${this.region}:*:application-inference-profile/*`,
            ],
        }));

        // =====================================================================
        // CloudFormation Outputs
        // =====================================================================

        new cdk.CfnOutput(this, 'SearchDomainEndpoint', {
            value: this.searchDomain.domainEndpoint,
            description: 'OpenSearch domain endpoint for vector search',
            exportName: `${config.serviceName}-SearchEndpoint-${config.stage}`,
        });

        new cdk.CfnOutput(this, 'SearchDomainArn', {
            value: this.searchDomain.domainArn,
            description: 'OpenSearch domain ARN for vector search',
            exportName: `${config.serviceName}-SearchDomainArn-${config.stage}`,
        });
    }
}

/**
 * Creates and configures the AiStack.
 *
 * @param app - The CDK application instance
 * @param config - Stack configuration from lib/config.ts
 * @param platformConfig - Platform-specific configuration for multi-platform deployment
 * @param infraStack - AI basic infra execution
 * @returns The configured AiStack instance
 */
export function createAiStack(
    app: cdk.App,
    config: StackConfig,
    platformConfig: PlatformStackConfig,
    infraStack: cdk.Stack,
): AiStack {
    return new AiStack(app, `${platformConfig.stackPrefix}-Ai-${config.stage}`, {
        config,
        infraStack,
        env: platformConfig.env,
    });
}
