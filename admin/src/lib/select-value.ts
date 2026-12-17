/**
 * Radix Select forbids empty-string item values (empty means "show the
 * placeholder"), so "none" options use this sentinel and map back to ''.
 */
export const NONE = '__none__';

export const toSelectValue = (value: string | null | undefined): string => value || NONE;

export const fromSelectValue = (value: string): string => (value === NONE ? '' : value);
