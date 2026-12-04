/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Material Registry Service
 *
 * In-memory registry of case-review materials available to the boundary module.
 * Provides O(1) lookup by materialId via an internal Map built at construction time.
 *
 * The registry is intentionally stateless after construction: no mutations, no AWS
 * dependencies. This keeps the boundary module (which receives a MaterialRegistry
 * instance) a pure, testable unit.
 *
 * Injectable constructor: pass a custom MaterialRecord[] to override the demo set,
 * enabling isolated unit and property tests without touching DEMO_MATERIALS.
 *
 * Requirements: 1.3, 1.4
 */

import type { MaterialRecord } from '../types/case-review.types';
import { DEMO_MATERIALS } from '../fixtures/demo-materials';

/**
 * Read-only registry of case-review materials.
 *
 * Invariants:
 * - Every materialId in the registry is unique (duplicates are silently ignored:
 *   the first occurrence wins, matching Map insertion-order semantics).
 * - `has` / `get` / `list` never mutate internal state.
 *
 * @example Default (demo) registry:
 * ```typescript
 * const registry = new MaterialRegistry();
 * registry.has('mat-003'); // true
 * registry.has('mat-004'); // false
 * registry.list().length;  // 3
 * ```
 *
 * @example Injectable registry for tests:
 * ```typescript
 * const registry = new MaterialRegistry([customMaterial]);
 * registry.has(customMaterial.materialId); // true
 * ```
 */
export class MaterialRegistry {
    /**
     * Internal lookup table: materialId → MaterialRecord.
     * Built once at construction; never modified afterward.
     */
    private readonly index: Map<string, MaterialRecord>;

    /**
     * Constructs the registry from an explicit material list.
     * Defaults to the three-document demo set when no argument is provided.
     *
     * @param materials - Array of MaterialRecord entries to register.
     *   Defaults to `DEMO_MATERIALS` (mat-001, mat-002, mat-003).
     */
    constructor(materials: MaterialRecord[] = DEMO_MATERIALS) {
        this.index = new Map(
            materials.map((material) => [material.materialId, material]),
        );
    }

    /**
     * Returns `true` if a material with the given id exists in the registry.
     *
     * @param id - The materialId to look up (e.g. 'mat-003').
     */
    has(id: string): boolean {
        return this.index.has(id);
    }

    /**
     * Returns the MaterialRecord for the given id, or `undefined` if not found.
     *
     * @param id - The materialId to retrieve.
     */
    get(id: string): MaterialRecord | undefined {
        return this.index.get(id);
    }

    /**
     * Returns all registered materials in insertion order.
     * The returned array is a snapshot — mutations to it do not affect the registry.
     */
    list(): MaterialRecord[] {
        return Array.from(this.index.values());
    }
}
