import { describe, expect, it } from "vitest";
import { pressArm } from "./arm";

describe("pressArm", () => {
  it("arms on the first press and runs on the second", () => {
    const first = pressArm(null, "1:remove", true);
    expect(first).toEqual({ armed: "1:remove", run: false });
    expect(pressArm(first.armed, "1:remove", true)).toEqual({ armed: null, run: true });
  });

  it("does not let another game inherit the arm", () => {
    expect(pressArm("1:remove", "2:remove", true)).toEqual({ armed: "2:remove", run: false });
  });

  it("runs an ordinary action at once and disarms", () => {
    expect(pressArm("1:remove", "1:fav", false)).toEqual({ armed: null, run: true });
  });
});
