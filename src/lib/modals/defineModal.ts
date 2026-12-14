import type { Component, ComponentProps } from 'svelte'

export type ModalDefinition<
  TComponent extends Component<any>,
  TResult = void,
> = {
  component: TComponent
  title: string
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
