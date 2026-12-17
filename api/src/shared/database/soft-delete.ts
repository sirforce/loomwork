/**
 * Build a where clause that excludes soft-deleted records
 */
export function excludeDeleted<T extends Record<string, unknown>>(
  where: T = {} as T
): T & { deletedAt: null } {
  return {
    ...where,
    deletedAt: null,
  };
}

/**
 * Build a where clause that includes only soft-deleted records
 */
export function onlyDeleted<T extends Record<string, unknown>>(
  where: T = {} as T
): T & { deletedAt: { not: null } } {
  return {
    ...where,
    deletedAt: { not: null },
  };
}

/**
 * Get current timestamp for soft delete
 */
export function getSoftDeleteTimestamp(): Date {
  return new Date();
}
