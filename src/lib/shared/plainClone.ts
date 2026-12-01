// JSON round-trip: structuredClone refuses Svelte's reactive proxies, and this drops undefined fields.
export const plainClone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
