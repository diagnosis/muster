export function hoursFromNowISO(hours: number): string{
    return new Date(Date.now() + hours * 3_600_000).toISOString()
}

/** ISO string -> the local "YYYY-MM-DDTHH:mm" a datetime-local input expects. */
export function toLocalInput(iso: string): string {
    const d = new Date(iso)
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}