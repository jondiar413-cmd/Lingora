// Explicit ".js" extensions: TypeScript maps them to the .ts sources, the
// emitted CJS require() and Node ESM import() both resolve the built .js
// files. Extensionless or ".ts" specifiers break one of those consumers.
export * from './cefr.js';
export * from './tutors.js';
export * from './srs.js';
export * from './scoring.js';
export * from './entitlements.js';
export * from './recommendation.js';
export * from './rbac.js';
export * from './auth-tokens.js';
export * from './scenarios.js';
export * from './speech-scoring.js';
export * from './weakness.js';
export * from './exam-scoring.js';
export * from './subscription-lifecycle.js';
export * from './sync-conflict.js';
export * from './gamification.js';
export * from './community-privacy.js';
export * from './placement.js';
