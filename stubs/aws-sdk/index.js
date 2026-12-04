/**
 * Inert stub for the legacy AWS SDK v2.
 *
 * The only code path that could reach this module is the OpenSearch client's
 * AwsSigv4Signer v2 fallback (`await import('aws-sdk')`), which is never taken
 * because SearchService supplies a v3 credential provider via `getCredentials`.
 * Exposing no `.config.getCredentials` also makes the (unreachable) fallback
 * fail fast with the library's own "Unable to find a valid AWS SDK" error
 * instead of silently loading a full v2 SDK.
 */
'use strict';

module.exports = {};
