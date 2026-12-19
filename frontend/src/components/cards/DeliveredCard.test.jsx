// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import DeliveredCard from "./DeliveredCard.jsx";

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

it("thanks the volunteer, then goes away even if the page re-renders", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const { rerender } = render(<DeliveredCard items="8 adult blankets" place="Hope Night Shelter" onDone={onDone} />);
    expect(screen.getByRole("status").textContent).toContain("8 adult blankets to Hope Night Shelter");
    act(() => vi.advanceTimersByTime(4000));
    rerender(<DeliveredCard items="8 adult blankets" place="Hope Night Shelter" onDone={() => onDone()} />);
    act(() => vi.advanceTimersByTime(2100));
    expect(onDone).toHaveBeenCalledTimes(1);
});
