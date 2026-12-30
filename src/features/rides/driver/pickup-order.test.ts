import { moveInOrder, pickupOrder, reconcileOrder } from "./pickup-order";

const at = (latitude: number, longitude: number) => ({ latitude, longitude });

describe("pickupOrder", () => {
  it("goes to the nearest rider first, then the nearest to that one", () => {
    const order = pickupOrder(at(0, 0), [
      { id: "A", location: at(0, 0.01) },
      { id: "B", location: at(0, 0.03) },
      { id: "C", location: at(0, 0.02) },
    ]);
    expect(order).toEqual(["A", "C", "B"]);
  });

  it("handles no riders and one rider", () => {
    expect(pickupOrder(at(0, 0), [])).toEqual([]);
    expect(pickupOrder(at(0, 0), [{ id: "X", location: at(1, 1) }])).toEqual([
      "X",
    ]);
  });
});

describe("moveInOrder", () => {
  it("swaps with the neighbour", () => {
    expect(moveInOrder(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveInOrder(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  });
  it("stays put at the ends and for unknown ids", () => {
    expect(moveInOrder(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(moveInOrder(["a", "b"], "b", 1)).toEqual(["a", "b"]);
    expect(moveInOrder(["a", "b"], "z", 1)).toEqual(["a", "b"]);
  });
});

describe("reconcileOrder", () => {
  it("keeps the saved order, appends new riders, drops gone ones", () => {
    expect(reconcileOrder(["c", "a", "x"], ["a", "b", "c"])).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});
