import {test, expect} from "@fixtures/index";
import {Experience} from "@api/types";

test.describe("profile", () => {

    test("a new name shows on the hiker's own record and on their outing's host card", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        const updated = await host.auth.updateProfile({name: "Ziplayan Ceylan"})

        expect(updated.name).toBe("Ziplayan Ceylan")
        const me = await host.auth.me()
        expect(me.name).toBe("Ziplayan Ceylan")
        const detail = await host.outings.detail(outing.id)
        expect(detail.host.name).toBe("Ziplayan Ceylan")
    })

    test("an experience level the app does not know is refused", async ({createActor}) => {
        const hiker = await createActor()

        await expect(hiker.auth.updateProfile({experience: "expert" as Experience}))
            .rejects.toMatchObject({httpStatus: 400})
    })
})
