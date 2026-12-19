import { createContext } from 'svelte'

/**
 * Pane rows: inside a settings-pane section every labelled control renders as
 * one row, label in a 120px column and control beside it, so each field costs
 * one 32px pitch and every control starts on the same left edge. Elsewhere
 * (modals, sheets) the same controls keep their label above.
 *
 * A context rather than a prop: the pane section sets it once, and every
 * control inside it, however deeply nested, lays itself out the same way.
 */
const [, setPaneRow, hasPaneRow] = createContext<true>()
export const setPaneRowLayout = (): void => void setPaneRow(true)
export const inPaneRow = hasPaneRow
