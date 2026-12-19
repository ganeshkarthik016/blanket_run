// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App.jsx";
import { meService, statsService } from "./services/index.js";
import api from "./services/api.js";
import { resetPassword, confirmResetPassword, signIn, signUp, confirmSignUp, resendSignUpCode } from "aws-amplify/auth";

vi.mock("./conf/conf.js", () => ({ default: { userPoolId: "test", demoMode: true } }));
vi.mock("aws-amplify/auth", () => ({
    signOut: vi.fn(async () => {}), resetPassword: vi.fn(), confirmResetPassword: vi.fn(),
    signIn: vi.fn(), signUp: vi.fn(), confirmSignUp: vi.fn(), resendSignUpCode: vi.fn(),
    fetchAuthSession: vi.fn(async () => ({})),
}));
vi.mock("./pages/volunteer/VolunteerHome.jsx", () => ({ default: () => <p>Volunteer dashboard</p> }));
vi.mock("./pages/provider/ProviderHome.jsx", () => ({ default: () => <p>Provider dashboard</p> }));
vi.mock("./pages/shelter/ShelterHome.jsx", () => ({ default: () => <p>Shelter dashboard</p> }));
vi.mock("./components/map/PlacesMap.jsx", () => ({ default: ({ onPick }) =>
    <button type="button" onClick={() => onPick(12, 77)}>Choose entrance</button> }));

// Hash routes: /volunteer lives at /#/volunteer
const route = () => location.hash.replace(/^#/, "");

function open(path) {
    history.replaceState(null, "", "/#" + path);
    render(<App />);
}

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each(["/volunteer", "/shelter", "/provider", "/race", "/location"])("sends guests from %s to login", async path => {
    open(path);
    await screen.findByText("Forgot password?");
    expect(route()).toBe("/login");
});

it.each([["volunteer", "/login"], ["shelter", "/provider"], ["provider", "/volunteer"]])(
    "keeps %s on their own dashboard and clears a rejected session", async (role, path) => {
        vi.spyOn(meService, "get").mockResolvedValue({ role, lat: 0, lng: 0 });
        open(path);
        await screen.findByText(new RegExp(role + " dashboard", "i"));
        expect(route()).toBe("/" + role);
        await api.get("/me").catch(() => {});
        await screen.findByText("Forgot password?");
        expect(route()).toBe("/login");
    });

it.each(["provider", "shelter"])("requires a valid pin before opening the %s dashboard", async role => {
    const user = { role, userId: role };
    vi.spyOn(meService, "get").mockResolvedValue(user);
    const save = vi.spyOn(meService, "update").mockImplementation(async point => ({ ...user, ...point }));
    open("/" + role);
    const button = await screen.findByText("Save location");
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByText("Choose entrance"));
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "91" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "0" } });
    fireEvent.click(button);
    await screen.findByText(new RegExp(role + " dashboard", "i"));
    expect(save).toHaveBeenCalledWith({ lat: 0, lng: 77 });
});

it("requests a reset code and returns to sign in after confirmation", async () => {
    open("/login");
    fireEvent.click(await screen.findByText("Forgot password?"));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.org" } });
    fireEvent.click(screen.getByText("Email reset code"));
    await screen.findByLabelText("New password");
    expect(resetPassword).toHaveBeenCalledWith({ username: "test@example.org" });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "example123" } });
    fireEvent.change(screen.getByLabelText("Code we emailed to test@example.org"), { target: { value: "123456" } });
    fireEvent.click(screen.getByText("Reset password"));
    await waitFor(() => expect(confirmResetPassword).toHaveBeenCalledOnce());
    await screen.findByText("Forgot password?");
});
const cognitoError = (name) => Object.assign(new Error(name), { name });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function register(email = "new@example.org") {
    open("/register");
    await screen.findByText("Create account");
    type("Your name, or your shelter's", "Asha");
    type("Email", email);
    type("Password", "Example123");
    fireEvent.click(screen.getByText("Create account"));
}

it("opens the sign-up form at /register and switches back to /login", async () => {
    open("/register");
    await screen.findByText("Create account");
    fireEvent.click(screen.getByText("Have an account? Sign in"));
    await screen.findByText("Forgot password?");
    expect(route()).toBe("/login");
});

