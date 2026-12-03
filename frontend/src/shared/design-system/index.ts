/**
 * Design system public API.
 *
 *   tokens/      the source of truth (colours by purpose, space, radius, type)
 *   createAppTheme  the MUI theme built from the tokens, light and dark
 *   components/  primitives: CommandBlock, Container, FilterGrid, FunnelStrip, PageHeader, StatusIndicator,
 *                KeyValuePairs, EmptyState, SegmentedControl, TabBar, SectionNav, SidePanel, StatStrip
 *   theme.ts     deprecated aliases kept so older code keeps working
 *
 * See README.md in this folder for the standard.
 */

// Components
export * from './components/CommandBlock';
export * from './components/Container';
export * from './components/EmptyState';
export * from './components/FilterGrid';
export * from './components/FunnelStrip';
export * from './components/KeyValuePairs';
export * from './components/PageHeader';
export * from './components/SectionNav';
export * from './components/SegmentedControl';
export * from './components/SidePanel';
export * from './components/StatStrip';
export * from './components/StatusIndicator';
export * from './components/TabBar';
// Constants
// Theme
export { pal, tint } from './createAppTheme';
// Hooks
// Providers

// Deprecated aliases (light scheme only) - see theme.ts
export * from './theme';
// Tokens
export * as tokens from './tokens';
