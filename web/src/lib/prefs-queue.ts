/**
 * One queue for every save to the account's preferences (the look from `lib/theme`, the goal from `lib/goal`):
 * each PUT goes after the last, so two saves never race (the API merges each over what it reads, unguarded).
 */
let last: Promise<unknown> = Promise.resolve()

export function queuePrefs(save: () => Promise<unknown>): Promise<unknown> {
  last = last.then(save).catch(() => {})
  return last
}
