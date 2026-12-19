// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { boardService, needService } from "../services/index.js";
import App from "../App.jsx";
import { getCookie, removeCookie, setCookie } from "../auth/cookies.js";
import { setDevUser } from "../auth/session.js";
import { errorText, itemLabel, notificationText } from "../utils/format.js";
import { strings } from "./strings.js";
import { translator } from "./translate.js";

vi.mock("../conf/conf.js", () => ({ default: { useMocks: true, demoMode: true } }));
vi.mock("../components/map/PlacesMap.jsx", () => ({ default: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setDevUser("");
    removeCookie("br-language");
    localStorage.clear();
    document.documentElement.lang = "en";
});

function open(path, id, role) {
    if (id) {
        setDevUser(id + ":" + role);
        localStorage.setItem("blanket-run:onboarding:v1:" + id, "done");
    }
    history.replaceState(null, "", "/#/" + path);
    return render(<App />);
}

const click = async name => fireEvent.click(await screen.findByRole("button", { name }, { timeout: 4000 }));
const text = value => screen.findByText(value, {}, { timeout: 4000 });

it("defaults to English, persists Hindi across a fresh mount and switches back", async () => {
    const page = open("");
    await text("A warmer night is closer than you think.");
    await click("हिंदी");
    await text(strings.hi["landing.title"]);
    expect(getCookie("br-language")).toBe("hi");
    page.unmount();
    open("login");
    await text("स्वागत है");
    expect(document.documentElement.lang).toBe("hi");
    await click("English");
    await text("Welcome");
    expect(getCookie("br-language")).toBe("en");
});

it("keeps every English key available and falls back when a translation is missing", () => {
    expect(Object.keys(strings.hi).sort()).toEqual(Object.keys(strings.en).sort());
    for (const value of Object.values(strings.hi)) expect(value.trim()).not.toBe("");
    const incomplete = {};
    const t = translator("hi", incomplete);
    expect(t("volunteer.title")).toBe("Find a nearby pickup");
    expect(t("trip.confirm", { qty: 3 })).toBe("I picked up 3");
});

it("translates errors and notifications without converting numbers", () => {
    const t = translator("hi");
    expect(errorText({ api: { code: "WRONG_CODE", errors: [{ attemptsLeft: 0 }] } }, t)).toContain("0 बार");
    expect(itemLabel({ category: "kids", itemType: "jacket" }, 12, t)).toBe("12 बच्चों की जैकेट");
    expect(notificationText("12 adult blankets needed, stock is near you", t)).toContain("12 बड़ों के कंबल");
    expect(t("volunteer.farMany", { count: 3, km: 10 })).toContain("10 km");
});

it("preserves the distance filter, pickup quantity and handoff code across language changes", async () => {
    open("volunteer", "vol_1", "volunteer");
    await text("Find a nearby pickup");
    await click("हिंदी");
    await text("पास का पिकअप खोजें");
    await text("आप कितनी दूर जा सकते हैं?");
    await text("कितनी भी दूर");
    await text("5 km");
    fireEvent.change(await screen.findByLabelText("संग्रह केंद्र से मिला पिकअप कोड"), { target: { value: "1234" } });
    await click("मैंने 8 ले लिए");
    const input = await screen.findByLabelText("सामान देने का कोड", {}, { timeout: 4000 });
    fireEvent.change(input, { target: { value: "0482" } });
    await click("English");
    expect(screen.getByLabelText("Handoff code").value).toBe("0482");
    await click("हिंदी");
    expect(screen.getByLabelText("सामान देने का कोड").value).toBe("0482");
    fireEvent.change(input, { target: { value: "4821" } });
    await click("सामान दे दिया");
    await screen.findByText(/पहुँचा दिए/, {}, { timeout: 4000 });
}, 15000);

it.each([
    ["shelter", "shel_1", "आपके अनुरोध", "ज़रूरत दर्ज करें"],
    ["provider", "prov_1", "आपके पास दान का सामान", "सामान जोड़ें"],
])("renders the %s dashboard and form in Hindi", async (role, id, heading, button) => {
    setCookie("br-language", "hi");
    open(role, id, role);
    await text(heading);
    await text(button);
    await text("बड़ों के लिए");
    if (role === "shelter") await text("4821");
});

it("distinguishes my stock from shared totals and explains a claim-only mismatch", async () => {
    vi.spyOn(boardService, "integrity").mockResolvedValue({
        ok: false, totals: { delivered: 8, inTransit: 5, available: 99 },
        broken: [], mismatches: [{ needId: "n" }],
    });
    open("provider", "prov_1", "provider");
    await text(/^Your collection point ·/);
    await text(/^All collection points .*99 available/);
    await text(/Claim mismatches: 1/);
    await click("हिंदी");
    await text(/^आपका संग्रह केंद्र ·/);
    await text(/^सभी संग्रह केंद्र .*99 उपलब्ध/);
});

it("hides a locked handoff code and shows the shelter its replacement", async () => {
    const need = { needId: "locked", status: "COVERED", itemType: "blanket", category: "adult",
        qtyOpen: 0, qtyNeeded: 2, qtyDelivered: 0, qtyCommitted: 2, urgency: "HIGH" };
    let locked = true;
    vi.spyOn(needService, "mine").mockImplementation(async () => [
        { ...need, codeLocked: locked, handoffCode: locked ? "8787" : "0032" },
    ]);
    vi.spyOn(needService, "resetCode").mockImplementation(async () => { locked = false; });
    open("shelter", "shel_1", "shelter");
    await text("Code locked");
    expect(screen.queryByText("8787")).toBeNull();
    await click("हिंदी");
    await click("नया कोड बनाएँ");
    await text("0032");
    expect(needService.resetCode).toHaveBeenCalledWith("locked");
});
