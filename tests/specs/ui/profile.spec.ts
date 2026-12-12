import {test, expect} from "@fixtures/index"

test.describe("Profile", ()=>{

    test("Save is disabled until something is changed", async({createActor, profile, loginAs})=>{
        const hiker = await createActor({experience:"intermediate" })
        await loginAs(hiker)
        await profile.goto()
        await expect(profile.saveChanges).toBeDisabled()
        await expect(profile.cleanHint).toBeVisible()
        await profile.pickExperience("beginner")
        await expect(profile.cleanHint).toBeHidden()
        await expect(profile.saveChanges).toBeEnabled()
    })

    test("A name change is saved", async({createActor, loginAs, profile})=>{
        const hiker = await createActor()
        await loginAs(hiker)
        const newName = "Salih Abi"
        await profile.goto()
        await profile.name.clear()
        await profile.name.fill(newName)
        await profile.saveChanges.click()
        await expect(profile.saveChanges).toBeDisabled()
        await expect(profile.cleanHint).toBeVisible()

        await profile.goto()
        await expect(profile.name).toHaveValue(newName)
    })

    test("An empty name cannot be saved", async({createActor, loginAs, profile})=>{
        const hiker = await createActor({ experience: "beginner" })
        await loginAs(hiker)
        await profile.goto()

        await profile.pickExperience("experienced")
        await expect(profile.saveChanges).toBeEnabled()

        await profile.name.clear()
        await expect(profile.saveChanges).toBeDisabled()
    })

    test("the bio counter follows the text", async({createActor, loginAs, profile})=>{
        const hiker = await createActor()
        await loginAs(hiker)
        await profile.goto()
        await profile.bio.fill("I love hiking")
        await expect(profile.bioCount).toHaveText("13/500 · shown on your card.")
    })

    test("Sending a reset link confirms the address", async ({ createActor, loginAs, profile }) => {
        const hiker = await createActor()
        await loginAs(hiker)
        await profile.goto()

        await profile.resetLink.click()

        await expect(profile.resetStatus).toHaveText(
            `Link sent to ${hiker.hiker.email}. Check your inbox, and spam if it isn't there.`
        )
        await expect(profile.resetLink).toBeHidden()
    })
})