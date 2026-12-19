/** What completes a survey task: once met, the task completes whenever it is the current one. */
export class Condition {
  met = $state(false)
}
