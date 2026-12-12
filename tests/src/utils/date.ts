export function hoursFromNowISO(hours: number): string{
    return new Date(Date.now() + hours * 3_600_000).toISOString()
}

/** ISO string -> the local "YYYY-MM-DDTHH:mm" a datetime-local input expects. */
export function toLocalInput(iso: string): string {
    const d = new Date(iso)
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** An ISO timestamp N days from now, at the given local hour. */
export function at(daysFromNow: number, hour: number): string {
    const d = new Date()
    d.setDate(d.getDate() + daysFromNow)
    d.setHours(hour, 0, 0, 0)
    return d.toISOString()
}

/** An ISO timestamp exactly `hours` after another one. */
export function plusHours(iso: string, hours: number): string {
    return new Date(new Date(iso).getTime() + hours * 3_600_000).toISOString()
}

/** Milliseconds since the epoch, for comparing two timestamps the server may format differently. */
export function ms(iso: string | null): number | null {
    return iso === null ? null : new Date(iso).getTime()
}
