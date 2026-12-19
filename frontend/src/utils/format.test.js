import { expect, it } from "vitest";
import { directionsUrl, hasValidCoordinates } from "./format.js";

it("builds driving directions for one stop without adding an origin or waypoints", () => {
    expect(directionsUrl([{ lat: 0, lng: 0 }]))
        .toBe("https://www.google.com/maps/dir/?api=1&destination=0,0&travelmode=driving");
});

it("uses the last stop as destination and preserves earlier stops as ordered waypoints", () => {
    expect(directionsUrl([
        { lat: 12.3, lng: 77.5 },
        { lat: 12.4, lng: 77.6 },
        { lat: 12.5, lng: 77.7 },
    ])).toBe("https://www.google.com/maps/dir/?api=1&destination=12.5,77.7&waypoints=12.3%2C77.5%7C12.4%2C77.6&travelmode=driving");
});

it("accepts zero and numeric-string coordinates, but rejects empty or non-finite values", () => {
    expect(hasValidCoordinates({ lat: 0, lng: 0 })).toBe(true);
    expect(hasValidCoordinates({ lat: "12.5", lng: "77.6" })).toBe(true);
    for (const point of [
        { lat: null, lng: 0 },
        { lat: 0, lng: undefined },
        { lat: "", lng: 0 },
        { lat: 0, lng: "  " },
        { lat: Number.NaN, lng: 0 },
        { lat: 0, lng: Infinity },
    ]) {
        expect(hasValidCoordinates(point)).toBe(false);
    }
});
