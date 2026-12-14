/** Euclidean distance over which the tooltip will fade instead of slide */
export const TOOLTIP_JUMP_THRESHOLD = 300

/** Duration of the fade transition in ms */
export const TOOLTIP_TRANSITION_DURATION = 150

/** Duration of the slide animation in ms */
export const TOOLTIP_ANIMATION_DURATION = 200

/** Debounce delay for showing/hiding the tooltip in ms */
export const TOOLTIP_DEBOUNCE_DELAY = 150

/** How long the pointer rests on a control before its first tooltip shows,
 *  in ms. A pointer passing over a toolbar raises none; once one shows, the
 *  next control's follows at the debounce delay. */
export const TOOLTIP_REST_DELAY = 450

/** Default offset from the trigger element in pixels */
export const TOOLTIP_DEFAULT_OFFSET = 10

/** Constants for width estimation */
export const WIDTH_ESTIMATION = {
  /** Wide enough for a short explanatory sentence on ~2 lines. */
  MAX_WIDTH: 220,
  FONT_SIZE: 11,
  /** What the box takes from the text across: 7px padding and a 1px border
   *  on each side. Reserving too little wraps a label the placement counted
   *  as one line, and the box then grows down over what it explains. */
  PADDING: 16,
}