it("keeps a wrong code on the code screen and accepts the right one", async () => {
    signUp.mockResolvedValue({});
    confirmSignUp.mockRejectedValueOnce(cognitoError("CodeMismatchException")).mockResolvedValueOnce({});
    signIn.mockResolvedValue({ isSignedIn: true, nextStep: { signInStep: "DONE" } });
    vi.spyOn(meService, "get").mockRejectedValueOnce(new Error("signed out")).mockResolvedValue({ role: "volunteer" });
    await register();
    await screen.findByLabelText("Code we emailed to new@example.org");
    type("Code we emailed to new@example.org", "000000");
    fireEvent.click(screen.getByText("Confirm email"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/code is wrong/);
    expect(signIn).not.toHaveBeenCalled();
    type("Code we emailed to new@example.org", "123456");
    fireEvent.click(screen.getByText("Confirm email"));
    await screen.findByText(/volunteer dashboard/i);
    expect(sessionStorage.getItem("br-pending-signup")).toBeNull();
});

it("returns to the code screen after a reload mid sign-up", async () => {
    signUp.mockResolvedValue({});
    await register("half@example.org");
    await screen.findByLabelText("Code we emailed to half@example.org");
    cleanup();
    open("/login");
    await screen.findByLabelText("Code we emailed to half@example.org");
    fireEvent.click(screen.getByText("Send a new code"));
    await waitFor(() => expect(resendSignUpCode).toHaveBeenCalledWith({ username: "half@example.org" }));
    fireEvent.click(screen.getByText("Use a different email"));
    await screen.findByText("Create account");
    expect(sessionStorage.getItem("br-pending-signup")).toBeNull();
});

it("sends a new code when an unconfirmed email registers again", async () => {
    signUp.mockRejectedValue(cognitoError("UsernameExistsException"));
    resendSignUpCode.mockResolvedValue({});
    await register("again@example.org");
    await screen.findByLabelText("Code we emailed to again@example.org");
    expect(resendSignUpCode).toHaveBeenCalledWith({ username: "again@example.org" });
});

it("sends a confirmed email that registers again to sign in", async () => {
    signUp.mockRejectedValue(cognitoError("UsernameExistsException"));
    resendSignUpCode.mockRejectedValue(cognitoError("InvalidParameterException"));
    await register("done@example.org");
    await screen.findByText("This email already has an account. Sign in instead.");
    expect(route()).toBe("/login");
});

it("asks for the code when an unconfirmed account signs in", async () => {
    signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_UP" } });
    resendSignUpCode.mockResolvedValue({});
    open("/login");
    await screen.findByText("Forgot password?");
    type("Email", "late@example.org");
    type("Password", "Example123");
    fireEvent.click(screen.getByText("Sign in"));
    await screen.findByLabelText("Code we emailed to late@example.org");
    expect(resendSignUpCode).toHaveBeenCalledWith({ username: "late@example.org" });
});
it("switches the registration form and confirmation text without losing email or role", async () => {
    open("/register");
    try {
        await screen.findByText("Create account");
        type("Email", "shelter@example.org");
        type("Your name, or your shelter's", "Hope");
        type("Password", "example123");
        type("I am joining as", "shelter");
        fireEvent.click(screen.getByRole("button", { name: "हिंदी" }));
        expect(screen.getByLabelText("ईमेल").value).toBe("shelter@example.org");
        expect(screen.getByLabelText("आप किस रूप में जुड़ रहे हैं?").value).toBe("shelter");
        signUp.mockResolvedValueOnce({});
        fireEvent.click(screen.getByText("खाता बनाएँ"));
        await screen.findByText("हमने shelter@example.org पर कोड भेजा है।");
        fireEvent.click(screen.getByRole("button", { name: "English" }));
        await screen.findByText("We emailed a code to shelter@example.org.");
    } finally {
        document.cookie = "br-language=; Max-Age=0; Path=/";
    }
});

it("lets guests open the public impact page with real numbers", async () => {
    vi.spyOn(meService, "get").mockRejectedValue(new Error("signed out"));
    vi.spyOn(statsService, "get").mockResolvedValue({
        blanketsDelivered: 42, jacketsDelivered: 7, deliveries: 5, sheltersHelped: 2, volunteersActive: 3,
        avgDeliveryMin: 18, urgentOpen: 1, stockMismatches: 0, updatedAt: new Date().toISOString(),
    });
    open("/impact");
    await screen.findByText("What we've moved so far");
    await screen.findByText("42");
    expect(screen.getByText("stock mismatches")).toBeTruthy();
    expect(route()).toBe("/impact");
});