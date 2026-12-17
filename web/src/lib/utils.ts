import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

/**
 * A deep copy of plain JSON data (what the API sends), reactive or not: `structuredClone` throws on a Vue
 * proxy, and `toRaw` only unwraps the top level (a nested array can still be one).
 */
export const copyData = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
