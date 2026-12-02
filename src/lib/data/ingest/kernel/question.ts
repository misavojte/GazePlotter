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
  choices: readonly { word: string; label: string; params?: readonly string[] }[]
  /** Preselected word; none when no choice is a safe start. */
  initial?: string
}

export interface Answer {
  word: string
  params: readonly string[]
}

/** The answer `text` names, or null. */
export function readAnswer(question: IngestQuestion, text: string): Answer | null {
  const [word, rest] = text.trim().split(/ (.*)/s)
  const params = rest?.split(';').map(p => p.trim()) ?? []
  const choice = question.choices.find(c => c.word === word)
  const ok = choice && params.length === (choice.params?.length ?? 0) && params.every(p => p !== '')
  return ok ? { word, params } : null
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
