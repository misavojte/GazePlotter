import type { Component, ComponentProps } from 'svelte'

export type ModalDefinition<
  TComponent extends Component<any>,
  TResult = void,
> = {
  component: TComponent
  title: string
  /**
   * `content` (default): sized to its content, the body scrolls.
   * `fill`: nearly the whole screen, the body unpadded; the component lays
   * itself out and scrolls its own parts (a library with a picture).
   */
  size?: 'content' | 'fill'
  /** Undo, redo and save keep working while it is open (a library edits
   *  the data in place, one undo step per edit). */
  keepsShortcuts?: boolean
  /** Files dropped anywhere on it load, and it closes so the load shows its
   *  progress. Over any other dialog a drop is refused. */
  takesFiles?: boolean
  /** Type-only marker to retain modal result type information. */
  __resultType?: TResult
}

type ModalComponentFromDefinition<
  TDefinition extends ModalDefinition<Component<any>, any>,
> =
  TDefinition extends ModalDefinition<infer TComponent, any>
    ? TComponent
    : never

export type ModalProps<
  TDefinition extends ModalDefinition<Component<any>, any>,
> = ComponentProps<ModalComponentFromDefinition<TDefinition>>

export type ModalResult<
  TDefinition extends ModalDefinition<Component<any>, any>,
> =
  TDefinition extends ModalDefinition<Component<any>, infer TResult>
    ? TResult
    : never

export function defineModal<TComponent extends Component<any>, TResult = void>(
  definition: ModalDefinition<TComponent, TResult>
) {
  return definition
}
