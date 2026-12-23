import { defineProject } from 'vitest/config';

export default defineProject({ test: { name: '@mindmap/core', environment: 'node', globals: false } });
