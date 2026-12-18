export function getSchoolLocalHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now))
}

export function isWithinMessagingHours(hour: number, startHour: number, endHour: number) {
  if (![hour, startHour, endHour].every(Number.isInteger) || hour < 0 || hour > 23 || startHour < 0 || startHour > 23 || endHour < 0 || endHour > 23) {
    return false
  }
  return startHour <= endHour
    ? hour >= startHour && hour < endHour
    : hour >= startHour || hour < endHour
}
