// Types for journeys.js, so the TypeScript API tests can share the k6 endpoint list.
export declare const JOURNEYS: Record<string, Record<string, string[]>>;
export declare function endpointName(path: string): string;
export declare function roleMix(available: string[]): () => string;
