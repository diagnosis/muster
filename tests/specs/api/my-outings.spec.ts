import {test, expect} from "@fixtures/index";
import {Outing} from "@api/types";

const ids = (outings: Outing[]) => outings.map((o) => o.id)

// GET /api/me/outings sorts the caller's outings by relationship: hosting, joined (accepted)
// and requested (pending). A declined or withdrawn request puts the outing in none of them.
test.describe("my outings", () => {

    test("hosting, joined and requested each hold exactly the right outing", async ({createActor}) => {
        const [hostA, hostB, accepted, pending] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outingA = await hostA.outings.create()
        const outingB = await hostB.outings.create()
        const jr = await accepted.outings.joinRequest(outingA.id)
        await hostA.outings.acceptRequest(jr.id)
        await pending.outings.joinRequest(outingA.id)

        const forHostB = await hostB.outings.mine()
        expect(ids(forHostB.hosting)).toEqual([outingB.id])
        expect(forHostB.joined).toEqual([])
        expect(forHostB.requested).toEqual([])

        const forAccepted = await accepted.outings.mine()
        expect(forAccepted.hosting).toEqual([])
        expect(ids(forAccepted.joined)).toEqual([outingA.id])
        expect(forAccepted.requested).toEqual([])
        expect(forAccepted.joined[0]?.capacity).toBeDefined()

        const forPending = await pending.outings.mine()
        expect(forPending.hosting).toEqual([])
        expect(forPending.joined).toEqual([])
        expect(ids(forPending.requested)).toEqual([outingA.id])
        expect(forPending.requested[0]?.capacity).toBeDefined()
    })

    test("a declined or withdrawn request leaves the outing out of every list", async ({createActor}) => {
        const [host, declined, withdrawn] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await declined.outings.joinRequest(outing.id)
        await host.outings.declineRequest(jr.id)
        await withdrawn.outings.joinRequest(outing.id)
        await withdrawn.outings.withdrawRequest(outing.id)

        expect(await declined.outings.mine()).toEqual({hosting: [], joined: [], requested: []})
        expect(await withdrawn.outings.mine()).toEqual({hosting: [], joined: [], requested: []})
    })
})
