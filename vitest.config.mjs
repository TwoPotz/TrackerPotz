import { configDefaults, defineConfig } from 'vitest/config';

// Agent worktrees hold their own copies of the tests.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, '.claude/**'] } });
