// src/data/db.ts

import {Pool} from "pg";
import {createHash, randomBytes} from "node:crypto";


type MintOverrides = {purpose?: string, ttlHours?: number, ttlMins?: number}
export type NotificationRow = {kind: string, payload: Record<string, unknown>, emailed_at: Date | null}
export class DBClient{
    private readonly pool: Pool
    constructor() {
        const dsn = process.env.DATABASE_URL
        if  (!dsn) throw new Error("DATABASE_URL not set - api test needs it")
        this.pool = new Pool({connectionString:dsn})

    }
    private hashToken = (raw:string) => createHash('sha256').update(raw).digest('hex')
    async mintVerification(hikerId:string, overrides: MintOverrides={}){
        const raw = randomBytes(32).toString('hex')
        await this.pool.query(
            `INSERT INTO auth_tokens (id, hiker_id, token_hash, purpose, created_at, expires_at)
        VALUES(gen_random_uuid(), $1,$2, $3, now(), now()+make_interval(hours=>$4))`,
            [hikerId, this.hashToken(raw), overrides.purpose ?? 'email_verification', overrides.ttlHours ?? 24],
        )
        return raw
    }
    async close(){
        await this.pool.end()
    }
    async mintLoginCode(hikerId:string, overrides: MintOverrides={}) {
       const raw = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')
       await this.pool.query(
           `INSERT INTO auth_tokens (id, hiker_id, token_hash, purpose, created_at, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3, now(), now() + make_interval(mins => $4))`,
           [hikerId, this.hashToken(hikerId+raw), overrides.purpose ?? 'login_code', overrides.ttlMins ?? 10],
       )
        return raw
    }
    // Wrong guesses counted against the hiker's newest unused login code.
    async loginCodeAttempts(hikerId: string): Promise<number> {
        const {rows} = await this.pool.query<{attempts: number}>(
            `SELECT attempts FROM auth_tokens
             WHERE hiker_id = $1 AND purpose = 'login_code' AND used_at IS NULL
             ORDER BY created_at DESC LIMIT 1`,
            [hikerId],
        )
        const row = rows[0]
        if (!row) throw new Error(`hiker ${hikerId} has no unused login code`)
        return row.attempts
    }
    async setOutingTimes(outingId: string, startsAt: Date, endsAt: Date | null) {
        await this.pool.query(
            `UPDATE outings SET starts_at = $2, ends_at = $3 WHERE id = $1`,
            [outingId, startsAt, endsAt],
        )
    }
    // Every notification row for a hiker, oldest first. The API hides emailed_at, so tests
    // that care whether the email went out read it here.
    async notificationsFor(hikerId: string): Promise<NotificationRow[]> {
        const res = await this.pool.query<NotificationRow>(
            `SELECT kind, payload, emailed_at FROM notification_events WHERE hiker_id = $1 ORDER BY created_at`,
            [hikerId],
        )
        return res.rows
    }
    async moveToFront(...outingIds: string[]){
        const soon = new Date(Date.now() + 5 * 60 * 1000)
        for (const id of outingIds){
            await this.setOutingTimes(id, soon, null)
        }
    }

}



