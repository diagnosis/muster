import {test, expect} from "@fixtures/index";
import {OutingsApi} from "@api/outings";

// Follows next_cursor with a small page size until every wanted outing has turned up
// or the list ends. Returns every id seen, in order, and the largest page received.
async function walkBrowse(outings: OutingsApi, wanted: string[], limit: number) {
    const seen: string[] = []
    let largestPage = 0
    let after: string | undefined
    for (let page = 0; page < 30; page++) {
        const result = await outings.list(after ? {limit, after} : {limit})
        largestPage = Math.max(largestPage, result.items.length)
        seen.push(...result.items.map((o) => o.id))
        if (wanted.every((id) => seen.includes(id)) || !result.next_cursor) break
        after = result.next_cursor
    }
    return {seen, largestPage}
}

test.describe("browse pagination", () => {

    test("following next_cursor reaches every outing exactly once, across a tie", async ({createActor, newApiContext, db}) => {
        const host = await createActor()
        // Three outings at the same instant, one minute from now. They sort to the very front,
        // ahead of the outings the UI tests park at five minutes, and with a page size of 2
        // a tied pair has to straddle a page boundary, so the (starts_at, id) tiebreak runs.
        const soon = new Date(Date.now() + 60 * 1000)
        const mine: string[] = []
        for (let i = 0; i < 3; i++) {
            const outing = await host.outings.create()
            await db.setOutingTimes(outing.id, soon, null)
            mine.push(outing.id)
        }
        const anonymous = new OutingsApi(await newApiContext())

        const {seen, largestPage} = await walkBrowse(anonymous, mine, 2)

        expect(largestPage).toBeLessThanOrEqual(2)
        expect(seen, "one of the three outings never appeared on any page").toEqual(expect.arrayContaining(mine))
        expect(new Set(seen).size, "an outing appeared on more than one page").toBe(seen.length)
    })

    test("a cursor the server did not issue is refused", async ({newApiContext}) => {
        const anonymous = new OutingsApi(await newApiContext())

        await expect(anonymous.list({limit: 20, after: "not-a-cursor"})).rejects.toMatchObject({httpStatus: 400})
    })

    test("a limit above the maximum is clamped to 50, not refused", async ({newApiContext}) => {
        const anonymous = new OutingsApi(await newApiContext())

        const page = await anonymous.list({limit: 1000})

        expect(page.items.length).toBeLessThanOrEqual(50)
    })
})
