export function formatFullName(input: {
  firstName?: string | null
  middleName?: string | null
  lastName?: string | null
}) {
  return [input.firstName, input.middleName, input.lastName]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' ')
}
