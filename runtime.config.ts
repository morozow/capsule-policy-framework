/*
 * Runtime Configuration
 *
 * This file configures your Runtime serverless React application.
 * See: https://runtimeweb.com/docs/getting-started
 */

import { RuntimeConfig } from '@worktif/runtime';

/**
 * Stage catalog for this project.
 *
 * Export this type so CDK stack files can import it and pass it as the
 * TStages generic — giving full compile-time stage name validation across
 * the entire infrastructure codebase.
 *
 * To add a custom stage extend the union and add an entry to the stages array.
 * Use the optional `profile` field to map a custom name to a built-in policy:
 *   { name: 'qa', profile: 'dev', awsRegion: 'us-east-1' }
 */
export type Stages = 'dev' | 'staging' | 'prod';

const config: RuntimeConfig<Stages[]> = {
  projectName: 'capsule',

  stages: [
    {
      name: 'dev',
      awsRegion: 'us-east-1',
      // awsProfile: 'default', // Optional: AWS profile to use
    },
    {
      name: 'staging',
      awsRegion: 'us-east-1',
      // domain: 'example.com', // Optional: custom domain
      // subdomain: 'staging', // Optional: subdomain prefix
    },
    {
      name: 'prod',
      awsRegion: 'us-east-1',
      // domain: 'example.com',
    },
    // Custom stage example — uncomment and adapt to add project-specific stages:
    // { name: 'qa', profile: 'dev', awsRegion: 'us-east-1' }
  ],

  paths: {
    srcDir: 'src',
    reactEntry: 'src/index.tsx',
    outDir: 'out/dist',
    cdkDir: 'cdk',
  },

  infraMode: 'cdk',

  features: {
    llmsAdapted: false,
    enableSeo: false,
    enableManifest: true,
    enableWarmup: false,
    clearCacheOnDeploy: true,
  },

  // Awake Lambda Development configuration
  // Enables debugging real AWS Lambda invocations on your local machine
  // awake: {
  //   enabled: true,
  //   // devId: 'your-username', // Optional: explicit developer ID (default: derived from AWS identity)
  //   fallbackMode: 'execute', // 'execute' = run in cloud when offline, 'error' = return 503
  //   session: {
  //     heartbeatIntervalMs: 30000,
  //     timeoutMs: 60000,
  //   },
  //   watch: {
  //     enabled: true,
  //     paths: ['./src'],
  //     ignore: ['node_modules', '*.test.ts', '*.spec.ts', '__tests__'],
  //     debounceMs: 100,
  //   },
  //   debug: {
  //     inspectorPort: 9229, // Node.js debugger port
  //     logLevel: 'info', // 'debug' | 'info' | 'warn' | 'error'
  //     maskSecrets: true, // Mask sensitive data in logs
  //     fullPayloadLogging: false, // Log full request/response payloads
  //   },
  // },
};

export default config;
