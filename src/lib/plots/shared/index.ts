/**
 * Shared Plot Utilities
 *
 * This module contains shared classes, types, and utilities that are used
 * across different plot types. Kits import submodules by path, never this
 * barrel: it also re-exports runes modules.
 * The entire module is exported through the main '..' index.
 */

// Export shared utilities
export * from './selectOptionsGetters'
export * from './subtitles'
export * from './plotSizeUtility'
export * from './timelineUtils'
export * from './displayBudget'

// Export shared constants
export * from './const'
export * from './valueRange'
export * from './metricInstanceHandlers'
export * from './labels'
export * from './resultShapes'
export * from './metricResolver'
export * from './plotSync.svelte'
export * from './plotData.svelte'
export * from './ticks'
export * from './placeholderContent'
export * from './highlightReconcile'
