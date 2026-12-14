/**
 * A format's question, as data: the app's one dialog and the CLI's `--prompt`
 * render any question. An answer is one string in the app, the CLI and the
 * record: the choice word, then free-text parts after a space, `;`-separated
 * (event names may hold spaces): `right`, `markers _start;_end`.
 */
export interface IngestQuestion {
  /** Persisted; typed in `--prompt <id>=<answer>`. */
  id: string
  title: string
  /** Why it is asked. */
  text: string
  /** `params` name a choice's free-text parts. */
  choices: readonly IngestChoice[]
  /** Choices an earlier version offered: no longer offered or taken, kept so
   *  a saved read still says what it was answered and what that means now. */
  retired?: readonly RetiredChoice[]
  /** The answer a read saved before answers were spelled `id=answer` held,
   *  or null when the saved text is none of this question's. */
  earlier?: (saved: string) => Answer | null
  /** Preselected word; none when no choice is a safe start. */
  initial?: string
}

export interface IngestChoice {
  word: string
  label: string
  params?: readonly string[]
}

export interface RetiredChoice extends IngestChoice {
  /** The versions that offered it, as a reader says it: `1.x`. */
  offeredIn: string
  /** What a saved read with this answer holds now; `params` are the answer's parts. */
  note: (params: readonly string[]) => string
}

export interface Answer {
  word: string
  params: readonly string[]
}

/** The choice among `choices` that `text` names, with its parts, or null. */
function choiceOf<C extends IngestChoice>(choices: readonly C[], text: string): { choice: C; params: string[] } | null {
  const [word, rest] = text.trim().split(/ (.*)/s)
  const params = rest?.split(';').map(p => p.trim()) ?? []
  const choice = choices.find(c => c.word === word)
  const ok = choice && params.length === (choice.params?.length ?? 0) && params.every(p => p !== '')
  return ok ? { choice, params } : null
}

/** The answer `text` names, or null. */
export function readAnswer(question: IngestQuestion, text: string): Answer | null {
  const read = choiceOf(question.choices, text)
  return read && { word: read.choice.word, params: read.params }
}

/** A saved read's answer (`ParseSettings.userInputSetting`): its question and
 *  choice, live or retired, with the answer's parts; null when no question reads it. */
export function savedAnswer(
  questions: readonly IngestQuestion[],
  saved: string
): { question: IngestQuestion; choice: IngestChoice | RetiredChoice; params: readonly string[] } | null {
  const [id, text = ''] = saved.split(/=(.*)/s)
  const asked = questions.find(q => q.id === id)
  if (asked) {
    const read = choiceOf([...asked.choices, ...(asked.retired ?? [])], text)
    return read && { question: asked, ...read }
  }
  for (const question of questions) {
    const answer = question.earlier?.(saved)
    const read = answer && choiceOf([...question.choices, ...(question.retired ?? [])], answerText(answer))
    if (read) return { question, ...read }
  }
  return null
}

/** Why `text` is no answer, after `is` or `takes`: `media or web, not both`,
 *  `media or web; intervals was a 1.x choice`. */
export function refusal(question: IngestQuestion, text: string): string {
  const retired = question.retired?.find(c => c.word === text.trim().split(' ')[0])
  if (retired) return `${answerWords(question)}; ${retired.word} was a ${retired.offeredIn} choice`
  return `${answerWords(question)}, not ${text === '' ? 'nothing' : text}`
}

/** `right`, `markers _start;_end`. */
const spell = (word: string, parts: readonly string[]) => `${word} ${parts.join(';')}`.trim()

export const answerText = (answer: Answer): string => spell(answer.word, answer.params)

/** `media`, `markers <start>;<end>`. */
export const answerForms = (question: IngestQuestion): string[] =>
  question.choices.map(c => spell(c.word, (c.params ?? []).map(p => `<${p}>`)))

/** `left or right`; a question has two choices or more. */
export function answerWords(question: IngestQuestion): string {
  const forms = answerForms(question)
  return `${forms.slice(0, -1).join(', ')} or ${forms.at(-1)}`
}
