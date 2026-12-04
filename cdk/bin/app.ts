#!/usr/bin/env node
/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: basic
 */

/**
 * CDK Application Entry Point
 *
 * This is the minimal entry point for the CDK application.
 * All stack configuration is delegated to the lib/ directory.
 *
 * Supports multi-platform deployment: when platforms are declared in runtime.config.ts,
 * each platform receives its own isolated set of CDK stacks. When no platforms are
 * declared, the system falls back to the existing single-deployment behavior.
 *
 * @module bin/app
 */

import 'reflect-metadata';
import * as cdk from 'aws-cdk-lib';

import type { Stages } from '../runtime.config';
import { getConfig, getPlatformConfig } from '../lib/config';
import { createInfraStack } from '../lib/infra-stack';
import { createBrowserProviderStack } from '../lib/browser-stack';
import { createWebStack } from '../lib/web-stack';
import { createAwakeStack } from '../lib/awake-stack';

// Create CDK application
const app = new cdk.App();

// Resolve stage from context or environment
const stage = app.node.tryGetContext('stage') || process.env.STAGE || 'dev';

// Get configuration for the stage — fully typed against project's Stages catalog
const config = getConfig < Stages > (stage);

// Keep the root MFE last so its deployment receives every local Browser endpoint.
const orderedPlatforms = config.mfeRootPlatform
  ? [
    ...config.platforms.filter(platform => platform.name !== config.mfeRootPlatform),
    ...config.platforms.filter(platform => platform.name === config.mfeRootPlatform),
  ]
  : config.platforms;

// Iterate over resolved platforms (single default platform when none declared)
for (const platform of orderedPlatforms) {
  const platformConfig = getPlatformConfig < Stages > (config, platform);

  // Create infrastructure stack (base resources)
  const infraStack = createInfraStack < Stages > (app, config, platformConfig);

  // Create runtime stack (SSR Lambda)
  const browserStack = createBrowserProviderStack < Stages > (app, config, platformConfig, infraStack);
  browserStack.addStackDependency(infraStack);

  // Create awake stack (Runtime Lambda Debug - dev only)
  const awakeStack = createAwakeStack < Stages > (app, config, platformConfig);
  if (awakeStack) {
    awakeStack.addStackDependency(infraStack);
  }

  // Create web stack (microservices)
  const webStack = createWebStack < Stages > (app, config, platformConfig, infraStack, { runtimeAwakeStack: awakeStack });
  webStack.addStackDependency(infraStack);
}

// Synthesize CloudFormation templates
app.synth();
