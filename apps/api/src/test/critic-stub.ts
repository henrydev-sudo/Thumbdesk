/**
 * Test helper: the must-haves a stub critic answers, read from the numbered list the real
 * critic puts in its prompt. Every item is seen unless it is named in `missing`.
 */
export function stubMustHaves(prompt: string, missing: readonly string[] = []): Array<{ item: string; isShown: boolean; reason: string }> {
  const list = prompt.split('The brief says these must be visible:\n')[1]?.split('\nFor each,')[0] ?? '';
  return list
    .split('\n')
    .map((line) => /^\d+\. (.*)$/.exec(line)?.[1])
    .filter((item): item is string => Boolean(item))
    .map((item) => ({ item, isShown: !missing.includes(item), reason: missing.includes(item) ? 'Không thấy' : 'Thấy rõ' }));
}

/** Adds the must-haves to a stub critic answer that has none. */
export function withMustHaves<A extends object>(request: { purpose: string; prompt: string }, answer: A): A {
  if (request.purpose !== 'critic.score' || 'mustHaves' in answer) return answer;
  return { ...answer, mustHaves: stubMustHaves(request.prompt) };
}
