/** 30 minutes is 0.5 hours, not 1; from ten hours on, whole hours are enough. */
export function hoursRead(minutes: number): number {
  const hours = minutes / 60;
  return hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours);
}
